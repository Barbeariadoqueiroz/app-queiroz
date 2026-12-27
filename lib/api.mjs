import { previewClients, migrate, migrateConfig, migrateAppts } from "./migrar.mjs";
import { sendDrinkOffers, drinkRoutes } from "./bebidas.mjs";
import { db } from "./store.mjs";
import {
  env, normalizePhone, formatPhone, isPin, isPinFor, pinLenFor, pinLenLabel, normalizeRecoveryCode, hashPin, checkPin, signSession, readSession,
  sessionCookie, clearCookie, tokenFromRequest, randomToken, newId, reserveAttempt, clearFailures, clientIp,
  newRecoveryCodes, hashRecoveryCode,
} from "./auth.mjs";
import {
  PLANS, applyPlanDays, defaultPlanDays, hasPlan, planExpired, expirePlan, planEndLabel, todayInSaoPaulo, currentCycle, clientStatus, priceFor, cycleLabel, dueDateLabel, isCycle, addMonths, formatBRL,
} from "./billing.mjs";
import { createCheckoutLink, checkPayment } from "./infinitepay.mjs";
import { merge as mergeMessages, validate as validateMessages, fill } from "../public/messages.js";
import { agendaRoutes } from "./agenda-api.mjs";
import { extrasRoutes, syncPlanCredit } from "./extras-api.mjs";
import { faqRoutes } from "./faq.mjs";
import { isRecepPanel, asOwnerView, stripView, recepAllowed, recepPerms } from "./recepcao.mjs";
import { barberRoutes } from "./barber-api.mjs";
import { getAgendaSettings } from "./agenda-api.mjs";
import { vapidKeys, saveSubscription, removeSubscription, sendPush } from "./push.mjs";
import { runAvisos, afterFinish } from "./avisos.mjs";
import { nowMinutesSP } from "./agenda.mjs";
import { mediaRoutes, logoInfo } from "./media.mjs";
import { historicoRoutes } from "./historico.mjs";
import { campaignRoutes, sendDueCampaigns } from "./campanhas.mjs";
import { snapshot, gzipJson, runBackup } from "./backup.mjs";

async function getMessages(store) { return mergeMessages(await store.get("settings/messages")); }

const ACCESS_DAYS = 7;
const DEFAULT_WHATSAPP = "5521964368195";

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}

function today(req) {
  if (env("ALLOW_FAKE_DATE") === "1") {
    const f = req.headers.get("x-hoje");
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f || "");
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  }
  return todayInSaoPaulo();
}

const handle = () => env("INFINITEPAY_HANDLE") || "filipequeiroz01";
const apiKey = () => env("INFINITEPAY_API_KEY") || undefined;
const origin = (req) => new URL(req.url).origin;
const publicBase = (req) => env("PUBLIC_URL") || origin(req);
const secureCookie = (req) => new URL(req.url).protocol === "https:";

// ---------- usuários ----------

async function getUser(store, id) {
  const u = id ? await store.get(`users/${id}`) : null;
  if (u && planExpired(u)) { expirePlan(u); await store.set(`users/${u.id}`, u); } // cancelou no fim do mês: virou avulso
  return u;
}

// ---------- tarefas a concluir (dono e recepção) ----------
async function addTask(store, task) {
  const id = `${new Date().toISOString()}-${randomToken(3)}`;
  await store.set(`tasks/${id}`, { ...task, id, at: new Date().toISOString(), done: null });
  return id;
}
/** Push para o dono e para a recepção que entra no painel. */
async function pushPanel(store, msg) {
  for (const k of await store.list("users/")) {
    const x = await store.get(k);
    if (x && x.active !== false && (x.role === "dono" || isRecepPanel(x))) await sendPush(store, x.id, msg).catch(() => 0);
  }
}
/** Cancelar o plano no fim do mês (pedido pelo cliente ou marcado pelo dono/recepção). */
async function schedulePlanEnd(store, u, t, by, undo) {
  if (undo) {
    if (!u.planEndsAfter) return u;
    delete u.planEndsAfter; delete u.planCancel;
    await saveUser(store, u);
    for (const k of await store.list("tasks/")) { const x = await store.get(k); if (x && !x.done && x.kind === "cancelar-cartao" && x.uid === u.id) await store.del(k); }
    await store.set(`notices/${new Date().toISOString()}-${randomToken(3)}`, { kind: "plano", uid: u.id, at: new Date().toISOString(), text: `${u.name} continua no plano (cancelamento desfeito${by.self ? " pelo cliente" : ""}).` });
    return u;
  }
  if (!PLANS[u.plan]) throw new HttpError(400, "Esse cliente não tem plano.");
  if (u.planEndsAfter) return u;
  const c = currentCycle(t);
  u.planEndsAfter = c; u.planCancel = { at: new Date().toISOString(), byId: by.id, byName: by.name, self: !!by.self };
  await saveUser(store, u);
  const until = planEndLabel(c);
  const card = u.method === "cartao";
  const text = `${u.name} ${by.self ? "cancelou o plano pelo app" : `teve o plano cancelado por ${String(by.name || "").split(" ")[0]}`}. Vale até ${until} e depois vira avulso.${card ? " Cancele também a assinatura na InfinitePay." : ""}`;
  await store.set(`notices/${new Date().toISOString()}-${randomToken(3)}`, { kind: "plano", uid: u.id, at: new Date().toISOString(), text });
  if (card) await addTask(store, { kind: "cancelar-cartao", uid: u.id, text: `Cancelar a assinatura de ${u.name} na InfinitePay (Planos e Assinaturas). Se não cancelar lá, o cartão continua sendo cobrado.` });
  if (by.self) await pushPanel(store, { title: "Cliente cancelou o plano", body: text, url: "/painel/tarefas", tag: `cancel-${u.id}` });
  return u;
}

async function saveUser(store, u) {
  u.updatedAt = new Date().toISOString();
  await store.set(`users/${u.id}`, stripView(u)); // recepção: grava com o papel real, sem a "visão de dono"
}

async function currentUser(req, store) {
  const s = readSession(tokenFromRequest(req));
  if (!s) return null;
  const u = await getUser(store, s.uid);
  if (!u || (u.tokenVersion || 0) !== s.v || u.active === false && u.role !== "dono") return null;
  return isRecepPanel(u) ? asOwnerView(u) : u;
}

async function requireUser(req, store, role) {
  const u = await currentUser(req, store);
  if (!u) throw new HttpError(401, "Entre de novo no app.");
  if (role && u.role !== role) throw new HttpError(403, "Sem permissão.");
  return u;
}

/** Nome curto (1 palavra) ou marcado pelo dono: o cliente é obrigado a informar o nome completo ao entrar. */
const needsFullName = (u) => u.role === "cliente" && (!!u.nameIncomplete || String(u.name || "").trim().split(/\s+/).length < 2);

function publicUser(u) {
  return {
    id: u.id, role: u.role, name: u.name, phone: u.phone, phoneLabel: formatPhone(u.phone),
    plan: u.plan || null, planName: PLANS[u.plan] ? PLANS[u.plan].name : "Sem plano",
    price: u.role === "cliente" ? priceFor(u) : null, method: u.method || null,
    startCycle: u.startCycle || null, active: u.active !== false, notes: u.notes || "", sex: u.sex || null,
    customPrice: Number.isInteger(u.price) ? u.price : null, cardFailed: u.cardFailed || [], planCuts: u.planCuts || null, payerId: u.payerId || null, courtesy: !!u.courtesy,
    hasPin: !!u.pinHash, createdAt: u.createdAt, lastSeen: u.lastSeen || null,
    birthDate: u.birthDate || null, birthLabel: birthLabel(u.birthDate),
    needsBirthDate: u.role === "cliente" && !u.birthDate,
    needsFullName: needsFullName(u), nameIncomplete: !!u.nameIncomplete,
    planEndsAfter: u.planEndsAfter || null, planEndsLabel: u.planEndsAfter ? planEndLabel(u.planEndsAfter) : null, planCancel: u.planCancel || null,
    needsNewPin: false,
    recep: !!u.__recep, recepPerms: u.__recep ? u.__perms : undefined,
  };
}

/** Data de nascimento: aceita dd/mm/aaaa ou aaaa-mm-dd. Devolve "aaaa-mm-dd" ou lança erro. */
function parseBirthDate(raw, minAge = 3) {
  const t = String(raw || "").trim();
  const s = t.replace(/[\s.\-]+/g, "/"); // aceita 01.02.2020, 01-02-2020, 01 02 2020 e 01022020
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) || /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  let d, mo, y;
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else throw new HttpError(400, "Informe a data de nascimento no formato dia/mês/ano.");
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new HttpError(400, "Data de nascimento inválida.");
  const age = (Date.now() - dt.getTime()) / (365.25 * 864e5);
  if (age < minAge || age > 110) throw new HttpError(400, "Confira o ano de nascimento.");
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const birthLabel = (b) => (b ? b.split("-").reverse().join("/") : null);

/** Sexo do cliente para o filtro do painel: "M", "F" ou null (a confirmar). */
function parseSex(v) {
  const s = String(v ?? "").trim().toLowerCase();
  if (/^(m|masc|masculino|homem|h)$/.test(s)) return "M";
  if (/^(f|fem|feminino|mulher)$/.test(s)) return "F";
  return null;
}
const SEX_RE = /^(m|f|h|masc|masculino|fem|feminino|homem|mulher|\?|a confirmar)$/i;

function validateClientInput(input, { partial = false } = {}) {
  const out = {};
  if (!partial || input.name !== undefined) {
    const name = String(input.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 2) throw new HttpError(400, "Informe o nome.");
    out.name = name.slice(0, 80);
  }
  if (input.allowNoPhone && !String(input.phone || "").replace(/\D/g, "")) {
    out.phone = null; // cadastro feito pela equipe para quem não tem celular
  } else if (!partial || input.phone !== undefined) {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new HttpError(400, "Celular inválido. Use DDD + número.");
    out.phone = phone;
  }
  // Pré-cadastro só exige nome e celular; plano e forma têm padrão (Corte, Pix).
  // Pré-cadastro entra sem plano; o dono marca quem é assinante.
  if (!partial && !input.plan) input.plan = "nenhum";
  if (!partial && !input.method) input.method = "pix";
  if (!partial || input.plan !== undefined) {
    if (!PLANS[input.plan] && input.plan !== "nenhum") throw new HttpError(400, "Plano inválido.");
    out.plan = input.plan;
  }
  if (!partial || input.method !== undefined) {
    if (!["pix", "cartao"].includes(input.method)) throw new HttpError(400, "Forma de pagamento inválida.");
    out.method = input.method;
  }
  if (input.price !== undefined) {
    if (input.price === null || input.price === "") out.price = null;
    else {
      const p = Math.round(Number(String(input.price).replace(",", ".")) * 100);
      if (!Number.isFinite(p) || p < 100) throw new HttpError(400, "Valor inválido.");
      out.price = p;
    }
  }
  if (input.startCycle !== undefined && input.startCycle !== "") {
    if (!isCycle(input.startCycle)) throw new HttpError(400, "Mês de início inválido.");
    out.startCycle = input.startCycle;
  }
  if (input.planCuts !== undefined) {
    if (input.planCuts === null || input.planCuts === "") out.planCuts = null;
    else {
      const n = Number(input.planCuts.n), per = input.planCuts.per;
      if (!Number.isInteger(n) || n < 1 || n > 10 || !["mes", "semana"].includes(per)) throw new HttpError(400, "Cortes do plano inválidos.");
      out.planCuts = { n, per };
    }
  }
  if (input.courtesy !== undefined) out.courtesy = !!input.courtesy;
  if (input.payerId !== undefined) out.payerId = input.payerId ? String(input.payerId).slice(0, 40) : null;
  if (input.notes !== undefined) out.notes = String(input.notes).slice(0, 300);
  if (input.sex !== undefined) out.sex = parseSex(input.sex);
  if (input.active !== undefined) out.active = !!input.active;
  if (input.nameIncomplete !== undefined) out.nameIncomplete = !!input.nameIncomplete;
  return out;
}

async function createClient(store, input, t) {
  const data = validateClientInput(input);
  const existing = data.phone ? await store.get(`phones/${data.phone}`) : null;
  if (existing) throw new HttpError(409, `Já existe alguém com o celular ${formatPhone(data.phone)}.`);
  const u = {
    id: newId(), role: "cliente", active: true, tokenVersion: 0, cardFailed: [],
    startCycle: data.startCycle || addMonths(currentCycle(t), 1), createdAt: new Date().toISOString(), notes: "",
    ...data,
  };
  if (u.price === null) delete u.price;
  if (input.createdBy) u.createdBy = input.createdBy;
  await saveUser(store, u);
  if (u.phone) await store.set(`phones/${u.phone}`, { id: u.id });
  return u;
}

// ---------- pagamentos ----------

async function paidCyclesFor(store, uid) {
  const keys = await store.list("payments/");
  const set = new Set();
  for (const k of keys) { const [, cycle, u] = k.split("/"); if (u === uid) set.add(cycle); }
  return set;
}

async function paymentsFor(store, uid) {
  const keys = (await store.list("payments/")).filter((k) => k.split("/")[2] === uid);
  const list = [];
  for (const k of keys) { const p = await store.get(k); if (p) list.push({ ...p, key: k }); }
  return list.sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1));
}

async function recordPayment(store, p) {
  const key = `payments/${p.cycle}/${p.uid}/${p.id}`;
  const exists = await store.get(key);
  if (exists) return { key, created: false };
  await store.set(key, { ...p, recordedAt: new Date().toISOString() });
  try { await extras().onPlanPaid(store, { uid: p.uid, cycle: p.cycle, method: p.method, paidAt: p.paidAt, depName: p.depName }); } catch (e) { console.error("pontos", e); }
  return { key, created: true };
}

/** Confere na InfinitePay e dá baixa. Usado pelo webhook e pelo retorno do checkout. */
async function verifyAndRecord(store, { orderNsu, transactionNsu, slug, receiptUrl, source }) {
  if (!orderNsu || !transactionNsu || !slug) return { ok: false, reason: "dados incompletos" };
  const charge = await store.get(`charges/${orderNsu}`);
  if (!charge) return { ok: false, reason: "cobrança não encontrada" };
  // Prévia: pagamento de teste, sem InfinitePay (nenhum dinheiro de verdade)
  const check = charge.fake
    ? { success: true, paid: !!charge.fakePaid, amount: charge.amount, paid_amount: charge.amount, capture_method: "pix" }
    : await checkPayment({ handle: handle(), apiKey: apiKey(), orderNsu, transactionNsu, slug });
  if (!check.success || !check.paid) return { ok: false, reason: "pagamento não confirmado pela InfinitePay", check };
  if (charge.kind === "appt") {
    // Pagamento antecipado de horário (não é mensalidade): marca o agendamento como pago.
    const a = await agenda().apptPaid(store, charge, check);
    if (!charge.paidAt) { charge.paidAt = new Date().toISOString(); charge.transactionNsu = transactionNsu; charge.receiptUrl = receiptUrl || null; await store.set(`charges/${orderNsu}`, charge); }
    return { ok: true, uid: charge.uid, kind: "appt", appt: a };
  }
  // Um Pix pode pagar a mensalidade do titular e dos dependentes juntos (charge.parts).
  const parts = charge.parts || [{ uid: charge.uid, cycle: charge.cycle, amount: check.amount ?? charge.amount }];
  let created = false;
  for (const part of parts.filter((x) => x.kind === "fiado")) {
    // fiado pago junto no Pix do plano: abate do que o cliente deve (só uma vez por cobrança)
    if (charge.fiadoApplied) continue;
    const u = await getUser(store, part.uid);
    if (u?.fiado) { u.fiado.balance = Math.max(0, (u.fiado.balance || 0) - part.amount); if (!u.fiado.balance) u.fiado.items = []; u.fiado.paidAt = new Date().toISOString(); await saveUser(store, u); }
    charge.fiadoApplied = true; await store.set(`charges/${orderNsu}`, charge);
  }
  // o desconto por indicação abate da mensalidade do titular (paidAmount = o que entrou de fato)
  const discPart = parts.find((x) => x.kind === "desconto");
  const discOf = (part) => (discPart && !part.kind && part.uid === discPart.uid ? part.amount + discPart.amount : null);
  for (const part of parts.filter((x) => x.kind === "desconto")) {
    // desconto por indicação usado neste Pix: sai do crédito do cliente (só uma vez por cobrança)
    if (charge.discountApplied) continue;
    const u = await getUser(store, part.uid);
    if (u) { u.planCredit = Math.max(0, (u.planCredit || 0) + part.amount); u.planCreditUsed = [...(u.planCreditUsed || []), { amount: -part.amount, cycle: part.cycle, date: new Date().toISOString().slice(0, 10) }].slice(-20); await saveUser(store, u); await syncPlanCredit(store, u); }
    charge.discountApplied = true; await store.set(`charges/${orderNsu}`, charge);
  }
  for (const part of parts.filter((x) => x.kind !== "fiado" && x.kind !== "desconto")) {
    const r = await recordPayment(store, {
      id: String(transactionNsu).replace(/[^\w-]/g, "").slice(0, 80),
      uid: part.uid, cycle: part.cycle, amount: part.amount, paidAmount: parts.length === 1 ? check.paid_amount ?? null : discOf(part), depName: part.depName,
      method: check.capture_method || null, source, orderNsu, slug, receiptUrl: receiptUrl || null,
      paidAt: new Date().toISOString(),
    });
    created ||= r.created;
  }
  if (created) {
    charge.paidAt = new Date().toISOString();
    charge.transactionNsu = transactionNsu;
    await store.set(`charges/${orderNsu}`, charge);
  }
  return { ok: true, uid: charge.uid, cycle: charge.cycle, created };
}

/** Conta uma tentativa de código antes de conferir. Celular ou rede travados: recusa e diz a partir de que horas. */
async function guardAttempt(req, store, phone, hint = "") {
  const r = await reserveAttempt(store, phone, clientIp(req, req._ctx));
  if (r.ok) return;
  const when = new Date(r.until + 59999).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  throw new HttpError(429, `Muitas tentativas erradas. Por segurança, tente de novo a partir de ${when}.${hint}`);
}

// ---------- rotas ----------

async function route(req, store) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
  const seg = path.split("/").filter(Boolean);
  const M = req.method;
  const t = today(req);

  // Recepção com painel: só entra nas áreas que o dono liberou
  if (seg[0] === "admin" || seg[0] === "staff") {
    const cu = await currentUser(req, store);
    if (cu && !recepAllowed(cu, seg, M)) throw new HttpError(403, "O dono não liberou isso para a recepção.");
  }

  // Oferta de bebida: confere quem já passou dos X minutos de atendimento (no máximo 1x por minuto)
  if (M === "GET" && (path === "/agenda/day" || path === "/me" || path === "/staff/transfers")) {
    await sendDrinkOffers(store, avisosDeps(), { throttleMs: 60000 }).catch((e) => console.error("bebida", e));
  }

  // Prévia: tela de pagamento de teste (só existe na prévia)
  if (M === "GET" && seg[0] === "teste-pagamento" && isPreview(req, req._ctx)) {
    const o = url.searchParams.get("o") || "";
    const charge = await store.get(`charges/${o}`);
    if (!charge?.fake) throw new HttpError(404, "Pagamento de teste não encontrado.");
    if (seg[1] === "pagar") {
      charge.fakePaid = true; await store.set(`charges/${o}`, charge);
      const tx = "teste-" + randomToken(4);
      await verifyAndRecord(store, { orderNsu: o, transactionNsu: tx, slug: tx, source: "teste" });
      return new Response(null, { status: 302, headers: { location: `/retorno?order_nsu=${encodeURIComponent(o)}&transaction_nsu=${tx}&slug=${tx}&capture_method=pix` } });
    }
    const v = formatBRL(charge.amount);
    return new Response(`<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pagamento de teste</title>
<body style="font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 18px;text-align:center">
<div style="background:#b00020;color:#fff;padding:10px;border-radius:10px;font-weight:700">PAGAMENTO DE TESTE · PRÉVIA</div>
<p style="font-size:18px">Nenhum dinheiro é cobrado aqui. No app publicado, este passo abre o Pix da InfinitePay.</p>
<p style="font-size:32px;font-weight:800;margin:24px 0">${v}</p>
<a href="/api/teste-pagamento/pagar?o=${encodeURIComponent(o)}" style="display:block;background:#111;color:#fff;padding:16px;border-radius:12px;text-decoration:none;font-weight:700">Simular pagamento aprovado</a>
<a href="/app" style="display:block;margin-top:14px;color:#111">Voltar sem pagar</a></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  // Fotos de serviços e produtos
  if (seg[0] === "media" || (seg[0] === "admin" && seg[1] === "media")) {
    const r = await mediaRoutes(req, store, seg, M, () => requireUser(req, store, "dono"), body, HttpError);
    if (r) return r;
  }

  // Config pública
  if (M === "GET" && path === "/config") {
    const pv = isPreview(req, req._ctx);
    const closedPv = pv ? await store.get("settings/preview-closed") : null;
    return json({
      preview: pv, moved: closedPv?.url || null,
      // Na prévia, sem dono ainda: mostra o link do 1º acesso (a prévia já exige login na Netlify)
      previewSetup: pv && !(await store.get("meta/owner")) && env("OWNER_SETUP_TOKEN") ? `/acesso/${env("OWNER_SETUP_TOKEN")}` : null,
      whatsapp: env("WHATSAPP_NUMBER") || DEFAULT_WHATSAPP,
      agendaUrl: env("AGENDA_URL") || null,
      plans: Object.values(PLANS),
      logo: await logoInfo(store),
    });
  }

  // Primeiro acesso / redefinir código
  if (seg[0] === "access" && seg[1]) {
    const token = seg[1];
    const setupToken = env("OWNER_SETUP_TOKEN");
    const ownerExists = !!(await store.get("meta/owner"));
    const isSetup = !!setupToken && token === setupToken && !ownerExists;
    // Link de emergência do dono (pedido do Filipe 16/12): o próprio dono cria a variável OWNER_RESET_TOKEN
    // na Netlify (nada fica no código). Vale uma vez; depois de usado, o mesmo valor não abre de novo.
    const resetToken = env("OWNER_RESET_TOKEN");
    const ownerMeta = ownerExists ? await store.get("meta/owner") : null;
    const isReset = !isSetup && !!resetToken && resetToken.length >= 20 && token === resetToken && !!ownerMeta
      && (await store.get("meta/owner-reset-used"))?.h !== hashRecoveryCode(resetToken);
    const access = isSetup ? null : isReset ? { uid: ownerMeta.id, exp: Date.now() + 60000, reset: true } : await store.get(`access/${token}`);
    const valid = isSetup || (access && access.exp > Date.now());
    const user = access ? await getUser(store, access.uid) : null;

    if (M === "GET") {
      if (!valid || (!isSetup && !user)) return json({ valid: false });
      const tv = (await extras().getTerms(store)).version;
      return json({ valid: true, setup: isSetup, termsVersion: !isSetup && user.role === "cliente" ? tv : 0, name: user?.name?.split(" ")[0] || null, needsBirthDate: !isSetup && user.role === "cliente" && !user.birthDate, role: isSetup ? "dono" : user.role });
    }
    if (M === "POST") {
      if (!valid || (!isSetup && !user)) throw new HttpError(410, "Este link expirou. Peça um novo pelo WhatsApp.");
      const b = await body(req);
      const wantRole = isSetup ? "dono" : user.role;
      if (!isPinFor(wantRole, b.pin)) throw new HttpError(400, `O código precisa ter ${pinLenLabel(wantRole)} números.`);
      let u = user;
      if (isSetup) {
        const phone = normalizePhone(b.phone);
        const name = String(b.name || "").trim();
        if (!phone || name.length < 2) throw new HttpError(400, "Informe nome e celular.");
        if (await store.get(`phones/${phone}`)) throw new HttpError(409, "Esse celular já está cadastrado.");
        u = { id: newId(), role: "dono", name, phone, active: true, tokenVersion: 0, createdAt: new Date().toISOString() };
        await store.set(`phones/${phone}`, { id: u.id });
        await store.set("meta/owner", { id: u.id });
        var recoveryCodes = newRecoveryCodes();
        u.recovery = recoveryCodes.map(hashRecoveryCode);
      } else {
        // Cliente é obrigado a informar a data de nascimento no primeiro acesso.
        if (u.role === "cliente" && !u.birthDate) u.birthDate = parseBirthDate(b.birthDate);
        const tv = (await extras().getTerms(store)).version;
        if (u.role === "cliente" && tv > 0) {
          if (!b.acceptTerms) throw new HttpError(400, "Para usar o app, leia e aceite os Termos de Uso e a Política de Privacidade.");
          u.termsVersion = tv; u.termsAcceptedAt = new Date().toISOString();
        }
        u.tokenVersion = (u.tokenVersion || 0) + 1; // desconecta aparelhos antigos
        if (access.reset) {
          await store.set("meta/owner-reset-used", { h: hashRecoveryCode(resetToken), at: new Date().toISOString() });
          var recoveryCodes = newRecoveryCodes();
          u.recovery = recoveryCodes.map(hashRecoveryCode);
        } else await store.del(`access/${token}`);
      }
      const { salt, hash } = hashPin(b.pin);
      u.pinSalt = salt; u.pinHash = hash; u.pinLen = b.pin.length;
      await saveUser(store, u);
      await clearFailures(store, u.phone);
      return json({ ok: true, role: u.role, recoveryCodes: isSetup || access?.reset ? recoveryCodes : undefined }, 200, { "set-cookie": sessionCookie(signSession(u), secureCookie(req)) });
    }
  }

  // Esqueci meu código (cliente/barbeiro): sem SMS, o pedido vai para o painel do dono,
  // que reenvia o link de acesso pelo WhatsApp. A resposta é sempre igual, para não revelar quem tem cadastro.
  if (M === "POST" && path === "/forgot") {
    const b = await body(req);
    const phone = normalizePhone(b.phone);
    if (!phone) throw new HttpError(400, "Informe o celular com DDD.");
    const day = new Date().toISOString().slice(0, 10);
    const rate = (await store.get(`forgot-rate/${phone}`)) || {};
    if (rate.day === day && rate.count >= 3) return json({ ok: true });
    await store.set(`forgot-rate/${phone}`, { day, count: rate.day === day ? rate.count + 1 : 1 });
    const idx = await store.get(`phones/${phone}`);
    const u = idx ? await getUser(store, idx.id) : null;
    if (u && u.role !== "dono" && u.active !== false) {
      await store.set(`reset-requests/${u.id}`, { uid: u.id, at: new Date().toISOString() });
    }
    return json({ ok: true });
  }

  // Dono: recupera com um dos códigos de recuperação entregues na criação do acesso.
  if (M === "POST" && path === "/forgot/owner") {
    const b = await body(req);
    const phone = normalizePhone(b.phone);
    if (!phone || !isPinFor("dono", b.pin) || !b.code) throw new HttpError(400, "Informe celular, código de recuperação e o novo código (4 ou 6 números).");
    if (normalizeRecoveryCode(b.code) === "ABCDEF23") throw new HttpError(400, "ABCD-EF23 é só o exemplo. Digite um dos códigos da sua lista.");
    await guardAttempt(req, store, phone);
    const idx = await store.get(`phones/${phone}`);
    const u = idx ? await getUser(store, idx.id) : null;
    const h = hashRecoveryCode(b.code);
    if (!u || u.role !== "dono" || !(u.recovery || []).includes(h)) {
      throw new HttpError(401, "Celular ou código de recuperação incorretos.");
    }
    u.recovery = u.recovery.filter((x) => x !== h);
    const { salt, hash } = hashPin(b.pin);
    u.pinSalt = salt; u.pinHash = hash; u.pinLen = b.pin.length; u.tokenVersion = (u.tokenVersion || 0) + 1;
    await saveUser(store, u);
    await clearFailures(store, phone, clientIp(req, req._ctx));
    return json({ ok: true, role: u.role, recoveryLeft: u.recovery.length }, 200, { "set-cookie": sessionCookie(signSession(u), secureCookie(req)) });
  }

  if (M === "POST" && path === "/login") {
    const b = await body(req);
    const phone = normalizePhone(b.phone);
    if (!phone || !isPin(b.pin)) throw new HttpError(400, "Informe o celular e o seu código.");
    await guardAttempt(req, store, phone, " Se esqueceu o código, peça um novo acesso pelo WhatsApp.");
    const idx = await store.get(`phones/${phone}`);
    const u = idx ? await getUser(store, idx.id) : null;
    if (!u || !checkPin(b.pin, u.pinSalt, u.pinHash) || (u.active === false && u.role !== "dono")) {
      throw new HttpError(401, "Celular ou código incorretos.");
    }
    await clearFailures(store, phone, clientIp(req, req._ctx));
    return json({ ok: true, role: isRecepPanel(u) ? "dono" : u.role }, 200, { "set-cookie": sessionCookie(signSession(u), secureCookie(req)) });
  }

  // Trocar o próprio código (logado): confere o atual. Dono: 6 números; cliente e barbeiro: 4.
  if (M === "POST" && path === "/me/pin") {
    const u = await requireUser(req, store);
    const b = await body(req);
    const realRole = u.__role || u.role;
    if (!isPinFor(realRole, b.pin)) throw new HttpError(400, `O código novo precisa ter ${pinLenLabel(realRole)} números.`);
    await guardAttempt(req, store, u.phone);
    if (!checkPin(String(b.current || ""), u.pinSalt, u.pinHash)) throw new HttpError(401, "O código atual está errado.");
    const { salt, hash } = hashPin(b.pin);
    u.pinSalt = salt; u.pinHash = hash; u.pinLen = b.pin.length; u.tokenVersion = (u.tokenVersion || 0) + 1; // sai dos outros aparelhos
    await saveUser(store, u);
    await clearFailures(store, u.phone, clientIp(req, req._ctx));
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(signSession(u), secureCookie(req)) });
  }

  if (M === "POST" && path === "/logout") {
    return json({ ok: true }, 200, { "set-cookie": clearCookie() });
  }

  // Cliente completa o cadastro (data de nascimento obrigatória para usar o app)
  if (M === "POST" && path === "/me/birthdate") {
    const u = await requireUser(req, store, "cliente");
    const b = await body(req);
    u.birthDate = parseBirthDate(b.birthDate);
    await saveUser(store, u);
    return json({ ok: true });
  }

  // Cliente cadastrado com apelido ou nome curto: informa o nome completo (obrigatório para usar o app)
  if (M === "POST" && path === "/me/fullname") {
    const u = await requireUser(req, store, "cliente");
    const b = await body(req);
    const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
    const words = name.split(" ").filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 2);
    if (words.length < 2) throw new HttpError(400, "Escreva o seu nome e sobrenome, como no documento.");
    const old = u.name;
    u.name = name; delete u.nameIncomplete;
    await saveUser(store, u);
    if (old !== name) await store.set(`notices/${new Date().toISOString()}-${randomToken(3)}`, { kind: "nome", uid: u.id, name, at: new Date().toISOString(), text: `${old} completou o nome no app: ${name}` });
    return json({ ok: true });
  }

  // Cliente cancela o próprio plano: vale até o dia 7 e vira avulso no dia 8 (ou desfaz)
  if (M === "POST" && path === "/me/plan-cancel") {
    const u = await requireUser(req, store, "cliente");
    const b = await body(req);
    await schedulePlanEnd(store, u, today(req), { id: u.id, name: u.name, self: true }, !!b.undo);
    return json({ ok: true, user: publicUser(u) });
  }

  if (M === "GET" && path === "/me") {
    const u = await requireUser(req, store);
    if (u.role !== "cliente") return json({ user: publicUser(u) });
    // Último uso do app (grava no máximo 1 vez por dia, para o dono ver quem está usando)
    const dayNow = new Date().toISOString().slice(0, 10);
    if ((u.lastSeen || "").slice(0, 10) !== dayNow) { u.lastSeen = new Date().toISOString(); await saveUser(store, u); }
    if (needsFullName(u)) return json({ user: publicUser(u), needsFullName: true });
    if (!u.birthDate) return json({ user: publicUser(u), needsBirthDate: true });
    const terms = await extras().getTerms(store);
    if (terms.version > 0 && (u.termsVersion || 0) < terms.version) return json({ user: publicUser(u), needsTerms: true, termsVersion: terms.version, termsUpdate: !!u.termsVersion });
    const paid = await paidCyclesFor(store, u.id);
    const status = clientStatus(await withPayer(store, u), paid, t);
    const together = await paidTogether(store, u, t);
    const payer = u.payerId ? await getUser(store, u.payerId) : null;
    const payments = (await paymentsFor(store, u.id)).map((p) => ({
      cycle: p.cycle, cycleLabel: cycleLabel(p.cycle), amount: p.amount, method: p.method, paidAt: p.paidAt, receiptUrl: p.receiptUrl,
    }));
    const deps = await dependentsView(store, u, t);
    const msgs = await getMessages(store);
    return json({
      user: publicUser(u),
      status: { ...status, cycleLabel: cycleLabel(status.cycle), payCycleLabel: status.payCycle ? cycleLabel(status.payCycle) : null,
        nextDueLabel: status.nextDue ? dueDateLabel(status.nextDue) : null },
      payments,
      dependents: deps,
      paidTogether: together,
      isNewClient: !PLANS[u.plan] && !payments.length && !(await store.list(`client-appts/${u.id}/`)).length,
      planUsage: await agenda().planUsage(store, u, `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`).catch(() => null),
      payerName: payer && payer.active !== false ? payer.name : null,
      ...(() => {
        const plan = (status.payCycle && !u.payerId ? priceFor(u) : 0) + deps.filter((d) => d.payCycle).reduce((x, d) => x + d.price, 0) + together.filter((x) => x.payCycle).reduce((a, x) => a + x.price, 0);
        const disc = plan > 0 ? planDiscount(u, [{ amount: plan }]) : 0;
        return { payTotal: plan + (plan > 0 ? (u.fiado?.balance || 0) : 0) - disc, payDiscount: disc, planCredit: u.planCredit || 0 };
      })(),
      fiado: u.fiado ? { enabled: !!u.fiado.enabled, limit: u.fiado.limit || 0, balance: u.fiado.balance || 0, items: (u.fiado.items || []).slice(-10) } : null,
      askPushDays: msgs.settings.perguntarAvisosDias ?? 1,
      ...(await (async () => {
        const ps = await extras().pointsSettings(store);
        const bonus = !u.pushBonusAt && ps.enabled ? ps.pushOn || 0 : 0;
        const tpl = msgs.texts.convite_avisos || "";
        // texto com {pontos} só faz sentido enquanto ainda há bônus para ganhar
        const text = bonus || !tpl.includes("{pontos}") ? fill(tpl, { cliente: u.name.split(" ")[0], barbearia: "Barbearia do Queiroz", pontos: bonus }) : null;
        return { askPushText: text, pushBonus: bonus };
      })()),
    });
  }

  // ---------- avisos no celular (push) ----------
  if (seg[0] === "push") {
    const me = await requireUser(req, store);
    if (M === "GET" && seg[1] === "key") return json({ publicKey: (await vapidKeys(store)).publicKey });
    if (M === "POST" && seg[1] === "subscribe") {
      const b = await body(req); await saveSubscription(store, me.id, b.subscription, req.headers.get("user-agent") || "");
      // bônus por ligar os avisos: 1 vez na vida do cliente (marca no cadastro, não no aparelho)
      let bonus = 0;
      if (me.role === "cliente" && !me.pushBonusAt) {
        const ps = await extras().pointsSettings(store);
        me.pushBonusAt = new Date().toISOString(); await saveUser(store, me);
        if (ps.enabled && ps.pushOn > 0) { bonus = ps.pushOn; await extras().addPoints(store, me.id, bonus, "Ligou os avisos no celular", `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`); }
      }
      return json({ ok: true, bonus });
    }
    if (M === "POST" && seg[1] === "unsubscribe") { const b = await body(req); await removeSubscription(store, me.id, b.endpoint || null); return json({ ok: true }); }
    if (M === "POST" && seg[1] === "test") {
      const n = await sendPush(store, me.id, { title: SHOP, body: `Pronto, ${me.name.split(" ")[0]}! Os avisos estão funcionando neste celular.`, url: me.role === "dono" ? "/painel" : me.role === "barbeiro" ? "/barbeiro" : "/app" });
      if (!n) throw new HttpError(400, "Não consegui mandar. Toque em Ativar avisos de novo.");
      return json({ ok: true, sent: n });
    }
  }

  // Cliente toca em "Pagar plano"
  if (M === "POST" && path === "/pay") {
    const u = await requireUser(req, store, "cliente");
    if (!u.birthDate) throw new HttpError(403, "Complete seu cadastro antes de continuar.");
    const paid = await paidCyclesFor(store, u.id);
    const status = clientStatus(await withPayer(store, u), paid, t);
    // dependentes com plano e mensalidade em aberto entram no mesmo Pix (quem tem o plano pago por outro cliente não paga o próprio)
    const parts = status.payCycle && !u.payerId ? [{ uid: u.id, cycle: status.payCycle, amount: priceFor(u) }] : [];
    for (const d of (u.dependents || []).filter((d) => d.active !== false && PLANS[d.plan])) {
      const dv = depAsClient(u, d);
      const st = clientStatus(dv, await paidCyclesFor(store, `${u.id}~${d.id}`), t);
      if (st.payCycle) parts.push({ uid: `${u.id}~${d.id}`, cycle: st.payCycle, amount: priceFor(dv), depName: d.name });
    }
    for (const x of await paidTogether(store, u, t)) if (x.payCycle) parts.push({ uid: x.id, cycle: x.payCycle, amount: x.price, depName: x.name });
    if (!parts.length) throw new HttpError(400, "Não há mensalidade em aberto agora.");
    // o que o cliente pendurou (fiado) vai junto no mesmo Pix
    if (u.fiado?.balance > 0) parts.push({ uid: u.id, kind: "fiado", cycle: parts[0].cycle, amount: u.fiado.balance, depName: null });
    // desconto por indicação ("indicou, fechou, ganhou") abate do Pix; o pagamento mínimo fica em R$1
    const disc = planDiscount(u, parts);
    if (disc > 0) parts.push({ uid: u.id, kind: "desconto", cycle: parts[0].cycle, amount: -disc, depName: null });
    const cycle = parts[0].cycle;
    const amount = parts.reduce((a, p) => a + p.amount, 0);
    const prev = await store.get(`charge-by/${u.id}/${cycle}`);
    if (prev) {
      const c = await store.get(`charges/${prev.orderNsu}`);
      if (c && !c.paidAt && c.amount === amount && Date.now() - Date.parse(c.createdAt) < 20 * 864e5) return json({ url: c.url, reused: true });
    }
    const orderNsu = `q-${cycle}-${u.id}-${randomToken(4)}`;
    const base = publicBase(req);
    const link = await checkoutLink(req, {
      handle: handle(), apiKey: apiKey(),
      description: `${parts.filter((p) => p.kind !== "desconto").map((p) => (p.kind === "fiado" ? "Conta" : p.depName ? p.depName.split(" ")[0] : "Plano")).join(" + ")} ${cycleLabel(cycle)} - Barbearia do Queiroz`,
      price: amount, orderNsu,
      redirectUrl: `${base}/retorno`,
      webhookUrl: `${base}/api/webhook/infinitepay`,
      customer: { name: u.name, phone: u.phone },
    });
    await store.set(`charges/${orderNsu}`, { orderNsu, fake: !!link.fake, uid: u.id, cycle, amount, parts: parts.length > 1 || parts[0].uid !== u.id ? parts : undefined, url: link.url, createdAt: new Date().toISOString() });
    await store.set(`charge-by/${u.id}/${cycle}`, { orderNsu });
    return json({ url: link.url, reused: false });
  }

  // Volta do checkout (redirect_url): confere na hora, sem esperar o webhook
  if (M === "POST" && path === "/pay/confirm") {
    const u = await requireUser(req, store);
    const b = await body(req);
    const charge = b.order_nsu ? await store.get(`charges/${b.order_nsu}`) : null;
    if (!charge) throw new HttpError(404, "Pagamento não encontrado.");
    if (u.role === "cliente" && charge.uid !== u.id) throw new HttpError(403, "Sem permissão.");
    const r = await verifyAndRecord(store, {
      orderNsu: b.order_nsu, transactionNsu: b.transaction_nsu, slug: b.slug, receiptUrl: b.receipt_url, source: "retorno",
    });
    if (charge.kind === "appt") return json({ paid: r.ok, kind: "appt", date: charge.date, start: r.appt?.start || null, status: r.appt?.status || null });
    return json({ paid: r.ok, cycleLabel: cycleLabel(charge.cycle) });
  }

  // Aviso da InfinitePay. Sem assinatura: só confiamos depois do payment_check.
  if (M === "POST" && path === "/webhook/infinitepay") {
    const b = await body(req);
    const stamp = new Date().toISOString();
    await store.set(`webhook-log/${stamp}-${randomToken(3)}`, { at: stamp, body: b });
    if (!b || !b.order_nsu) return json({ ok: false, reason: "sem order_nsu" }, 400);
    try {
      const r = await verifyAndRecord(store, {
        orderNsu: b.order_nsu, transactionNsu: b.transaction_nsu, slug: b.invoice_slug, receiptUrl: b.receipt_url, source: "webhook",
      });
      return json({ ok: true, recorded: r.ok });
    } catch (e) {
      console.error("webhook", e);
      return json({ ok: false }, 500); // InfinitePay tenta de novo
    }
  }

  // ---------- histórico de cortes (fotos, anotação) e observações da equipe ----------
  if (seg[0] === "historico") return await historico()(req, store, seg);

  // ---------- dúvidas (perguntas frequentes) ----------
  if (seg[0] === "faq" || (seg[0] === "admin" && seg[1] === "faq")) { const r = await faqRoutes(req, store, seg, M, { json, body, requireUser, HttpError }); if (r) return r; }

  // ---------- termos, avaliação, pontos, desafio, dependentes ----------
  const ex = await extras()(req, store, seg);
  if (ex) return ex;

  // ---------- avisos avulsos, cupons, loja e pedidos ----------
  // ---------- levar cadastros e pontos da prévia para o app publicado ----------
  if (seg[0] === "admin" && seg[1] === "migrar") {
    await requireUser(req, store, "dono");
    const pv = isPreview(req, req._ctx);
    const date = `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
    const pb = (st, uid, d) => extras().pointsBalance(st, uid, d);
    const prev = pv ? store : await db(true);
    if (M === "GET") {
      const list = await previewClients(prev, pb, date);
      if (!pv) for (const c of list) c.done = !!(await store.get(`migrated/${c.id}`));
      return json({ preview: pv, clients: list });
    }
    if (M === "POST" && seg[2] === "marcar") {
      if (!pv) throw new HttpError(400, "Marque quem é de teste na prévia.");
      const b = await body(req); const u = await getUser(store, b.id);
      if (!u || u.role !== "cliente") throw new HttpError(404, "Cliente não encontrado.");
      u.noMigrate = !b.levar; await saveUser(store, u);
      return json({ ok: true });
    }
    if (M === "POST" && seg[2] === "config") {
      if (pv) throw new HttpError(400, "Isso é feito no app publicado, depois de subir.");
      return json(await migrateConfig(store, prev));
    }
    if (M === "POST" && seg[2] === "fechar-previa") {
      if (pv) throw new HttpError(400, "Isso é feito no app publicado, depois de subir.");
      const b = await body(req);
      if (b.reabrir) { await prev.del("settings/preview-closed"); return json({ closed: false }); }
      const url = `${publicBase(req)}/app`;
      await prev.set("settings/preview-closed", { at: new Date().toISOString(), url });
      return json({ closed: true, url });
    }
    if (M === "GET" && seg[2] === "previa") {
      if (pv) throw new HttpError(400, "Isso é feito no app publicado.");
      return json({ closed: !!(await prev.get("settings/preview-closed")) });
    }
    if (M === "POST" && seg[2] === "horarios") {
      if (pv) throw new HttpError(400, "Isso é feito no app publicado, depois de subir.");
      return json(await migrateAppts(store, prev, date));
    }
    if (M === "POST" && seg[2] === "trazer") {
      if (pv) throw new HttpError(400, "Isso é feito no app publicado, depois de subir.");
      const b = await body(req);
      const r = await migrate(store, prev, { pointsBalance: pb, addPoints: (...a) => extras().addPoints(...a), createClient, saveUser, date, t }, Array.isArray(b.ids) ? b.ids : null);
      return json(r);
    }
  }

  const cp = await campaigns()(req, store, seg, M);
  if (cp) return cp;
  const dk = await drinks()(req, store, seg, M);
  if (dk) return dk;

  // ---------- dinheiro da equipe, vendas, transferências ----------
  const bb = await barber()(req, store, seg);
  if (bb) return bb;

  // ---------- agenda, equipe e serviços ----------
  const ag = await agenda()(req, store, seg);
  if (ag) return ag;

  // ---------- painel do dono ----------
  if (seg[0] === "admin") {
    await requireUser(req, store, "dono");
    return admin(req, store, seg.slice(1), t);
  }

  throw new HttpError(404, "Não encontrado.");
}

async function allClients(store) {
  const keys = await store.list("users/");
  const users = [];
  for (const k of keys) {
    const u = await store.get(k); if (!u || u.role !== "cliente") continue;
    if (planExpired(u)) { expirePlan(u); await store.set(k, u); }
    users.push(u);
  }
  return users;
}

async function resetRequests(store, users) {
  const out = [];
  for (const k of await store.list("reset-requests/")) {
    const r = await store.get(k); const u = r && (users.find((x) => x.id === r.uid) || (await getUser(store, r.uid)));
    if (u) out.push({ id: u.id, name: u.name, role: u.role, phoneLabel: formatPhone(u.phone), at: r.at });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

async function admin(req, store, seg, t) {
  const M = req.method;
  const cycle = currentCycle(t);

  // ---------- tarefas a concluir ----------
  if (seg[0] === "tasks") {
    const all = async () => (await Promise.all((await store.list("tasks/")).map((k) => store.get(k)))).filter(Boolean);
    if (M === "GET" && !seg[1]) {
      const list = await all();
      return json({ open: list.filter((x) => !x.done).sort((a, b) => a.at.localeCompare(b.at)),
        done: list.filter((x) => x.done).sort((a, b) => b.done.at.localeCompare(a.done.at)).slice(0, 15) });
    }
    const me = await currentUser(req, store);
    if (M === "POST" && !seg[1]) {
      const b = await body(req); const text = String(b.text || "").trim().slice(0, 300);
      if (!text) throw new HttpError(400, "Escreva a tarefa.");
      const id = await addTask(store, { kind: "manual", text, byName: me.name });
      return json({ ok: true, id }, 201);
    }
    if (M === "POST" && seg[1] && seg[2] === "done") {
      const x = await store.get(`tasks/${seg[1]}`); if (!x) throw new HttpError(404, "Tarefa não encontrada.");
      const b = await body(req);
      x.done = b.undo ? null : { byId: me.id, byName: me.name, at: new Date().toISOString() };
      await store.set(`tasks/${seg[1]}`, x); return json({ ok: true, task: x });
    }
    if (M === "DELETE" && seg[1]) {
      const x = await store.get(`tasks/${seg[1]}`);
      if (x && x.kind !== "manual") throw new HttpError(400, "Essa tarefa é do app: marque como concluída.");
      await store.del(`tasks/${seg[1]}`); return json({ ok: true });
    }
    throw new HttpError(404, "Não encontrado.");
  }

  // ---------- conferência mensal dos cartões (InfinitePay não avisa o app: alguém confere no painel dela) ----------
  // Plano de dias (ex.: seg a qua, mais barato, para cliente novo). Só o dono muda.
  if (seg[0] === "plano-dias") {
    if (M === "GET") return json(applyPlanDays(await store.get("settings/plano-dias")));
    if (M === "PUT") {
      const b = await body(req);
      const cents = (v, d) => { const n = Math.round(Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) * 100); return Number.isInteger(n) && n >= 100 && n <= 100000 ? n : d; };
      const cur = { ...defaultPlanDays(), ...((await store.get("settings/plano-dias")) || {}) };
      const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : cur.days;
      if (!days.length) throw new HttpError(400, "Escolha pelo menos um dia.");
      const next = { enabled: b.enabled !== undefined ? !!b.enabled : cur.enabled, days, newOnly: b.newOnly !== undefined ? !!b.newOnly : cur.newOnly,
        corte: b.corte !== undefined ? cents(b.corte, cur.corte) : cur.corte, completo: b.completo !== undefined ? cents(b.completo, cur.completo) : cur.completo };
      await store.set("settings/plano-dias", next);
      return json(applyPlanDays(next));
    }
  }

  if (seg[0] === "cartoes") {
    const cfg = { day: 9, ...((await store.get("settings/cartoes")) || {}) };
    const c = isCycle(new URL(req.url).searchParams.get("cycle")) ? new URL(req.url).searchParams.get("cycle") : cycle;
    // Cada cliente é conferido um por um (Pago ou Cartão recusado). A tarefa só fica concluída quando todos foram conferidos.
    const cardUsers = async () => (await allClients(store)).filter((u) => u.active !== false && hasPlan(u) && u.method === "cartao" && !u.payerId && !u.courtesy && (!u.startCycle || u.startCycle <= c));
    if (M === "GET" && !seg[1]) {
      const users = await cardUsers();
      const done = await store.get(`cardcheck/${c}`);
      const items = (await store.get(`cardcheck-items/${c}`)) || {};
      const clients = users.map((u) => ({ id: u.id, name: u.name, phoneLabel: formatPhone(u.phone), price: priceFor(u), priceLabel: formatBRL(priceFor(u)), failed: (u.cardFailed || []).includes(c), planName: PLANS[u.plan].name,
        checked: items[u.id] || null, endsLabel: u.planEndsAfter ? planEndLabel(u.planEndsAfter) : null }))
        .sort((x, y) => Number(!!x.checked) - Number(!!y.checked) || Number(y.failed) - Number(x.failed) || x.name.localeCompare(y.name, "pt-BR"));
      return json({ cycle: c, cycleLabel: cycleLabel(c), day: cfg.day, due: t.d >= cfg.day || c < cycle, done: done || null, missing: clients.filter((x) => !x.checked).length, clients });
    }
    if (M === "PUT" && seg[1] === "settings") {
      const b = await body(req); const day = Math.round(Number(b.day));
      if (!(day >= 1 && day <= 28)) throw new HttpError(400, "Escolha um dia de 1 a 28.");
      await store.set("settings/cartoes", { ...cfg, day }); return json({ ok: true, day });
    }
    if (M === "POST" && seg[1] === "done") {
      const me = await currentUser(req, store);
      const b = await body(req);
      if (b.undo) { await store.del(`cardcheck/${c}`); return json({ ok: true, done: null }); }
      const items = (await store.get(`cardcheck-items/${c}`)) || {};
      const missing = (await cardUsers()).filter((u) => !items[u.id]).length;
      if (missing) throw new HttpError(400, `Ainda falta conferir ${missing} cliente${missing > 1 ? "s" : ""}.`);
      const done = { byId: me.id, byName: me.name, at: new Date().toISOString(), recep: !!me.__recep };
      await store.set(`cardcheck/${c}`, done); return json({ ok: true, done });
    }
    if (M === "POST" && seg[1] && seg[2] === "status") {
      const u = await getUser(store, seg[1]);
      if (!u || u.role !== "cliente") throw new HttpError(404, "Cliente não encontrado.");
      const b = await body(req);
      const set = new Set(u.cardFailed || []);
      if (b.failed) set.add(c); else set.delete(c);
      u.cardFailed = [...set].sort();
      await saveUser(store, u);
      const me = await currentUser(req, store);
      const items = (await store.get(`cardcheck-items/${c}`)) || {};
      if (b.checked === false) delete items[u.id]; else items[u.id] = { byName: me.name, at: new Date().toISOString(), failed: !!b.failed };
      await store.set(`cardcheck-items/${c}`, items);
      // Todos conferidos: a tarefa do mês fica concluída sozinha.
      const users = await cardUsers(); const missing = users.filter((x) => !items[x.id]).length;
      if (!missing && users.length && !(await store.get(`cardcheck/${c}`))) await store.set(`cardcheck/${c}`, { byId: me.id, byName: me.name, at: new Date().toISOString(), recep: !!me.__recep });
      if (missing) await store.del(`cardcheck/${c}`);
      return json({ ok: true, failed: !!b.failed, missing });
    }
    throw new HttpError(404, "Não encontrado.");
  }

  if (M === "GET" && seg[0] === "overview") {
    const users = await allClients(store);
    const keys = await store.list("payments/");
    const paidMap = new Map();
    for (const k of keys) {
      const [, c, uid] = k.split("/");
      if (!paidMap.has(uid)) paidMap.set(uid, new Set());
      paidMap.get(uid).add(c);
    }
    // Recebido pelo app no ciclo atual
    let receivedApp = 0;
    for (const k of keys.filter((k) => k.startsWith(`payments/${cycle}/`))) {
      const p = await store.get(k); if (p) receivedApp += p.amount || 0;
    }
    const pushUids = new Set((await store.list("push/")).map((k) => k.split("/")[1]));
    const nameById = new Map(users.map((x) => [x.id, x.name]));
    const byIdAll = new Map(users.map((x) => [x.id, x]));
    const clients = await Promise.all(users.map(async (u) => {
      const st = clientStatus(await withPayer(store, u, byIdAll), paidMap.get(u.id) || new Set(), t);
      const deps = (u.dependents || []).filter((d) => d.active !== false).map((d) => {
        const dv = depAsClient(u, d);
        return { id: d.id, name: d.name, birthLabel: birthLabel(d.birthDate), plan: d.plan || "nenhum", planName: PLANS[d.plan]?.name || "Sem plano", price: PLANS[d.plan] ? priceFor(dv) : 0, method: d.method || null, startCycle: d.startCycle || null, customPrice: Number.isInteger(d.price) ? d.price : null,
          status: clientStatus(dv, paidMap.get(`${u.id}~${d.id}`) || new Set(), t) };
      });
      return { ...publicUser(u), status: st, paidCycles: [...(paidMap.get(u.id) || [])].sort(), dependents: deps, referredBy: u.referredBy || null, referredByName: u.referredBy ? nameById.get(u.referredBy) || null : null, referralCounted: !!u.referralCounted, closedBy: u.closedBy || null, createdBy: u.createdBy || null, refCode: u.refCode || null,
        fiado: u.fiado ? { enabled: !!u.fiado.enabled, limit: u.fiado.limit || 0, balance: u.fiado.balance || 0 } : null, birthMD: u.birthDate ? u.birthDate.slice(5, 10) : null, pushOn: pushUids.has(u.id), payerName: u.payerId ? nameById.get(u.payerId) || null : null };
    }));
    clients.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    // aniversariantes dos próximos 7 dias (inclui dependentes)
    const isoToday = `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
    const next7 = []; for (let i = 0; i < 7; i++) { const d = new Date(Date.parse(isoToday) + i * 864e5).toISOString(); next7.push(d.slice(5, 10)); }
    const birthdays = [];
    for (const u of users) {
      if (u.active === false) continue;
      const people = [{ id: u.id, name: u.name, bd: u.birthDate, phone: u.phone }].concat((u.dependents || []).filter((d) => d.active !== false).map((d) => ({ id: u.id, depId: d.id, name: d.name, bd: d.birthDate, phone: u.phone, of: u.name })));
      for (const pp of people) { if (!pp.bd) continue; const i = next7.indexOf(pp.bd.slice(5, 10)); if (i >= 0) birthdays.push({ id: pp.id, depId: pp.depId || null, name: pp.name, of: pp.of || null, inDays: i, date: pp.bd.slice(8, 10) + "/" + pp.bd.slice(5, 7), age: t.y - Number(pp.bd.slice(0, 4)) }); }
    }
    birthdays.sort((a, b) => a.inDays - b.inDays);
    // possíveis duplicados: mesmo nome (sem acento/maiúscula) e mesma data de nascimento, ou mesmo nome e um deles sem celular
    const norm = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const groups = new Map();
    for (const u of users) { if (u.active === false) continue; const k = norm(u.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(u); }
    const duplicates = [];
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const sameBirth = a.birthDate && b.birthDate && a.birthDate === b.birthDate;
        const noPhone = !a.phone || !b.phone;
        if (sameBirth || noPhone || (!a.birthDate || !b.birthDate)) duplicates.push({ a: { id: a.id, name: a.name, phoneLabel: formatPhone(a.phone), planName: PLANS[a.plan]?.name || "Sem plano" }, b: { id: b.id, name: b.name, phoneLabel: formatPhone(b.phone), planName: PLANS[b.plan]?.name || "Sem plano" }, why: sameBirth ? "mesmo nome e mesma data de nascimento" : "mesmo nome" });
      }
    }
    const fiadoOpen = clients.filter((c) => c.fiado && c.fiado.balance > 0).map((c) => ({ id: c.id, name: c.name, balance: c.fiado.balance, limit: c.fiado.limit }));
    const summary = { total: 0, em_dia: 0, a_vencer: 0, vence_hoje: 0, atrasado: 0, pausado: 0, inativo: 0, pix: 0, cartao: 0, previsto: 0, homens: 0, mulheres: 0, semSexo: 0, sem_plano: 0, clientes: 0, assinantes: 0 };
    for (const c of clients) {
      summary[c.status.state]++;
      if (c.active) summary.clientes++;
      if (c.active && c.plan !== "nenhum") { summary.assinantes++; summary[c.method]++; summary.previsto += c.price; }
      if (c.active) { summary.total++; if (c.sex === "M") summary.homens++; else if (c.sex === "F") summary.mulheres++; else summary.semSexo++; }
    }
    return json({
      today: `${String(t.d).padStart(2, "0")}/${String(t.m).padStart(2, "0")}/${t.y}`, day: t.d,
      cycle, cycleLabel: cycleLabel(cycle), nextCycle: addMonths(cycle, 1),
      summary: { ...summary, recebidoApp: receivedApp, recebidoAppLabel: formatBRL(receivedApp), previstoLabel: formatBRL(summary.previsto) },
      clients,
      messages: await getMessages(store),
      resetRequests: await resetRequests(store, users),
      notices: await noticesList(store),
      refunds: await refundsList(store),
      lowRatings: (await Promise.all((await store.list("ratings/")).slice(-100).map((k) => store.get(k)))).filter((r) => r && r.stars <= 2 && !r.seen).length,
      redeemPending: (await Promise.all((await store.list("redeem/")).map((k) => store.get(k)))).filter((r) => r && r.status === "pendente").length,
      birthdays, duplicates, fiadoOpen, fiadoTotal: fiadoOpen.reduce((x, c) => x + c.balance, 0),
      recoveryLeft: ((await getUser(store, (await store.get("meta/owner"))?.id))?.recovery || []).length,
      lastBackup: (await store.get("meta/last-backup")) || null,
    });
  }

  // Baixar uma cópia de todos os dados (só o dono; a recepção é barrada em recepcao.mjs).
  if (M === "GET" && seg[0] === "backup") {
    await requireUser(req, store, "dono");
    const snap = await snapshot(store);
    const gz = gzipJson(snap);
    if (gz.length > 5_500_000) throw new HttpError(413, "A cópia ficou grande demais para baixar pelo app. As cópias diárias continuam guardadas.");
    return new Response(gz, { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="backup-queiroz-${snap.at.slice(0, 10)}.json.gz"`, "cache-control": "no-store" } });
  }

  if (M === "POST" && seg[0] === "refunds" && seg[1] && seg[2] === "done") {
    const r = await store.get(`refunds/${seg[1]}`);
    if (!r) throw new HttpError(404, "Devolução não encontrada.");
    r.done = true; r.doneAt = new Date().toISOString();
    await store.set(`refunds/${seg[1]}`, r);
    return json({ ok: true });
  }

  if (M === "DELETE" && seg[0] === "notices" && seg[1]) {
    await store.del(`notices/${seg[1]}`);
    return json({ ok: true });
  }

  if (M === "DELETE" && seg[0] === "reset-requests" && seg[1]) {
    await store.del(`reset-requests/${seg[1]}`);
    return json({ ok: true });
  }

  if (M === "POST" && seg[0] === "recovery-codes") {
    const me = await requireUser(req, store, "dono");
    const codes = newRecoveryCodes();
    me.recovery = codes.map(hashRecoveryCode);
    await saveUser(store, me);
    return json({ recoveryCodes: codes });
  }

  if (seg[0] === "messages" && !seg[1]) {
    if (M === "GET") return json(await getMessages(store));
    if (M === "PUT") {
      let clean;
      try { clean = validateMessages(await body(req)); } catch (e) { throw new HttpError(400, e.message); }
      const saved = (await store.get("settings/messages")) || { texts: {}, settings: {} };
      const next = { texts: { ...saved.texts, ...clean.texts }, settings: { ...saved.settings, ...clean.settings }, updatedAt: new Date().toISOString() };
      await store.set("settings/messages", next);
      return json(mergeMessages(next));
    }
  }

  if (M === "POST" && seg[0] === "clients" && !seg[1]) {
    const u = await createClient(store, await body(req), t);
    return json({ client: publicUser(u) }, 201);
  }

  if (seg[0] === "clients" && seg[1]) {
    const u = await getUser(store, seg[1]);
    if (!u || u.role !== "cliente") throw new HttpError(404, "Cliente não encontrado.");

    if (M === "PUT" && !seg[2]) {
      const data = validateClientInput(await body(req), { partial: true });
      if (data.phone && data.phone !== u.phone) {
        if (await store.get(`phones/${data.phone}`)) throw new HttpError(409, "Esse celular já está cadastrado.");
        await store.del(`phones/${u.phone}`);
        await store.set(`phones/${data.phone}`, { id: u.id });
      }
      const deactivating = data.active === false && u.active !== false;
      Object.assign(u, data);
      if (u.price === null) delete u.price;
      if (u.planCuts === null) delete u.planCuts;
      if (u.payerId) {
        const payer = u.payerId === u.id ? null : await getUser(store, u.payerId);
        if (!payer || payer.role !== "cliente" || payer.payerId) throw new HttpError(400, "Escolha quem paga entre os clientes com plano.");
        u.method = payer.method || u.method;
      } else delete u.payerId;
      if (deactivating) u.tokenVersion = (u.tokenVersion || 0) + 1; // desconecta o aparelho do cliente
      await saveUser(store, u);
      return json({ client: publicUser(u) });
    }

    // Apagar de vez: só cadastro sem nenhum histórico (cadastro errado ou de teste). Com histórico, use Desativar.
    if (M === "DELETE" && !seg[2]) {
      const hasPay = (await store.list("payments/")).some((k) => k.split("/")[2]?.split("~")[0] === u.id);
      const hasAppt = (await store.list(`client-appts/${u.id}/`)).length > 0;
      const hasPts = !!(await store.get(`pts/${u.id}`))?.entries?.length;
      if (hasPay || hasAppt || hasPts) throw new HttpError(409, "Este cliente já tem histórico (pagamento, horário ou pontos). Use Desativar: ele some das listas e o histórico fica guardado.");
      if (u.phone) await store.del(`phones/${u.phone}`);
      for (const k of await store.list(`push/${u.id}/`)) await store.del(k);
      await store.del(`users/${u.id}`);
      return json({ ok: true });
    }

    if (M === "POST" && seg[2] === "plan-end") {
      const me = await currentUser(req, store); const b = await body(req);
      await schedulePlanEnd(store, u, t, { id: me.id, name: me.name }, !!b.undo);
      return json({ ok: true, client: publicUser(u) });
    }

    if (M === "POST" && seg[2] === "access") {
      const token = randomToken();
      await store.set(`access/${token}`, { uid: u.id, exp: Date.now() + ACCESS_DAYS * 864e5 });
      await store.del(`reset-requests/${u.id}`);
      const link = `${publicBase(req)}/acesso/${token}`;
      const { texts } = await getMessages(store);
      const message = fill(texts[u.pinHash ? "novo_codigo" : "convite_app"], {
        cliente: u.name.split(" ")[0], nome_completo: u.name, link, barbearia: "Barbearia do Queiroz",
      });
      return json({ link, message, whatsapp: `https://wa.me/${u.phone}?text=${encodeURIComponent(message)}` });
    }

    if (M === "GET" && seg[2] === "payments") {
      return json({ payments: (await paymentsFor(store, u.id)).map((p) => ({ ...p, cycleLabel: cycleLabel(p.cycle) })) });
    }

    if (M === "POST" && seg[2] === "payments") {
      const b = await body(req);
      if (!isCycle(b.cycle)) throw new HttpError(400, "Mês inválido.");
      const amount = b.amount === undefined || b.amount === "" ? priceFor(u) : Math.round(Number(String(b.amount).replace(",", ".")) * 100);
      if (!Number.isFinite(amount) || amount < 0) throw new HttpError(400, "Valor inválido.");
      const method = ["pix", "dinheiro", "cartao", "outro"].includes(b.method) ? b.method : "pix";
      await recordPayment(store, {
        id: `manual-${randomToken(5)}`, uid: u.id, cycle: b.cycle, amount, method, source: "manual",
        note: String(b.note || "").slice(0, 200), paidAt: new Date().toISOString(),
      });
      return json({ ok: true }, 201);
    }

    if (M === "DELETE" && seg[2] === "payments" && seg[3] && seg[4]) {
      const key = `payments/${seg[3]}/${u.id}/${seg[4]}`;
      const p = await store.get(key);
      if (!p) throw new HttpError(404, "Pagamento não encontrado.");
      if (p.source !== "manual") throw new HttpError(400, "Pagamento confirmado pela InfinitePay não pode ser apagado aqui. Faça o estorno no app da InfinitePay.");
      await store.del(key);
      return json({ ok: true });
    }

    if (M === "POST" && seg[2] === "card-failed") {
      const b = await body(req);
      if (!isCycle(b.cycle)) throw new HttpError(400, "Mês inválido.");
      const set = new Set(u.cardFailed || []);
      if (b.failed) set.add(b.cycle); else set.delete(b.cycle);
      u.cardFailed = [...set].sort();
      await saveUser(store, u);
      return json({ client: publicUser(u) });
    }
  }

  // Importação: uma pessoa por linha -> Nome; Celular; Plano; Forma; Valor (opcional)
  if (M === "POST" && seg[0] === "import") {
    const b = await body(req);
    const lines = String(b.text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const results = [];
    for (const [i, line] of lines.entries()) {
      const parts = line.split(/;|\t/).map((c) => c.trim());
      if (i === 0 && /nome/i.test(parts[0]) && /cel|tel|fone/i.test(parts[1] || "")) continue; // cabeçalho
      const sexCol = parts.find((c, k) => k >= 2 && SEX_RE.test(c));
      const rest = parts.filter((c, k) => !(k >= 2 && SEX_RE.test(c)));
      const [name, phone, planRaw = "", methodRaw = "", priceRaw = ""] = rest;
      const sex = sexCol === undefined ? undefined : sexCol;
      const plan = /complet/i.test(planRaw) ? "completo" : /corte/i.test(planRaw) ? "corte" : "nenhum";
      const method = /cart|cr[eé]d/i.test(methodRaw) ? "cartao" : "pix";
      try {
        // Já cadastrado e a linha traz o plano: atualiza plano, forma e valor (não duplica)
        const np0 = normalizePhone(phone);
        const ex = np0 && planRaw.trim() ? await store.get(`phones/${np0}`) : null;
        const exU = ex ? await getUser(store, ex.id) : null;
        if (exU && exU.role === "cliente") {
          const data = validateClientInput({ plan, method, price: priceRaw || null }, { partial: true });
          if (!b.dryRun) { Object.assign(exU, data); if (exU.price === null) delete exU.price; await saveUser(store, exU); }
          results.push({ line: i + 1, ok: true, updated: true, name: exU.name, phone: formatPhone(np0), plan, method });
          continue;
        }
        if (b.dryRun) {
          validateClientInput({ name, phone, plan, method, price: priceRaw || undefined, sex });
          const np = normalizePhone(phone);
          if (await store.get(`phones/${np}`)) throw new HttpError(409, "celular já cadastrado");
          results.push({ line: i + 1, ok: true, name, phone: formatPhone(np), plan, method });
        } else {
          const u = await createClient(store, { name, phone, plan, method, price: priceRaw || undefined, sex }, t);
          results.push({ line: i + 1, ok: true, name: u.name, phone: formatPhone(u.phone), plan, method });
        }
      } catch (e) {
        results.push({ line: i + 1, ok: false, name, error: e.message });
      }
    }
    return json({ results, created: results.filter((r) => r.ok && !r.updated).length, updated: results.filter((r) => r.updated).length });
  }

  throw new HttpError(404, "Não encontrado.");
}

async function refundsList(store) {
  const keys = await store.list("refunds/");
  const all = await Promise.all(keys.map(async (k) => ({ key: k.slice(8), ...(await store.get(k)) })));
  return all.filter((r) => !r.done);
}

async function noticesList(store) {
  const keys = (await store.list("notices/")).slice(-30);
  return (await Promise.all(keys.map(async (k) => ({ key: k.slice(8), ...(await store.get(k)) })))).reverse();
}

let _agenda = null;
function agenda() {
  return (_agenda ||= agendaRoutes({ json, HttpError, body, requireUser, getUser, saveUser, publicBase, createClient, today, env, planState, startCheckout,
    onApptFinished: async (store, a) => {
      await extras().onApptFinished(store, a).catch((e) => console.error("pontos", e));
      await historico().onFinished(store, a).catch((e) => console.error("historico", e));
      if (a.clientId) await afterFinish(store, a, await getUser(store, a.clientId), avisosDeps()).catch((e) => console.error("aviso", e));
      if (a.barberId) await barber().checkGoal(store, a.barberId, a.date).catch((e) => console.error("meta", e));
    } }));
}
let _barber = null;
function barber() {
  return (_barber ||= barberRoutes({ json, HttpError, body, requireUser, getUser, saveUser, today, planState, agendaSettings: getAgendaSettings,
    addPoints: (...a) => extras().addPoints(...a) }));
}
let _drinks = null;
function drinks() { return (_drinks ||= drinkRoutes({ json, HttpError, body, requireUser, saveUser })); }
let _campaigns = null;
function campaigns() {
  return (_campaigns ||= campaignRoutes({ json, HttpError, body, requireUser, getUser, saveUser,
    nowDate: (req) => { const t = today(req); return `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`; },
    addPoints: (...a) => extras().addPoints(...a) }));
}

let _historico = null;
function historico() { return (_historico ||= historicoRoutes({ json, HttpError, body, requireUser, getUser, saveUser })); }

let _extras = null;
function extras() {
  return (_extras ||= extrasRoutes({ json, HttpError, body, requireUser, getUser, saveUser, today, parseBirthDate, createClient }));
}

/** Dependente visto como "cliente" para as regras de cobrança (usa o vencimento e a forma do titular se não tiver próprios). */
function depAsClient(u, d) {
  return { ...u, plan: d.plan || "nenhum", price: d.price, startCycle: d.startCycle || u.startCycle, method: d.method || u.method, cardFailed: d.cardFailed || [], active: d.active !== false };
}
async function dependentsView(store, u, t) {
  const out = [];
  for (const d of (u.dependents || []).filter((d) => d.active !== false)) {
    const dv = depAsClient(u, d);
    const st = clientStatus(dv, await paidCyclesFor(store, `${u.id}~${d.id}`), t);
    out.push({ id: d.id, name: d.name, birthLabel: birthLabel(d.birthDate), plan: d.plan || "nenhum", planName: PLANS[d.plan]?.name || "Sem plano", price: PLANS[d.plan] ? priceFor(dv) : 0, method: dv.method, startCycle: d.startCycle || null, state: st.state, payCycle: st.payCycle });
  }
  return out;
}

/** Situação do plano (titular ou dependente). */
async function planState(store, u, t, depId = null) {
  if (depId) { const d = (u.dependents || []).find((x) => x.id === depId); if (d) return clientStatus(depAsClient(u, d), await paidCyclesFor(store, `${u.id}~${depId}`), t); }
  return clientStatus(await withPayer(store, u), await paidCyclesFor(store, depId ? `${u.id}~${depId}` : u.id), t);
}

/** Plano pago junto com outro cliente (ex.: pai paga o do filho maior de idade): segue a forma e o cartão recusado de quem paga. */
async function withPayer(store, u, byId = null) {
  if (!u?.payerId) return u;
  const p = byId ? byId.get(u.payerId) : await getUser(store, u.payerId);
  if (!p || p.active === false) return u;
  return { ...u, method: p.method, cardFailed: p.cardFailed || [], startCycle: u.startCycle || p.startCycle };
}

/** Clientes cujo plano é pago por u, com a mensalidade em aberto. */
async function paidTogether(store, u, t) {
  const out = [];
  for (const x of await allClients(store)) {
    if (x.payerId !== u.id || x.active === false || !PLANS[x.plan]) continue;
    const st = clientStatus(await withPayer(store, x), await paidCyclesFor(store, x.id), t);
    out.push({ id: x.id, name: x.name, price: priceFor(x), payCycle: st.payCycle, state: st.state });
  }
  return out;
}

/** Abre um link de pagamento da InfinitePay para algo que não é a mensalidade (ex.: horário pago adiantado). */
/** Na prévia nunca chama a InfinitePay: abre uma tela de pagamento de teste. */
async function checkoutLink(req, args) {
  if (isPreview(req, req._ctx)) return { url: `${origin(req)}/api/teste-pagamento?o=${encodeURIComponent(args.orderNsu)}`, fake: true };
  return createCheckoutLink(args);
}

async function startCheckout(req, store, { kind, uid, date, apptId, amount, description, customer }) {
  const orderNsu = `a-${date}-${apptId}-${randomToken(4)}`;
  const base = publicBase(req);
  const link = await checkoutLink(req, {
    handle: handle(), apiKey: apiKey(), description: description.slice(0, 120), price: amount, orderNsu,
    redirectUrl: `${base}/retorno`, webhookUrl: `${base}/api/webhook/infinitepay`, customer,
  });
  await store.set(`charges/${orderNsu}`, { orderNsu, fake: !!link.fake, kind, uid, date, apptId, amount, url: link.url, createdAt: new Date().toISOString() });
  return link.url;
}

// desconto por indicação que cabe nesta cobrança (só mensalidades, não a conta; mínimo R$1 a pagar; cartão não abate sozinho)
function planDiscount(u, parts) {
  if (!(u.planCredit > 0) || u.method === "cartao") return 0;
  const plan = parts.filter((p) => !p.kind).reduce((a, p) => a + p.amount, 0);
  return Math.max(0, Math.min(u.planCredit, plan - 100));
}
/** Prévia = qualquer endereço que não seja o de produção (ex.: 6757abc--app-barbeariadoqueiroz.netlify.app). */

export function isPreview(req, context) {
  const c = context?.deploy?.context;
  if (c && c !== "production" && c !== "dev") return true;
  return new URL(req.url).hostname.includes("--");
}

const SHOP = "Barbearia do Queiroz";
function avisosDeps(base) {
  return {
    sendPush: (store, uid, msg) => sendPush(store, uid, msg).catch((e) => { console.error("push", e); return 0; }),
    messages: getMessages, clients: allClients, saveUser,
    addPoints: (...a) => extras().addPoints(...a),
    birthdayPoints: async (store) => (await extras().pointsSettings(store)).birthday || 0,
    shopName: SHOP, appUrl: `${base || env("PUBLIC_URL") || "https://app-barbeariadoqueiroz.netlify.app"}/app`,
  };
}

/** Função agendada (a cada 15 min, só no app publicado). */
export async function runScheduled(now = new Date()) {
  const store = await db(false);
  applyPlanDays(await store.get("settings/plano-dias"));
  const t = todayInSaoPaulo(now);
  const date = `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
  await sendDueCampaigns(store, now.getTime()).catch((e) => console.error("avisos agendados", e));
  // Antes da data de abertura do app (Ajustes › Horário e regras da agenda) não sai aviso automático.
  const openFrom = (await store.get("settings/agenda"))?.openFrom;
  if (openFrom && date < openFrom) return { fechado: openFrom };
  await sendDrinkOffers(store, avisosDeps(), { now: now.getTime() }).catch((e) => console.error("bebida", e));
  return runAvisos(store, { date, min: nowMinutesSP(now) }, avisosDeps());
}
export { runAvisos, avisosDeps as _avisosDeps };

/** Função agendada de backup (1x por dia, só no app publicado). */
export async function runDailyBackup(now = new Date()) {
  const t = todayInSaoPaulo(now);
  return runBackup(await db(false), `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`);
}

/**
 * Na prévia as senhas de produção podem não existir (variável "secret" só vale em produção).
 * Então a prévia cria as suas, sorteadas e guardadas só no armazenamento da prévia. Nada fica no código.
 */
async function previewSecrets(store) {
  if (env("SESSION_SECRET") && env("OWNER_SETUP_TOKEN")) return;
  let s = await store.get("settings/preview-secrets");
  if (!s) { s = { session: randomToken(32), setup: "previa-" + randomToken(6) }; await store.set("settings/preview-secrets", s); s = await store.get("settings/preview-secrets"); }
  if (!env("SESSION_SECRET")) process.env.SESSION_SECRET = s.session;
  if (!env("OWNER_SETUP_TOKEN")) process.env.OWNER_SETUP_TOKEN = s.setup;
}

/**
 * Prévia fechada (depois de publicar): o dono toca "Fechar a prévia" no app oficial. A partir daí a prévia não aceita
 * mais nada (nem agendar, nem pagar) e mostra "O app mudou de endereço". O dono ainda entra e consulta (só leitura).
 */
async function previewMoved(req, store) {
  const closed = await store.get("settings/preview-closed");
  if (!closed) return null;
  const path = new URL(req.url).pathname.replace(/^\/api/, "").replace(/\/+$/, "");
  if (req.method === "GET" && path === "/config") return null;
  if (path === "/login" || path === "/logout") return null;
  if (req.method === "GET") { const u = await currentUser(req, store).catch(() => null); if (u && u.role === "dono" && !u.__recep) return null; }
  return json({ error: `O app da barbearia mudou de endereço. Abra o app novo: ${closed.url}`, moved: closed.url }, 410);
}

export async function handleApi(req, context) {
  try {
    req._ctx = context;
    const pv = isPreview(req, context);
    const store = await db(pv);
    if (pv) await previewSecrets(store);
    applyPlanDays(await store.get("settings/plano-dias"));
    if (pv) { const moved = await previewMoved(req, store); if (moved) return moved; }
    return await route(req, store);
  } catch (e) {
    if (e instanceof HttpError || (e.status && e.message)) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Erro no servidor. Tente de novo em instantes." }, 500);
  }
}
