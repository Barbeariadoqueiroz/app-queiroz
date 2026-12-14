// Termos/privacidade, avaliação, pontos, desafio do mês (indique e ganhe) e dependentes.
// Recebe as funções comuns do api.mjs por parâmetro (ctx).
import { mutate } from "./store.mjs";
import { newId, randomToken, formatPhone, normalizePhone } from "./auth.mjs";
import { PLANS, isCycle, priceFor } from "./billing.mjs";

// ---------- padrões (tudo editável pelo dono) ----------
export function defaultPointsSettings() {
  return {
    enabled: true,
    perReal: 1,                      // pontos por R$1 pago em avulso
    plan: { corte: 100, completo: 120 }, // por mensalidade paga (assinante ganha pela mensalidade, não por corte)
    pixOnTime: 20,                   // mensalidade paga até o dia 8
    rate: 10,                        // avaliou o atendimento
    referral: 100,                   // indicado pagou o 1º mês
    referralAvulso: 50,              // indicado só cortou avulso (1ª vez atendido)
    birthday: 200,
    pushOn: 50,                      // ligou os avisos no celular (1 vez na vida)
    validityMonths: 12,
    rewards: [
      { id: "prod20", name: "R$ 20 de desconto em produto", pts: 500, active: true },
      { id: "pomada", name: "Pomada modeladora", pts: 600, active: true },
      { id: "barba", name: "Barba com toalha quente", pts: 650, active: true },
      { id: "corte", name: "Corte grátis", pts: 1000, active: true },
      { id: "combo", name: "Combo grátis", pts: 1500, active: true },
    ],
  };
}
// índice de quem tem desconto por indicação a usar (para o dono ver sem varrer todos os clientes)
export async function syncPlanCredit(store, u) {
  if (u.planCredit > 0) await store.set(`plancredit/${u.id}`, { uid: u.id, name: u.name, amount: u.planCredit, card: u.method === "cartao" });
  else await store.del(`plancredit/${u.id}`);
}
// preço do 1º corte e preço cheio (para "de R$40 por R$20" e "50% off")
async function firstCutInfo(store) {
  const ag = (await store.get("settings/agenda")) || {};
  const fc = { on: true, svc: "corte", price: 2000, ...(ag.firstCut || {}) };
  const svc = (ag.services || []).find((s) => s.id === fc.svc);
  const full = svc ? svc.price : 4000;
  if (!fc.on || !(fc.price < full)) return null;
  return { price: fc.price, full, pct: Math.round((1 - fc.price / full) * 100) };
}
export function defaultChallenge() {
  return {
    enabled: true,
    title: "Desafio do mês: Indique e Ganhe",
    rules: "Indique amigos para o clube. A indicação conta quando o seu amigo paga o 1º mês do plano. Quem mais indicar no mês ganha.",
    prizes: "1º lugar: 1 mês de plano grátis (ou 50% no avulso)\n2º lugar: 30% de desconto\n3º lugar: 25% de desconto\nIndicou 1 ou mais: 20% de desconto",
    // "indicou, fechou, ganhou": desconto na próxima mensalidade de quem indicou (assinante)
    refDiscount: { on: true, type: "fixo", value: 1000 }, // fixo = centavos; pct = % do plano
    // mensagem que o cliente manda no WhatsApp ({preco} = preço do 1º corte, {link}, {codigo}, {nome})
    shareText: "Ganhei um desconto para te dar: seu 1º corte na Barbearia do Queiroz sai por {preco} (de {preco_cheio}). Garante aqui: {link}",
    // explicação na aba Indique ({desconto} = % do 1º corte, {premio} = desconto de quem indica)
    giftText: "Presenteie um amigo com {desconto} off no 1º corte. Você não paga nada e ainda ganha {premio} de desconto se ele assinar o plano.",
  };
}
export const DEFAULT_TERMS = {
  version: 0, // 0 = ainda não publicado (ninguém precisa aceitar)
  terms: "Termos de Uso do app da Barbearia do Queiroz.\n\n(Cole aqui o texto revisado dos Termos de Uso e das regras do clube.)",
  privacy: "Política de Privacidade.\n\n(Cole aqui o texto revisado da Política de Privacidade.)",
};
const RATE_TAGS = ["Corte caprichado", "Pontualidade", "Atendimento", "Ambiente", "Limpeza", "Preço justo"];

const firstName = (n) => String(n || "").split(" ")[0];
const monthOf = (date) => date.slice(0, 7);

export function extrasRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser, today, PLAN_NAMES, createClient } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  const nowDate = (req) => { const t = today(req); return `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`; };

  const getPS = async (store) => { const s = await store.get("settings/points"); const d = defaultPointsSettings(); return s ? { ...d, ...s, plan: { ...d.plan, ...(s.plan || {}) } } : d; };
  const getCH = async (store) => ({ ...defaultChallenge(), ...((await store.get("settings/challenge")) || {}) });
  const getTerms = async (store) => ({ ...DEFAULT_TERMS, ...((await store.get("settings/terms")) || {}) });

  // ---------- pontos (extrato por cliente, gravado com etag) ----------
  async function addPoints(store, uid, pts, what, date) {
    if (!pts) return;
    const ps = await getPS(store);
    if (!ps.enabled && pts > 0) return;
    const exp = (() => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + ps.validityMonths, d)).toISOString().slice(0, 10); })();
    await mutate(store, `pts/${uid}`, (doc) => { doc.entries ||= []; doc.entries.push({ id: newId(), pts: Math.round(pts), what: String(what).slice(0, 80), date, exp: pts > 0 ? exp : null }); }, () => ({ entries: [] }));
  }
  /** Saldo: ganhos ainda válidos menos o que já foi usado (usa primeiro o que vence antes). */
  function balance(doc, date) {
    const gains = (doc?.entries || []).filter((e) => e.pts > 0).sort((a, b) => a.exp.localeCompare(b.exp)).map((e) => ({ ...e, left: e.pts }));
    let spent = -(doc?.entries || []).filter((e) => e.pts < 0).reduce((a, e) => a + e.pts, 0);
    // o que foi gasto consome os ganhos mais antigos (inclusive os que já venceram, se o gasto foi antes)
    for (const g of gains) { const use = Math.min(g.left, spent); g.left -= use; spent -= use; }
    const valid = gains.filter((g) => g.exp >= date);
    const total = valid.reduce((a, g) => a + g.left, 0);
    const soon = valid.filter((g) => g.left > 0 && g.exp <= addDaysStr(date, 30)).reduce((a, g) => a + g.left, 0);
    return { total, soon };
  }
  const addDaysStr = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

  // ---------- ganchos chamados pelo resto do app ----------
  async function onPlanPaid(store, { uid, cycle, method, paidAt, depName }) {
    const ps = await getPS(store);
    const u = await getUser(store, uid.split("~")[0]);
    if (!u) return;
    const plan = uid.includes("~") ? (u.dependents || []).find((d) => d.id === uid.split("~")[1])?.plan : u.plan;
    const date = (paidAt || new Date().toISOString()).slice(0, 10);
    if (!uid.includes("~") && !u.firstPaidAt) { u.firstPaidAt = date; await saveUser(store, u); }
    const base = ps.plan[plan] || 0;
    if (base) await addPoints(store, u.id, base, `Mensalidade ${cycle.slice(5)}/${cycle.slice(0, 4)}${depName ? ` (${firstName(depName)})` : ""}`, date);
    if (method === "pix" && ps.pixOnTime && date <= `${cycle}-08`) await addPoints(store, u.id, ps.pixOnTime, "Pix pago até o dia 8", date);
    // indicação: conta quando o indicado paga o 1º mês
    if (!uid.includes("~") && u.referredBy && !u.referralCounted) {
      u.referralCounted = date; await saveUser(store, u);
      await store.set(`referrals/${monthOf(date)}/${u.id}`, { referrer: u.referredBy, referred: u.id, name: u.name, date, status: "ok" });
      await addPoints(store, u.referredBy, ps.referral, `Indicação: ${firstName(u.name)} assinou`, date);
      await giveRefDiscount(store, u.referredBy, u, date);
    }
  }
  // desconto na próxima mensalidade de quem indicou (só assinante). Fica em user.planCredit (centavos).
  async function giveRefDiscount(store, referrerId, referred, date) {
    const ch = await getCH(store); const rd = ch.refDiscount || {};
    if (!rd.on || !(rd.value > 0)) return;
    const r = await getUser(store, referrerId);
    if (!r || r.role !== "cliente" || !PLANS[r.plan] || r.active === false) return;
    const amount = rd.type === "pct" ? Math.round((priceFor(r) * Math.min(100, rd.value)) / 100) : Math.round(rd.value);
    if (!(amount > 0)) return;
    r.planCredit = (r.planCredit || 0) + amount;
    r.planCreditItems = [...(r.planCreditItems || []), { amount, from: referred.id, why: `Indicação: ${firstName(referred.name)} assinou`, date }].slice(-30);
    await saveUser(store, r); await syncPlanCredit(store, r);
  }
  async function takeRefDiscount(store, referrerId, referredId) {
    const r = await getUser(store, referrerId); if (!r?.planCreditItems) return;
    const i = r.planCreditItems.findIndex((x) => x.from === referredId && !x.removed); if (i < 0) return;
    const it = r.planCreditItems[i];
    r.planCredit = Math.max(0, (r.planCredit || 0) - it.amount); it.removed = true;
    await saveUser(store, r); await syncPlanCredit(store, r);
  }
  async function onApptFinished(store, a) {
    if (!a.clientId) return;
    const ps = await getPS(store);
    const paid = a.payment === "plano" ? 0 : (a.price || 0);
    const pts = Math.floor((paid / 100) * ps.perReal);
    if (pts > 0) await addPoints(store, a.clientId, pts, `Atendimento ${a.date.slice(8)}/${a.date.slice(5, 7)}`, a.date);
    // indicado que veio cortar avulso: quem indicou ganha pontos uma vez (o desconto só vem se ele assinar)
    const u = await getUser(store, a.clientId);
    if (u && u.referredBy && !u.referralAvulsoAt && !u.referralCounted && a.payment !== "plano" && (ps.referralAvulso ?? 50) > 0) {
      u.referralAvulsoAt = a.date; await saveUser(store, u);
      await addPoints(store, u.referredBy, ps.referralAvulso ?? 50, `Indicação: ${firstName(u.name)} veio cortar`, a.date);
    }
  }

  async function refCode(store, u) {
    if (u.refCode) return u.refCode;
    let code;
    for (let i = 0; i < 20; i++) {
      code = (firstName(u.name).normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 6) || "QZ") + Math.floor(100 + Math.random() * 900);
      if (!(await store.get(`refcode/${code}`))) break;
    }
    await store.set(`refcode/${code}`, { uid: u.id });
    u.refCode = code; await saveUser(store, u);
    return code;
  }

  async function ranking(store, month, users) {
    const keys = await store.list(`referrals/${month}/`);
    const rows = await Promise.all(keys.map((k) => store.get(k)));
    const by = new Map();
    for (const r of rows) if (r && r.status === "ok") by.set(r.referrer, (by.get(r.referrer) || 0) + 1);
    const list = [...by.entries()].map(([uid, n]) => ({ uid, n })).sort((a, b) => b.n - a.n);
    for (const r of list) { const u = users ? users.get(r.uid) : await getUser(store, r.uid); r.name = u ? (u.challengeAnon ? "Anônimo" : `${firstName(u.name)} ${(u.name.split(" ").slice(-1)[0] || "")[0] || ""}.`) : "—"; }
    return { list, rows };
  }

  const route = async function (req, store, seg) {
    const M = req.method;
    const url = new URL(req.url);

    if (M === "GET" && seg[0] === "terms") { const t = await getTerms(store); return json({ version: t.version, terms: t.terms, privacy: t.privacy }); }

    if (M === "POST" && seg[0] === "me" && seg[1] === "terms") {
      const u = await requireUser(req, store);
      const t = await getTerms(store); const b = await body(req);
      if (Number(b.version) !== t.version) throw bad("Os termos mudaram. Abra de novo para ler a versão nova.", 409);
      u.termsVersion = t.version; u.termsAcceptedAt = new Date().toISOString(); await saveUser(store, u);
      return json({ ok: true });
    }

    // ---------- link de indicação (público): amigo pede para assinar, vira pedido para o dono ----------
    if (seg[0] === "indicacao") {
      const refOf = async (code) => { const c = String(code || "").trim().toUpperCase().slice(0, 30); const r = c ? await store.get(`refcode/${c}`) : null; const u = r ? await getUser(store, r.uid) : null; return u && u.active !== false ? { code: c, u } : null; };
      if (M === "GET" && seg[1]) { const r = await refOf(decodeURIComponent(seg[1])); const fc = await firstCutInfo(store); return json(r ? { ok: true, name: firstName(r.u.name), firstCutPrice: fc ? fc.price : null, firstCutFull: fc ? fc.full : null } : { ok: false }); }
      if (M === "POST" && !seg[1]) {
        const b = await body(req); const r = await refOf(b.code);
        if (!r) throw bad("Link de indicação inválido. Peça um novo para quem te indicou.", 404);
        const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
        if (name.split(" ").length < 2) throw bad("Coloque nome e sobrenome.");
        const phone = normalizePhone(b.phone || ""); if (!phone) throw bad("Celular inválido. Coloque com DDD.");
        if (phone === r.u.phone) throw bad("Você não pode indicar a si mesmo.");
        const prev = await store.get(`leads/${phone}`);
        if (prev && prev.status === "pendente") return json({ ok: true, again: true });
        const kind = b.kind === "corte" ? "corte" : "plano";
        if ((await store.list("leads/")).length > 500) throw bad("Muitos pedidos agora. Chame a barbearia no WhatsApp.", 429);
        await store.set(`leads/${phone}`, { phone, name, code: r.code, referrer: r.u.id, referrerName: r.u.name, kind, at: new Date().toISOString(), status: "pendente" });
        return json({ ok: true });
      }
    }

    // ---------- cliente ----------
    if (seg[0] === "extras") {
      const me = await requireUser(req, store, "cliente");
      const date = nowDate(req);

      if (M === "GET" && seg[1] === "home") {
        // último atendimento sem avaliação (até 7 dias)
        const keys = (await store.list(`client-appts/${me.id}/`)).slice(-6).reverse();
        let pending = null;
        for (const k of keys) {
          const [, , d, id] = k.split("/");
          if (d < addDaysStr(date, -7) || d > date) continue;
          const a = (await store.get(`days/${d}`))?.appts?.[id];
          if (a && a.status === "atendido" && !a.rated && !a.rateSkipped) { pending = { date: a.date, id: a.id, start: a.start, serviceNames: a.serviceNames, barberName: a.barberName, clientName: a.clientName }; break; }
        }
        const ps = await getPS(store);
        const bal = balance(await store.get(`pts/${me.id}`), date);
        const ch = await getCH(store);
        let challenge = null;
        if (ch.enabled) {
          const { list } = await ranking(store, monthOf(date));
          const pos = list.findIndex((r) => r.uid === me.id);
          challenge = { title: ch.title, top: list.slice(0, 3).map((r) => ({ name: r.name, n: r.n })), myPos: pos >= 0 ? pos + 1 : null, myCount: pos >= 0 ? list[pos].n : 0 };
        }
        return json({ pendingRating: pending, rateTags: RATE_TAGS, points: ps.enabled ? bal : null, challenge });
      }

      if (M === "POST" && seg[1] === "rate") {
        const b = await body(req);
        const stars = Math.round(Number(b.stars));
        if (b.skip) {
          await mutate(store, `days/${b.date}`, (day) => { const a = day.appts?.[b.id]; if (a && a.clientId === me.id) a.rateSkipped = true; }, () => ({ appts: {}, blocks: {} }));
          return json({ ok: true });
        }
        if (!(stars >= 1 && stars <= 5)) throw bad("Escolha de 1 a 5 estrelas.");
        const photos = Array.isArray(b.photos) ? b.photos.slice(0, 3) : [];
        for (const p of photos) if (typeof p !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(p) || p.length > 400000) throw bad("Foto inválida ou muito grande.");
        let appt = null;
        await mutate(store, `days/${b.date}`, (day) => {
          const a = day.appts?.[b.id];
          if (!a || a.clientId !== me.id) throw bad("Atendimento não encontrado.", 404);
          if (a.status !== "atendido") throw bad("Só dá para avaliar depois do atendimento.");
          if (a.rated) throw bad("Você já avaliou este atendimento.");
          a.rated = true; appt = a;
        }, () => ({ appts: {}, blocks: {} }));
        const photoIds = [];
        for (const p of photos) { const id = newId(); await store.set(`photos/${id}`, { data: p, uid: me.id, at: new Date().toISOString() }); photoIds.push(id); }
        const r = { key: `${appt.date}-${appt.id}`, date: appt.date, apptId: appt.id, barberId: appt.barberId, barberName: appt.barberName, clientId: me.id, clientName: appt.clientName,
          serviceNames: appt.serviceNames, stars, tags: (b.tags || []).filter((t) => RATE_TAGS.includes(t)), text: String(b.text || "").slice(0, 500), photos: photoIds, at: new Date().toISOString(), seen: false };
        await store.set(`ratings/${r.key}`, r);
        const ps = await getPS(store);
        if (ps.rate) await addPoints(store, me.id, ps.rate, "Avaliou o atendimento", date);
        return json({ ok: true, points: ps.enabled ? ps.rate : 0 });
      }

      if (M === "GET" && seg[1] === "points") {
        const ps = await getPS(store);
        const doc = await store.get(`pts/${me.id}`);
        const bal = balance(doc, date);
        const reds = (await Promise.all((await store.list(`redeem/`)).map((k) => store.get(k)))).filter((r) => r && r.uid === me.id && r.status === "pendente");
        return json({ enabled: ps.enabled, balance: bal.total, soon: bal.soon, validityMonths: ps.validityMonths,
          rules: { perReal: ps.perReal, plan: ps.plan, pixOnTime: ps.pixOnTime, rate: ps.rate, referral: ps.referral, referralAvulso: ps.referralAvulso ?? 50, birthday: ps.birthday, pushOn: ps.pushOn },
          rewards: ps.rewards.filter((r) => r.active !== false), entries: (doc?.entries || []).slice(-40).reverse(), pending: reds });
      }

      if (M === "POST" && seg[1] === "redeem") {
        const ps = await getPS(store); const b = await body(req);
        const rw = ps.rewards.find((r) => r.id === b.rewardId && r.active !== false);
        if (!rw) throw bad("Recompensa não encontrada.", 404);
        const code = String(Math.floor(1000 + Math.random() * 9000));
        await mutate(store, `pts/${me.id}`, (doc) => {
          doc.entries ||= [];
          if (balance(doc, date).total < rw.pts) throw bad("Pontos insuficientes.");
          doc.entries.push({ id: newId(), pts: -rw.pts, what: `Resgate: ${rw.name} (código ${code})`, date, exp: null });
        }, () => ({ entries: [] }));
        const red = { key: `${date}-${randomToken(4)}`, uid: me.id, name: me.name, reward: rw.name, pts: rw.pts, code, at: new Date().toISOString(), status: "pendente" };
        await store.set(`redeem/${red.key}`, red);
        return json({ ok: true, code, reward: rw.name });
      }

      if (M === "GET" && seg[1] === "challenge") {
        const ch = await getCH(store);
        const { list, rows } = await ranking(store, monthOf(date));
        const pos = list.findIndex((r) => r.uid === me.id);
        const [y, m] = date.split("-").map(Number);
        const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
        const rd = ch.refDiscount || {};
        const refDisc = rd.on && rd.value > 0 ? { type: rd.type, value: rd.value, amount: rd.type === "pct" && PLANS[me.plan] ? Math.round((priceFor(me) * rd.value) / 100) : rd.type === "pct" ? null : rd.value } : null;
        const fc = await firstCutInfo(store);
        return json({ ...ch, firstCut: fc, firstCutPrice: fc ? fc.price : null, refDiscount: refDisc, isPlan: !!PLANS[me.plan], isCard: me.method === "cartao", planCredit: me.planCredit || 0,
          creditItems: (me.planCreditItems || []).filter((x) => !x.removed).slice(-10).reverse(), code: await refCode(store, me), anon: !!me.challengeAnon, ranking: list.slice(0, 10).map((r, i) => ({ pos: i + 1, name: r.name, n: r.n, me: r.uid === me.id })),
          myPos: pos >= 0 ? pos + 1 : null, myCount: pos >= 0 ? list[pos].n : 0, endsAt: end, daysLeft: Math.round((Date.parse(end) - Date.parse(date)) / 864e5),
          myReferrals: rows.filter((r) => r.referrer === me.id).map((r) => ({ name: firstName(r.name), date: r.date })) });
      }

      if (M === "POST" && seg[1] === "challenge-anon") {
        const b = await body(req); me.challengeAnon = !!b.anon; await saveUser(store, me); return json({ ok: true });
      }

      if (M === "POST" && seg[1] === "dependents") {
        const b = await body(req);
        const dep = cleanDependent(b, ctx);
        me.dependents ||= [];
        if (me.dependents.filter((d) => d.active !== false).length >= 8) throw bad("Limite de dependentes.");
        me.dependents.push({ id: newId(), ...dep, plan: "nenhum", active: true, createdAt: new Date().toISOString() });
        await saveUser(store, me);
        return json({ dependents: me.dependents.filter((d) => d.active !== false).map((d) => ({ id: d.id, name: d.name, plan: d.plan })) }, 201);
      }
    }

    // ---------- dono ----------
    if (seg[0] === "admin" && seg[1] === "leads") {
      await requireUser(req, store, "dono"); const date = nowDate(req);
      if (M === "GET") {
        const all = (await Promise.all((await store.list("leads/")).map((k) => store.get(k)))).filter((l) => l && l.status === "pendente").sort((a, b) => b.at.localeCompare(a.at));
        return json({ leads: all.map((l) => ({ ...l, phoneLabel: formatPhone(l.phone) })) });
      }
      if (M === "POST" && seg[2] && (seg[3] === "ok" || seg[3] === "no")) {
        const l = await store.get(`leads/${seg[2]}`); if (!l || l.status !== "pendente") throw bad("Pedido não encontrado.", 404);
        if (seg[3] === "no") { await store.del(`leads/${seg[2]}`); return json({ ok: true }); }
        let u; let note = "";
        const ex = await store.get(`phones/${l.phone}`);
        if (ex) {
          u = await getUser(store, ex.id);
          if (u.firstPaidAt || u.referralCounted) note = "Esse celular já era assinante: a indicação não foi ligada.";
          else if (u.id !== l.referrer) { u.referredBy = l.referrer; delete u.closedBy; await saveUser(store, u); note = "Esse celular já tinha cadastro: liguei a indicação nele."; }
        } else {
          u = await createClient(store, { name: l.name, phone: l.phone }, today(req));
          u.referredBy = l.referrer; await saveUser(store, u);
        }
        await store.set(`leads/${seg[2]}`, { ...l, status: "feito", doneAt: date, clientId: u.id });
        return json({ ok: true, clientId: u.id, note });
      }
    }
    if (seg[0] === "admin" && ["terms", "ratings", "photos", "points-settings", "redeem", "challenge", "dependents", "points"].includes(seg[1])) {
      await requireUser(req, store, "dono");
      const date = nowDate(req);
      if (seg[1] === "terms") {
        if (M === "GET") return json(await getTerms(store));
        if (M === "PUT") {
          const b = await body(req); const cur = await getTerms(store);
          const next = { ...cur, terms: String(b.terms ?? cur.terms).slice(0, 30000), privacy: String(b.privacy ?? cur.privacy).slice(0, 30000), updatedAt: new Date().toISOString() };
          if (b.publish) next.version = (cur.version || 0) + 1;
          await store.set("settings/terms", next);
          return json(next);
        }
      }
      if (seg[1] === "ratings" && M === "GET") {
        const keys = (await store.list("ratings/")).slice(-200);
        const list = (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean).reverse();
        const by = {};
        for (const r of list) { by[r.barberId] ||= { name: r.barberName, n: 0, sum: 0 }; by[r.barberId].n++; by[r.barberId].sum += r.stars; }
        return json({ ratings: list, barbers: Object.entries(by).map(([id, v]) => ({ id, name: v.name, n: v.n, avg: Math.round((v.sum / v.n) * 10) / 10 })), unseenLow: list.filter((r) => r.stars <= 2 && !r.seen).length });
      }
      if (seg[1] === "ratings" && M === "POST" && seg[2] && seg[3] === "seen") {
        const r = await store.get(`ratings/${seg[2]}`); if (r) { r.seen = true; await store.set(`ratings/${seg[2]}`, r); } return json({ ok: true });
      }
      if (seg[1] === "photos" && M === "GET" && seg[2]) {
        const p = await store.get(`photos/${seg[2]}`);
        if (!p) throw bad("Foto não encontrada.", 404);
        const [, mime, b64] = /^data:([^;]+);base64,(.*)$/.exec(p.data);
        return new Response(Buffer.from(b64, "base64"), { headers: { "content-type": mime, "cache-control": "private, max-age=86400" } });
      }
      if (seg[1] === "points-settings") {
        if (M === "GET") return json(await getPS(store));
        if (M === "PUT") {
          const b = await body(req); const cur = await getPS(store);
          const n = (v, min, max, name) => { const x = Math.round(Number(v)); if (!(x >= min && x <= max)) throw bad(`Valor inválido em ${name}.`); return x; };
          const next = { ...cur };
          if (b.enabled !== undefined) next.enabled = !!b.enabled;
          for (const [k, max] of [["perReal", 20], ["pixOnTime", 1000], ["rate", 1000], ["referral", 5000], ["referralAvulso", 5000], ["birthday", 5000], ["pushOn", 1000]]) if (b[k] !== undefined) next[k] = n(b[k], 0, max, k);
          if (b.plan) next.plan = { corte: n(b.plan.corte ?? cur.plan.corte, 0, 5000, "plano corte"), completo: n(b.plan.completo ?? cur.plan.completo, 0, 5000, "plano completo") };
          if (b.validityMonths !== undefined) { const v = n(b.validityMonths, 1, 36, "validade"); next.validityMonths = v; }
          if (b.rewards) next.rewards = b.rewards.map((r, i) => {
            const name = String(r.name || "").trim().slice(0, 60); if (name.length < 2) throw bad("Toda recompensa precisa de nome.");
            return { id: r.id && /^[\w-]{1,30}$/.test(r.id) ? r.id : `r${Date.now().toString(36)}${i}`, name, pts: n(r.pts, 1, 100000, name), active: r.active !== false };
          });
          await store.set("settings/points", next);
          return json(next);
        }
      }
      if (seg[1] === "points" && M === "POST" && seg[2]) {
        const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
        const b = await body(req); const pts = Math.round(Number(b.pts));
        if (!pts || Math.abs(pts) > 100000) throw bad("Quantidade inválida.");
        await addPoints(store, u.id, pts, String(b.what || (pts > 0 ? "Presente da barbearia" : "Ajuste")).slice(0, 80), date);
        return json({ ok: true, balance: balance(await store.get(`pts/${u.id}`), date).total });
      }
      if (seg[1] === "points" && M === "GET" && seg[2]) {
        const doc = await store.get(`pts/${seg[2]}`);
        return json({ balance: balance(doc, date).total, entries: (doc?.entries || []).slice(-30).reverse() });
      }
      if (seg[1] === "redeem") {
        if (M === "GET") return json({ redeem: (await Promise.all((await store.list("redeem/")).map((k) => store.get(k)))).filter((r) => r && r.status === "pendente") });
        if (M === "POST" && seg[2] && ["done", "reject"].includes(seg[3])) {
          const r = await store.get(`redeem/${seg[2]}`); if (!r || r.status !== "pendente") throw bad("Resgate não encontrado.", 404);
          r.status = seg[3] === "done" ? "entregue" : "recusado"; r.doneAt = new Date().toISOString();
          await store.set(`redeem/${seg[2]}`, r);
          if (seg[3] === "reject") await addPoints(store, r.uid, r.pts, `Resgate devolvido: ${r.reward}`, date);
          return json({ ok: true });
        }
      }
      if (seg[1] === "challenge") {
        if (M === "GET") {
          const ch = await getCH(store); const month = url.searchParams.get("month") || monthOf(date);
          const { list, rows } = await ranking(store, month);
          const credits = (await Promise.all((await store.list("plancredit/")).map((k) => store.get(k)))).filter((c) => c && c.amount > 0).sort((a, b) => b.amount - a.amount);
          return json({ settings: ch, month, credits, ranking: list.map((r, i) => ({ pos: i + 1, uid: r.uid, name: r.name, n: r.n })), referrals: rows });
        }
        if (M === "PUT") {
          const b = await body(req); const cur = await getCH(store);
          const next = { ...cur, enabled: b.enabled !== undefined ? !!b.enabled : cur.enabled, title: String(b.title ?? cur.title).slice(0, 80), rules: String(b.rules ?? cur.rules).slice(0, 600), prizes: String(b.prizes ?? cur.prizes).slice(0, 600), shareText: String(b.shareText ?? cur.shareText).slice(0, 400), giftText: String(b.giftText ?? cur.giftText).slice(0, 400) };
          if (b.refDiscount) {
            const t = b.refDiscount.type === "pct" ? "pct" : "fixo"; const v = Math.max(0, Math.round(Number(b.refDiscount.value) || 0));
            next.refDiscount = { on: !!b.refDiscount.on, type: t, value: t === "pct" ? Math.min(100, v) : Math.min(100000, v) };
          }
          await store.set("settings/challenge", next); return json(next);
        }
        if (M === "POST" && seg[2] === "credit" && seg[3]) {
          // "Já dei": dono abateu o desconto à mão (cliente de cartão ou pagamento registrado pelo dono)
          const u = await getUser(store, seg[3]); if (!u) throw bad("Cliente não encontrado.", 404);
          const b = await body(req); const amt = Math.max(0, Math.min(u.planCredit || 0, Math.round(Number(b.amount) || u.planCredit || 0)));
          u.planCredit = (u.planCredit || 0) - amt;
          u.planCreditUsed = [...(u.planCreditUsed || []), { amount: amt, date, manual: true }].slice(-20);
          await saveUser(store, u); await syncPlanCredit(store, u);
          return json({ ok: true, planCredit: u.planCredit });
        }
        if (M === "POST" && seg[2] === "referral" && seg[3] && seg[4]) {
          // aprovar ou recusar uma indicação suspeita
          const k = `referrals/${seg[3]}/${seg[4]}`; const r = await store.get(k); if (!r) throw bad("Indicação não encontrada.", 404);
          const b = await body(req); const prev = r.status; r.status = b.ok ? "ok" : "recusada"; await store.set(k, r);
          if (prev === "ok" && !b.ok) { await addPoints(store, r.referrer, -(await getPS(store)).referral, `Indicação recusada: ${firstName(r.name)}`, date); await takeRefDiscount(store, r.referrer, r.referred); }
          if (prev !== "ok" && b.ok) { await addPoints(store, r.referrer, (await getPS(store)).referral, `Indicação: ${firstName(r.name)} assinou`, date); await giveRefDiscount(store, r.referrer, { id: r.referred, name: r.name }, date); }
          return json({ ok: true });
        }
      }
      if (seg[1] === "dependents" && seg[2]) {
        const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
        u.dependents ||= [];
        const b = await body(req);
        if (M === "POST" && !seg[3]) {
          const dep = cleanDependent(b, ctx);
          u.dependents.push({ id: newId(), ...dep, ...planFields(b, u), active: true, createdAt: new Date().toISOString() });
          await saveUser(store, u); return json({ dependents: u.dependents }, 201);
        }
        if (M === "PUT" && seg[3]) {
          const d = u.dependents.find((x) => x.id === seg[3]); if (!d) throw bad("Dependente não encontrado.", 404);
          if (b.name !== undefined || b.birthDate !== undefined) Object.assign(d, cleanDependent({ name: b.name ?? d.name, birthDate: b.birthDate ?? d.birthDate }, ctx));
          Object.assign(d, planFields(b, u, d));
          if (b.active !== undefined) d.active = !!b.active;
          await saveUser(store, u); return json({ dependents: u.dependents });
        }
      }
    }

    // indicado por (no cadastro do cliente pelo dono)
    if (seg[0] === "admin" && seg[1] === "referred-by" && seg[2] && M === "POST") {
      await requireUser(req, store, "dono");
      const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
      const b = await body(req); const code = String(b.code || "").trim().toUpperCase();
      if (!code) { delete u.referredBy; await saveUser(store, u); return json({ ok: true }); }
      const ref = await store.get(`refcode/${code}`);
      if (!ref) throw bad("Código de indicação não encontrado.", 404);
      if (ref.uid === u.id) throw bad("A pessoa não pode indicar a si mesma.");
      if (u.referralCounted) throw bad("Essa indicação já foi contada.");
      u.referredBy = ref.uid; await saveUser(store, u);
      const r = await getUser(store, ref.uid);
      return json({ ok: true, referrerName: r?.name || "" });
    }
    return null;
  };

  function planFields(b, u, cur = {}) {
    const out = {};
    if (b.plan !== undefined) { if (!PLANS[b.plan] && b.plan !== "nenhum") throw bad("Plano inválido."); out.plan = b.plan; }
    if (b.method !== undefined) out.method = b.method === "cartao" ? "cartao" : "pix";
    if (b.startCycle !== undefined && b.startCycle !== "") { if (!isCycle(b.startCycle)) throw bad("Mês de início inválido."); out.startCycle = b.startCycle; }
    if (b.price !== undefined) { if (b.price === null || b.price === "") out.price = undefined; else { const p = Math.round(Number(String(b.price).replace(",", ".")) * 100); if (!(p >= 100)) throw bad("Valor inválido."); out.price = p; } }
    if (!cur.plan && out.plan === undefined) out.plan = "nenhum";
    void u; return out;
  }

  route.onPlanPaid = onPlanPaid;
  route.addPoints = addPoints;
  route.onApptFinished = onApptFinished;
  route.getTerms = getTerms;
  route.pointsSettings = getPS;
  route.pointsBalance = async (store, uid, date) => balance(await store.get(`pts/${uid}`), date).total;
  return route;
}

function cleanDependent(b, ctx) {
  const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (name.length < 2) throw new ctx.HttpError(400, "Informe o nome do dependente.");
  return { name, birthDate: ctx.parseBirthDate(b.birthDate, 0) };
}
void formatPhone;
