// Barbeiro e dinheiro da equipe: comissão, produtos e vendas (com fiado), transferência entre barbeiros,
// trocar serviço no atendimento, metas, vales e acertos (pagamentos aos barbeiros).
import { mutate } from "./store.mjs";
import { getCats, catOf } from "./categorias.mjs";
import { mediaIndex } from "./media.mjs";
import { notifyBarber, notifyGoal, dm, brl as brlN } from "./equipe-avisos.mjs";
import { newId, formatPhone } from "./auth.mjs";
import { PLANS, priceFor, commissionPriceFor } from "./billing.mjs";
import { toMin, toHHMM, isDate, addDays, conflictFor, sumServices, quote, planPeriod, weekStart, nowMinutesSP, permsOf } from "./agenda.mjs";

const firstName = (n) => String(n || "").split(" ")[0];
const emptyDay = () => ({ appts: {}, blocks: {} });

export function defaultMoneySettings() {
  return {
    rate: 50,            // % do barbeiro no avulso e no valor do corte do plano
    planDivisor: 4,      // corte do plano vale plano ÷ 4 ...
    fifthDivides: true,  // ... e ÷ 5 quando o cliente veio 5 vezes no mês do plano
    goals: { tiers: [{ n: 80, bonus: 10000 }, { n: 100, bonus: 20000 }], minRating: 4.5, newSubBonus: 0, subGoal: { n: 10, bonus: 10000 }, revenueTarget: 1000000, revenueSteps: [{ v: 1000000, label: "Recepção + dono meio período" }, { v: 1300000, label: "Dono sai da cadeira" }, { v: 1600000, label: "Gestor com salário mínimo" }, { v: 1900000, label: "Ideal, depois de quitar as dívidas" }], enabled: true },
    fiadoDefaultLimit: 3000,
  };
}

/**
 * % do barbeiro num dia. A comissão muda só daqui para frente: cada mudança vira uma linha
 * em rateHistory ({ from, rate, barberRates }). Dias antes da mudança continuam com a % antiga.
 */
export function rateFor(ms, barberId, date) {
  const h = (ms.rateHistory || []).filter((e) => e.from <= date).sort((a, b) => a.from.localeCompare(b.from));
  const e = h.length ? h[h.length - 1] : (ms.rateHistory || []).length ? [...ms.rateHistory].sort((a, b) => a.from.localeCompare(b.from))[0] : { rate: ms.rate, barberRates: ms.barberRates || {} };
  const own = e.barberRates?.[barberId];
  return Number.isFinite(own) ? own : e.rate;
}

/** Mês do plano (dia 8 a dia 7) que contém a data. */
export const cycleOfDate = (date) => { const [y, m, d] = date.split("-").map(Number); return d >= 8 ? `${y}-${String(m).padStart(2, "0")}` : (m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`); };
const cycleStart = (c) => `${c}-08`;
const cycleEnd = (c) => { const [y, m] = c.split("-").map(Number); return new Date(Date.UTC(y, m, 7)).toISOString().slice(0, 10); };
const datesBetween = (a, b) => { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; };

const isPlanCut = (a) => a.status === "atendido" && (a.usesPlan || a.payment === "plano");

export function barberRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser, today, planState } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  const nowDate = (req) => { const t = today(req); return `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`; };
  const getMS = async (store) => { const s = await store.get("settings/money"); const d = defaultMoneySettings(); return s ? { ...d, ...s, goals: { ...d.goals, ...(s.goals || {}) } } : d; };
  const getProducts = async (store) => [...((await store.get("settings/products"))?.list || [])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));

  async function loadDays(store, from, to) {
    const ds = datesBetween(from, to);
    const docs = await Promise.all(ds.map((d) => store.get(`days/${d}`)));
    return ds.map((d, i) => ({ date: d, day: docs[i] || emptyDay() }));
  }

  /**
   * Comissão de um barbeiro num período.
   * Avulso: % do que foi cobrado. Plano: % de (plano ÷ 4), ou ÷ 5 se o cliente veio 5 vezes no mês do plano.
   * Produtos: comissão de cada produto vendido (fixa por unidade ou %).
   */
  async function commission(store, barberId, from, to) {
    const ms = await getMS(store);
    const cFrom = cycleStart(cycleOfDate(from)), cTo = cycleEnd(cycleOfDate(to));
    const days = await loadDays(store, cFrom < from ? cFrom : from, cTo > to ? cTo : to);
    // vindas pelo plano por pessoa (titular/dependente) e mês do plano, de todos os barbeiros
    const visits = new Map();
    for (const { day } of days) for (const a of Object.values(day.appts || {})) if (isPlanCut(a) && a.clientId) {
      const k = `${a.clientId}~${a.dependentId || ""}~${cycleOfDate(a.date)}`; visits.set(k, (visits.get(k) || 0) + 1);
    }
    const users = new Map();
    const lines = [];
    for (const { date, day } of days) {
      if (date < from || date > to) continue;
      const rate = rateFor(ms, barberId, date);
      for (const a of Object.values(day.appts || {})) {
        if (a.barberId !== barberId || a.status !== "atendido") continue;
        if (isPlanCut(a) && a.clientId) {
          if (!users.has(a.clientId)) users.set(a.clientId, await getUser(store, a.clientId));
          const u = users.get(a.clientId);
          const dep = a.dependentId ? (u?.dependents || []).find((d) => d.id === a.dependentId) : null;
          const planPrice = u ? (dep ? priceFor({ ...u, plan: dep.plan, price: dep.price }) : commissionPriceFor(u)) : 0;
          const n = visits.get(`${a.clientId}~${a.dependentId || ""}~${cycleOfDate(a.date)}`) || 1;
          const pc = !dep && u?.planCuts ? u.planCuts : null;
          const div = pc ? (pc.per === "mes" ? pc.n : Math.max(ms.planDivisor * pc.n, ms.fifthDivides ? n : 0)) : ms.fifthDivides && n >= 5 ? n : ms.planDivisor;
          const value = Math.round(planPrice / div);
          lines.push({ kind: "plano", date, start: a.start, client: a.clientName, what: `${a.serviceNames} (plano ÷${div})`, base: value, amount: Math.round((value * rate) / 100), apptId: a.id, ...(!dep && u?.courtesy ? { courtesy: true } : {}) });
          if (a.price > 0) lines.push({ kind: "avulso", date, start: a.start, client: a.clientName, what: "Extras pagos à parte", base: a.price, amount: Math.round((a.price * rate) / 100), apptId: a.id });
        } else if (a.price > 0) {
          lines.push({ kind: "avulso", date, start: a.start, client: a.clientName, what: a.serviceNames, base: a.price, amount: Math.round((a.price * rate) / 100), apptId: a.id });
        }
      }
    }
    // vendas de produtos/bebidas
    const products = await getProducts(store);
    for (const d of datesBetween(from, to)) {
      const keys = await store.list(`sales/${d}/`);
      if (!keys.length) continue;
      for (const s of await Promise.all(keys.map((k) => store.get(k)))) {
        if (!s || s.barberId !== barberId || s.canceled) continue;
        for (const it of s.items) {
          const p = products.find((x) => x.id === it.id);
          const c = it.commission ?? p?.commission ?? { type: "fixo", value: 0 };
          const amount = c.type === "pct" ? Math.round((it.price * it.qty * c.value) / 100) : Math.round(c.value * it.qty);
          if (amount) lines.push({ kind: "produto", date: d, start: s.time, client: s.buyerName, what: `${it.qty}× ${it.name}`, base: it.price * it.qty, amount, saleId: s.id, itemId: it.id });
        }
      }
    }
    lines.sort((x, y) => (x.date + (x.start || "")).localeCompare(y.date + (y.start || "")));
    const sum = (k) => lines.filter((l) => !k || l.kind === k).reduce((a, l) => a + l.amount, 0);
    return { from, to, lines, totals: { avulso: sum("avulso"), plano: sum("plano"), produto: sum("produto"), total: sum() }, rate: rateFor(ms, barberId, to) };
  }

  /** Chave de cada linha de comissão, para não pagar duas vezes o mesmo atendimento/venda. */
  const lineKey = (l) => l.kind === "produto" ? `produto:${l.date}:${l.start || ""}:${l.client || ""}:${l.what}` : `${l.kind}:${l.apptId}`;
  async function payoutsOf(store, bid) {
    return (await Promise.all((await store.list(`payouts/${bid}/`)).map(async (k) => { const p = await store.get(k); return p ? { ...p, key: k } : null; }))).filter(Boolean);
  }
  /** Linhas ainda não pagas (atendimento novo num dia já pago continua em aberto). */
  async function openLines(store, bid, lines) {
    const paid = new Set();
    for (const p of await payoutsOf(store, bid)) if (!p.canceled) for (const l of p.lines || []) paid.add(lineKey(l));
    const open = [], done = [];
    for (const l of lines) (paid.has(lineKey(l)) ? done : open).push(l);
    return { open, done };
  }

  /** Progresso da meta no mês do plano (o barbeiro vê só "faltam X" e se a qualidade está dentro do mínimo). */
  async function goalProgress(store, barberId, date) {
    const ms = await getMS(store); const g = ms.goals;
    const c = cycleOfDate(date);
    const days = await loadDays(store, cycleStart(c), cycleEnd(c) < date ? cycleEnd(c) : date);
    let n = 0;
    for (const { day } of days) for (const a of Object.values(day.appts || {})) if (a.barberId === barberId && a.status === "atendido") n++;
    const tiers = [...g.tiers].sort((a, b) => a.n - b.n);
    const reached = tiers.filter((t) => n >= t.n).pop() || null;
    const next = tiers.find((t) => n < t.n) || null;
    const rk = (await store.list("ratings/")).slice(-300);
    const rs = (await Promise.all(rk.map((k) => store.get(k)))).filter((r) => r && r.barberId === barberId && r.date >= cycleStart(c) && r.date <= cycleEnd(c));
    const avg = rs.length ? rs.reduce((a, r) => a + r.stars, 0) / rs.length : null;
    const qualityOk = avg === null || avg >= g.minRating;
    const newSubs = (await newSubsByBarber(store, c))[barberId] || 0;
    const sg = g.subGoal || { n: 10, bonus: 10000 };
    const subGoal = { n: sg.n, bonus: sg.bonus, done: newSubs, reached: newSubs >= sg.n };
    return { enabled: g.enabled, cycle: c, ends: cycleEnd(c), done: n, reached, next, missing: next ? next.n - n : 0, qualityOk, avg, newSubs, newSubBonus: g.newSubBonus || 0, subGoal,
      bonus: (reached && qualityOk ? reached.bonus : 0) + (subGoal.reached ? sg.bonus : 0), tiers };
  }
  /** Clientes novos no plano por barbeiro no mês do plano: conta quando o cliente paga o 1º mês. Quem fechou = o que o dono marcou na ficha, senão quem cadastrou. */
  // ---------- material (CMV) ----------
  const DEFAULT_MAT = { planCMV: 300, marginMin: 40, list: [
    { id: "cafe", name: "Café (cápsula)", packPrice: 1690, packQty: 10, perClient: 0.5, unit: "cápsula" },
    { id: "pacoca", name: "Paçoca", packPrice: 2500, packQty: 100, perClient: 1, unit: "unidade" },
    { id: "lamina", name: "Lâmina", packPrice: 3800, packQty: 100, perClient: 1, unit: "lâmina" },
    { id: "copo", name: "Copo + papel", packPrice: 2500, packQty: 100, perClient: 1, unit: "jogo" },
    { id: "creme", name: "Creme (5 L)", packPrice: 2000, packQty: 285, perClient: 1, unit: "uso" },
    { id: "gola", name: "Gola (5 rolos de 100)", packPrice: 2500, packQty: 500, perClient: 1.1, unit: "gola" },
  ] };
  const getMat = async (store) => (await store.get("settings/materials")) || JSON.parse(JSON.stringify(DEFAULT_MAT));
  const unitCost = (x) => (x.packQty ? x.packPrice / x.packQty : 0); // centavos por unidade
  const matView = (mt) => { const list = mt.list.map((x) => ({ ...x, perUse: unitCost(x), perClientCost: unitCost(x) * (x.perClient ?? 1) })); return { list, cmv: Math.round(list.reduce((a, x) => a + x.perClientCost, 0)), planCMV: mt.planCMV, marginMin: mt.marginMin }; };
  /** Margem do mês do plano: atendimentos (avulso pago + planos ativos) − comissão dos serviços − material (CMV × clientes atendidos). */
  async function marginOf(store, c, mt, today) {
    const from = cycleStart(c), to = cycleEnd(c) < today ? cycleEnd(c) : today;
    const cache = await store.get("settings/margin-cache");
    if (cache && cache.c === c && cache.to === to && Date.now() - cache.at < 3600e3) return cache.m;
    const days = await loadDays(store, from, to);
    let clients = 0, avulso = 0; const barbers = new Set();
    for (const { day } of days) for (const a of Object.values(day.appts || {})) { if (a.status !== "atendido") continue; clients++; barbers.add(a.barberId); if (a.payment !== "plano") avulso += a.price || 0; }
    let planos = 0;
    for (const k of await store.list("users/")) { const u = await store.get(k); if (!u || u.role !== "cliente" || u.active === false) continue; if (PLANS[u.plan] && !u.courtesy) planos += priceFor(u); for (const d of u.dependents || []) if (PLANS[d.plan] && d.active !== false) planos += d.price || PLANS[d.plan].price; }
    let comissao = 0; for (const bid of barbers) { const cm = await commission(store, bid, from, to); comissao += cm.totals.avulso + cm.totals.plano; }
    const full = datesBetween(from, cycleEnd(c)).length, done = datesBetween(from, to).length;
    const planosMes = planos; planos = Math.round((planos * done) / full); // planos proporcionais aos dias que já passaram
    const cmv = matView(mt).cmv; const material = Math.round(cmv * clients);
    const receita = avulso + planos; const sobra = receita - comissao - material;
    const m = { cycle: c, from, to, clients, avulso, planos, planosMes, done, full, receita, comissao, material, cmv, sobra, margem: receita ? Math.round((sobra / receita) * 1000) / 10 : null };
    await store.set("settings/margin-cache", { c, to, at: Date.now(), m });
    return m;
  }

  /** CMV real: gasto com compras de material no mês ÷ clientes atendidos no mês (últimos 4 meses). */
  async function realCmv(store, buys, today) {
    const cache = await store.get("settings/cmv-cache");
    if (cache && cache.today === today && Date.now() - cache.at < 3600e3 && cache.n === buys.length) return cache.h;
    const months = []; let [y, mo] = today.split("-").map(Number);
    for (let i = 0; i < 4; i++) { months.unshift(`${y}-${String(mo).padStart(2, "0")}`); mo--; if (!mo) { mo = 12; y--; } }
    const days = await loadDays(store, `${months[0]}-01`, today);
    const n = {}; for (const { date, day } of days) for (const a of Object.values(day.appts || {})) if (a.status === "atendido") n[date.slice(0, 7)] = (n[date.slice(0, 7)] || 0) + 1;
    const h = months.map((m) => { const spent = buys.filter((b) => b.spent && b.date.startsWith(m)).reduce((a, b) => a + b.spent, 0); const clients = n[m] || 0; return { month: m, spent, clients, perClient: clients ? Math.round(spent / clients) : null }; });
    const tot = h.reduce((a, x) => ({ spent: a.spent + x.spent, clients: a.clients + x.clients }), { spent: 0, clients: 0 });
    const out = { months: h, avg: tot.clients && tot.spent ? Math.round(tot.spent / tot.clients) : null };
    await store.set("settings/cmv-cache", { today, at: Date.now(), n: buys.length, h: out });
    return out;
  }

  async function newSubsByBarber(store, c) {
    const out = {};
    for (const u of await Promise.all((await store.list("users/")).map((k) => store.get(k)))) {
      if (!u || u.role !== "cliente" || !u.firstPaidAt || cycleOfDate(u.firstPaidAt.slice(0, 10)) !== c) continue;
      // um indicador só: se veio indicado por um cliente, não conta na meta de barbeiro nenhum
      if (u.referredBy || u.closedBy === "none") continue;
      const by = u.closedBy || u.createdBy; if (by) out[by] = (out[by] || 0) + 1;
    }
    return out;
  }

  async function addNotice(store, data) { await store.set(`notices/${new Date().toISOString()}-${newId().slice(0, 4)}`, { at: new Date().toISOString(), ...data }); }

  const route = async function (req, store, seg) {
    const M = req.method;
    const url = new URL(req.url);
    const q = (k) => url.searchParams.get(k);

    // ---------- dono: dinheiro da equipe, produtos, metas, vales e acertos ----------
    if (seg[0] === "admin" && ["money-settings", "products", "prodcats", "payouts", "vales", "fiado", "sales", "atendimentos", "metas-planos", "closedby", "custos", "faturamento", "resumo"].includes(seg[1])) {
      const owner = await requireUser(req, store, "dono");
      const date = nowDate(req);
      if (seg[1] === "money-settings") {
        if (M === "GET") return json(await getMS(store));
        if (M === "PUT") {
          const b = await body(req); const cur = await getMS(store); const next = { ...cur };
          const num = (v, min, max, n) => { const x = Number(v); if (!(x >= min && x <= max)) throw bad(`Valor inválido: ${n}.`); return x; };
          if (b.rate !== undefined || b.barberRates !== undefined) {
            const rate = b.rate !== undefined ? num(b.rate, 0, 100, "comissão") : cur.rate;
            const br = {};
            for (const [id, v] of Object.entries(b.barberRates ?? cur.barberRates ?? {})) {
              if (v === null || v === "" || v === undefined) continue;
              if (!/^[\w-]{1,40}$/.test(id)) continue;
              br[id] = num(v, 0, 100, "comissão do barbeiro");
            }
            const same = rate === cur.rate && JSON.stringify(br) === JSON.stringify(cur.barberRates || {});
            if (!same) {
              const from = b.rateFrom && /^\d{4}-\d{2}-\d{2}$/.test(b.rateFrom) ? b.rateFrom : date;
              let hist = [...(cur.rateHistory || [])];
              if (!hist.length) hist.push({ from: "2000-01-01", rate: cur.rate, barberRates: cur.barberRates || {} });
              hist = hist.filter((e) => e.from !== from);
              hist.push({ from, rate, barberRates: br, at: new Date().toISOString() });
              hist.sort((a, c) => a.from.localeCompare(c.from));
              next.rateHistory = hist;
              const now = hist.filter((e) => e.from <= date).pop() || hist[0];
              next.rate = now.rate; next.barberRates = now.barberRates;
            }
          }
          if (b.planDivisor !== undefined) next.planDivisor = Math.round(num(b.planDivisor, 1, 10, "divisor"));
          if (b.fifthDivides !== undefined) next.fifthDivides = !!b.fifthDivides;
          if (b.fiadoDefaultLimit !== undefined) next.fiadoDefaultLimit = Math.round(num(b.fiadoDefaultLimit, 0, 100000, "limite"));
          if (b.goals) next.goals = {
            enabled: b.goals.enabled !== false, minRating: num(b.goals.minRating ?? cur.goals.minRating, 1, 5, "nota mínima"),
            newSubBonus: Math.round(num(b.goals.newSubBonus ?? cur.goals.newSubBonus ?? 0, 0, 100000, "bônus cliente novo")),
            subGoal: { n: Math.round(num(b.goals.subGoal?.n ?? cur.goals.subGoal?.n ?? 10, 1, 500, "clientes no plano")), bonus: Math.round(num(b.goals.subGoal?.bonus ?? cur.goals.subGoal?.bonus ?? 10000, 0, 1000000, "bônus dos clientes no plano")) },
            revenueTarget: Math.round(num(b.goals.revenueTarget ?? cur.goals.revenueTarget ?? 1000000, 0, 100000000, "meta de planos")),
            revenueSteps: (b.goals.revenueSteps || cur.goals.revenueSteps || []).slice(0, 8).map((x) => ({ v: Math.round(num(x.v, 0, 100000000, "degrau da meta")), label: String(x.label || "").slice(0, 60) })).filter((x) => x.v > 0).sort((a, b) => a.v - b.v),
            tiers: (b.goals.tiers || cur.goals.tiers).map((t) => ({ n: Math.round(num(t.n, 1, 1000, "atendimentos")), bonus: Math.round(num(t.bonus, 0, 1000000, "bônus")) })),
          };
          await store.set("settings/money", next); return json(next);
        }
      }
      // Custos de material (CMV) por cliente e margem do mês do plano
      if (seg[1] === "custos") {
        if (M === "GET" && !seg[2]) {
          const mt = await getMat(store); const c = q("cycle") && /^\d{4}-\d{2}$/.test(q("cycle")) ? q("cycle") : cycleOfDate(nowDate(req));
          const all = []; for (const k of await store.list("matbuy/")) { const x = await store.get(k); if (x) all.push(x); }
          return json({ ...matView(mt), buys: all.slice(-60).reverse(), history: await realCmv(store, all, nowDate(req)), margin: await marginOf(store, c, mt, nowDate(req)) });
        }
        // comprei: preço pago e quantidade (vira o custo novo do item e entra no gasto real do mês)
        if (M === "POST" && seg[2] === "compra") {
          const b = await body(req); const mt = await getMat(store);
          const x = mt.list.find((y) => y.id === b.id); if (!x) throw bad("Item não encontrado.", 404);
          const packPrice = Math.round(Number(b.packPrice)), packQty = Number(b.packQty);
          if (!(packPrice > 0 && packPrice < 10000000) || !(packQty > 0 && packQty < 100000)) throw bad("Coloque o valor pago e a quantidade.");
          const before = unitCost(x); x.packPrice = packPrice; x.packQty = packQty;
          await store.set(`matbuy/${new Date().toISOString()}-${x.id}`, { at: new Date().toISOString(), date: nowDate(req), id: x.id, name: x.name, packPrice, packQty, before, after: unitCost(x), spent: packPrice });
          await store.set("settings/materials", mt); await store.del("settings/margin-cache"); await store.del("settings/cmv-cache");
          return json({ ok: true });
        }
        if (M === "PUT" && !seg[2]) {
          const b = await body(req);
          const num = (v, min, max, n) => { const x = Number(v); if (!(x >= min && x <= max)) throw bad(`Valor inválido: ${n}.`); return x; };
          const list = (b.list || []).slice(0, 40).map((x) => {
            const name = String(x.name || "").trim().slice(0, 40); if (name.length < 2) throw bad("Todo item precisa de nome.");
            const packPrice = Math.round(num(x.packPrice, 0, 10000000, `${name}: preço pago`)), packQty = num(x.packQty, 0.01, 100000, `${name}: quantidade`), perClient = num(x.perClient ?? 1, 0, 100, `${name}: uso por cliente`);
            return { id: x.id && /^[\w-]{1,30}$/.test(x.id) ? x.id : newId(), name, packPrice, packQty, perClient, unit: String(x.unit || "").slice(0, 20) };
          });
          const cur = await getMat(store);
          const next = { list, planCMV: Math.round(num(b.planCMV ?? cur.planCMV, 0, 100000, "CMV para planejar")), marginMin: num(b.marginMin ?? cur.marginMin, 0, 100, "margem mínima") };
          // registra como compra o item que mudou de preço ou de quantidade
          for (const x of list) { const o = cur.list.find((y) => y.id === x.id); if (o && (o.packPrice !== x.packPrice || o.packQty !== x.packQty)) await store.set(`matbuy/${new Date().toISOString()}-${x.id}`, { at: new Date().toISOString(), date: nowDate(req), id: x.id, name: x.name, packPrice: x.packPrice, packQty: x.packQty, before: unitCost(o), after: unitCost(x), adjust: true }); }
          await store.set("settings/materials", next); await store.del("settings/margin-cache");
          return json(matView(next));
        }
      }
      // Meta de planos: R$ X por mês em planos + clientes novos no plano por barbeiro (mês do plano)
      // Resumo do mês do plano (dia 8 a 7): planos (previsto, pagos, faltam), avulsos (feitos e marcados), produtos e meta
      if (seg[1] === "faturamento" && M === "GET") {
        const ms = await getMS(store); const c = cycleOfDate(date), from = cycleStart(c), to = cycleEnd(c), t = ctx.today(req);
        const users = (await Promise.all((await store.list("users/")).map((k) => store.get(k)))).filter(Boolean);
        const plano = { previsto: 0, subs: 0, pagos: 0, pagosV: 0, faltam: 0, faltamV: 0, pix: 0, cartao: 0, fora: 0, foraV: 0, foraDesde: null };
        for (const u of users) {
          if (u.role !== "cliente" || u.active === false) continue;
          const people = [];
          if (PLANS[u.plan] && !u.courtesy) people.push({ price: priceFor(u), method: u.method, dep: null, start: u.startCycle });
          for (const d of u.dependents || []) if (PLANS[d.plan] && d.active !== false) people.push({ price: d.price || PLANS[d.plan].price, method: d.method || u.method, dep: d.id, start: d.startCycle || u.startCycle });
          for (const p of people) {
            plano.subs++; plano.previsto += p.price; plano[p.method === "cartao" ? "cartao" : "pix"]++;
            // ainda paga fora do app neste mês (começa a ser cobrado pelo app num mês seguinte)
            if (p.start && p.start > c) { plano.fora++; plano.foraV += p.price; if (!plano.foraDesde || p.start < plano.foraDesde) plano.foraDesde = p.start; continue; }
            const st = await planState(store, u, t, p.dep);
            if (st.state === "em_dia") { plano.pagos++; plano.pagosV += p.price; } else { plano.faltam++; plano.faltamV += p.price; }
          }
        }
        const avulso = { feitosN: 0, feitosV: 0, marcadosN: 0, marcadosV: 0, planoN: 0, extrasV: 0 };
        for (const { day } of await loadDays(store, from, to)) for (const a of Object.values(day.appts || {})) {
          if (a.busy) continue;
          const isPlan = a.usesPlan || a.payment === "plano";
          if (a.status === "atendido") { if (isPlan) { avulso.planoN++; avulso.extrasV += a.price || 0; } else { avulso.feitosN++; avulso.feitosV += a.price || 0; } }
          else if (["marcado", "aguardando_pagamento"].includes(a.status) && !isPlan) { avulso.marcadosN++; avulso.marcadosV += a.price || 0; }
        }
        const prod = { n: 0, v: 0 };
        for (const d of datesBetween(from, to < date ? to : date)) for (const k of await store.list(`sales/${d}/`)) { const s = await store.get(k); if (s && !s.canceled) { prod.n++; prod.v += s.total || 0; } }
        const steps = ms.goals.revenueSteps?.length ? ms.goals.revenueSteps : [{ v: ms.goals.revenueTarget ?? 1000000, label: "" }];
        const step = steps.find((x) => plano.previsto < x.v) || steps[steps.length - 1];
        const realizado = plano.pagosV + plano.foraV + avulso.feitosV + avulso.extrasV + prod.v;
        const previsto = plano.previsto + avulso.feitosV + avulso.marcadosV + avulso.extrasV + prod.v;
        return json({ cycle: c, from, to, today: date, plano, avulso, produtos: prod, realizado, previsto,
          meta: { target: step.v, label: step.label, pct: step.v ? Math.round((plano.previsto / step.v) * 1000) / 10 : 0, falta: Math.max(0, step.v - plano.previsto), avgPlan: plano.subs ? Math.round(plano.previsto / plano.subs) : 11000 } });
      }
      if (seg[1] === "metas-planos" && M === "GET") {
        const ms = await getMS(store); const c = cycleOfDate(nowDate(req));
        const users = (await Promise.all((await store.list("users/")).map((k) => store.get(k)))).filter(Boolean);
        let revenue = 0, subs = 0;
        for (const u of users) {
          if (u.role !== "cliente" || u.active === false) continue;
          if (PLANS[u.plan] && !u.courtesy) { revenue += priceFor(u); subs++; }
          for (const d of u.dependents || []) if (PLANS[d.plan] && d.active !== false) { revenue += d.price || PLANS[d.plan].price; subs++; }
        }
        const by = await newSubsByBarber(store, c);
        const team = users.filter((u) => u.role === "barbeiro" || (u.role === "dono" && u.barber));
        const steps = ms.goals.revenueSteps?.length ? ms.goals.revenueSteps : [{ v: ms.goals.revenueTarget ?? 1000000, label: "" }];
        const step = steps.find((x) => revenue < x.v) || steps[steps.length - 1];
        const mt = await getMat(store); const mv = matView(mt); const mg = await marginOf(store, c, mt, nowDate(req)).catch(() => null);
        const alerts = [];
        if (mv.cmv > mt.planCMV) alerts.push(`Material por cliente está em ${brlN(mv.cmv)}, acima de ${brlN(mt.planCMV)}.`);
        if (mg && mg.margem !== null && mg.clients >= 10 && mg.margem < mt.marginMin) alerts.push(`Margem do mês em ${String(mg.margem).replace(".", ",")}%, abaixo de ${mt.marginMin}%.`);
        return json({ cycle: c, from: cycleStart(c), to: cycleEnd(c), revenue, subs, target: step.v, stepLabel: step.label, steps, alerts, avgPlan: subs ? Math.round(revenue / subs) : 11000, subGoal: ms.goals.subGoal || { n: 10, bonus: 10000 },
          barbers: team.filter((t) => t.active !== false).map((t) => ({ id: t.id, name: firstName(t.name), done: by[t.id] || 0 })).sort((a, b) => b.done - a.done) });
      }
      if (seg[1] === "closedby" && seg[2] && M === "PUT") {
        const b = await body(req);
        const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
        if (b.barberId) {
          const t = await getUser(store, b.barberId); if (!t || !(t.role === "barbeiro" || t.role === "dono")) throw bad("Barbeiro não encontrado.", 404);
          // um indicador só: marcar barbeiro tira a indicação de cliente (se ainda não contou)
          if (u.referredBy && u.referralCounted) throw bad("A indicação de cliente já foi contada. Recuse ela no Desafio do mês antes de trocar para barbeiro.");
          delete u.referredBy; u.closedBy = t.id;
        } else u.closedBy = "none";
        await saveUser(store, u); return json({ closedBy: u.closedBy || null });
      }
      if (seg[1] === "prodcats") {
        if (M === "GET") return json({ categories: await getCats(store) });
        if (M === "PUT") {
          const b = await body(req);
          const seen = new Set();
          const list = (b.categories || []).slice(0, 40).map((c) => {
            const name = String(c.name || "").replace(/\s+/g, " ").trim().slice(0, 30); if (name.length < 2) throw bad("Toda categoria precisa de nome.");
            const k = name.toLowerCase(); if (seen.has(k)) throw bad(`Categoria repetida: ${name}.`); seen.add(k);
            return { id: c.id && /^[\w-]{1,30}$/.test(c.id) ? c.id : newId(), name, drink: !!c.drink, offer: !c.drink && c.offer !== false };
          });
          if (!list.length) throw bad("Deixe pelo menos uma categoria.");
          const cur = await getCats(store); const prods = await getProducts(store);
          for (const c of cur) if (!list.some((x) => x.id === c.id)) {
            const used = prods.filter((p) => catOf(p, cur).id === c.id);
            if (used.length) throw bad(`A categoria ${c.name} tem ${used.length} produto(s). Mude esses produtos de categoria antes de apagar.`);
          }
          await store.set("settings/prodcats", { list, updatedAt: new Date().toISOString() });
          // tipo (bebida/produto) dos produtos acompanha a categoria
          await mutate(store, "settings/products", (doc) => { for (const p of doc.list || []) { const c = catOf(p, list); p.cat = c.id; p.kind = c.drink ? "bebida" : "produto"; } }, () => ({ list: [] }));
          return json({ categories: list });
        }
      }
      if (seg[1] === "products") {
        if (M === "GET") { const cats = await getCats(store); return json({ products: (await getProducts(store)).map((p) => ({ ...p, cat: catOf(p, cats).id })), categories: cats }); }
        if (M === "PUT") {
          const b = await body(req);
          const cats = await getCats(store);
          const list = (b.products || []).map((p) => {
            const name = String(p.name || "").trim().slice(0, 60); if (name.length < 2) throw bad("Todo produto precisa de nome.");
            const price = Math.round(Number(p.price)); if (!(price >= 0)) throw bad(`${name}: preço inválido.`);
            const cost = Math.round(Number(p.cost || 0)); const extra = Math.round(Number(p.extraCost || 0));
            const ct = p.commission?.type === "pct" ? "pct" : "fixo"; const cv = Number(p.commission?.value || 0);
            if (!(cv >= 0)) throw bad(`${name}: comissão inválida.`);
            const cat = catOf({ cat: p.cat, kind: p.kind }, cats);
            return { id: p.id && /^[\w-]{1,30}$/.test(p.id) ? p.id : newId(), name, cat: cat.id, kind: cat.drink ? "bebida" : "produto", price, cost, extraCost: extra,
              commission: { type: ct, value: ct === "pct" ? cv : Math.round(cv) }, alcohol: !!p.alcohol, stock: p.stock === null || p.stock === "" || p.stock === undefined ? null : Math.round(Number(p.stock)), active: p.active !== false };
          });
          list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
          // entradas de estoque: quando o dono aumenta o estoque, fica registrado (com o custo da nota) para o balanço
          const before = await getProducts(store);
          // a tela pode ter sido aberta antes de uma venda: aplica só a diferença que o dono digitou
          for (const p of list) {
            const o = before.find((x) => x.id === p.id); const raw = (b.products || []).find((x) => x.id === p.id);
            if (o && p.stock !== null && o.stock !== null && o.stock !== undefined && raw && raw.stock0 !== undefined && raw.stock0 !== null && raw.stock0 !== "") p.stock = Math.max(0, o.stock + (p.stock - Math.round(Number(raw.stock0))));
          }
          for (const p of list) {
            const o = before.find((x) => x.id === p.id);
            const was = o?.stock ?? null, now = p.stock;
            if (now === null || now === was) continue;
            const diff = now - (was ?? 0);
            if (!diff) continue;
            const mv = { id: newId(), date, at: new Date().toISOString(), productId: p.id, name: p.name, kind: p.kind, qty: diff, unitCost: p.cost + (p.extraCost || 0), total: diff > 0 ? diff * (p.cost + (p.extraCost || 0)) : 0, type: diff > 0 ? "entrada" : "ajuste" };
            await store.set(`stockmv/${date}/${mv.id}`, mv);
          }
          await store.set("settings/products", { list, updatedAt: new Date().toISOString() });
          return json({ products: list, categories: cats });
        }
      }
      // Relatório de atendimentos: assinantes, cadastrados avulsos e sem cadastro
      // Início do dono: resumo do período (padrão hoje). A recepção sem a permissão "lucro" vê só as quantidades.
      if (seg[1] === "resumo" && M === "GET") {
        const from = q("from") || date, to = q("to") || date;
        if (to < from) throw bad("A data final é antes da inicial.");
        if (datesBetween(from, to).length > 366) throw bad("Escolha no máximo 1 ano.");
        const z = () => ({ n: 0, v: 0 });
        const r = { plano: z(), avulso: z(), extras: z(), produtos: z(), geladeira: z(), mensalidades: z(), cortesia: z(), marcados: 0, faltas: 0 };
        const barberIds = new Set(), ucache = new Map();
        for (const { day } of await loadDays(store, from, to)) for (const a of Object.values(day.appts || {})) {
          if (a.busy) continue;
          if (a.status === "marcado" || a.status === "em_atendimento") { r.marcados++; continue; }
          if (a.status === "falta") { r.faltas++; continue; }
          if (a.status !== "atendido") continue;
          if (a.barberId) barberIds.add(a.barberId);
          if (a.usesPlan || a.payment === "plano") {
            r.plano.n++;
            if (a.clientId && !a.dependentId) {
              if (!ucache.has(a.clientId)) ucache.set(a.clientId, await getUser(store, a.clientId));
              if (ucache.get(a.clientId)?.courtesy) r.cortesia.n++;
            }
            const ex = Array.isArray(a.items) ? a.items.filter((i) => !i.covered && i.price > 0) : [];
            if (ex.length) { r.extras.n += ex.length; r.extras.v += ex.reduce((x, i) => x + i.price, 0); }
            else if ((a.price || 0) > 0) { r.extras.n += Math.max(1, (a.services || []).length - 1); r.extras.v += a.price; }
          } else { r.avulso.n++; r.avulso.v += a.price || 0; }
        }
        const prods = await getProducts(store);
        for (const d of datesBetween(from, to)) for (const k of await store.list(`sales/${d}/`)) {
          const s = await store.get(k); if (!s || s.canceled) continue;
          if (s.barberId) barberIds.add(s.barberId);
          for (const it of s.items || []) {
            const kind = it.kind || prods.find((x) => x.id === it.id)?.kind;
            const box = kind === "bebida" ? r.geladeira : r.produtos;
            box.n += it.qty || 1; box.v += (it.price || 0) * (it.qty || 1);
          }
        }
        // mensalidades recebidas no período (pela data do pagamento)
        const cyc = new Set([cycleOfDate(from), cycleOfDate(to)]); { const [y, m] = cycleOfDate(from).split("-").map(Number); cyc.add(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`); }
        for (const c of cyc) for (const k of await store.list(`payments/${c}/`)) {
          const p = await store.get(k); const pd = String(p?.paidAt || p?.recordedAt || "").slice(0, 10);
          if (!p || pd < from || pd > to || p.kind === "desconto") continue;
          if (p.kind !== "fiado") r.mensalidades.n++;
          r.mensalidades.v += p.amount || 0;
        }
        r.total = r.avulso.v + r.extras.v + r.produtos.v + r.geladeira.v + r.mensalidades.v;
        const money = !owner.__recep || owner.__perms?.lucro;
        // o que sobra depois das comissões da equipe (o dono não paga comissão a si mesmo). Só o dono vê.
        if (!owner.__recep) {
          let com = 0;
          for (const id of barberIds) { const u = await getUser(store, id); if (!u || u.role === "dono") continue; const cm = await commission(store, id, from, to); com += cm.totals.total; r.cortesia.v += (cm.lines || []).filter((l) => l.courtesy).reduce((x, l) => x + (l.amount || 0), 0); }
          r.comissoes = com; r.sobra = r.total - com;
        }
        if (!money) { for (const k of ["plano", "avulso", "extras", "produtos", "geladeira", "mensalidades", "cortesia"]) delete r[k].v; delete r.total; }
        return json({ from, to, money, ...r });
      }
      if (seg[1] === "atendimentos" && M === "GET") {
        const from = q("from") || date, to = q("to") || date;
        if (to < from) throw bad("A data final é antes da inicial.");
        const ds = datesBetween(from, to); if (ds.length > 366) throw bad("Escolha no máximo 1 ano.");
        const days = await loadDays(store, from, to);
        const z = () => ({ n: 0, v: 0 });
        const tot = { plano: z(), cadastrado: z(), sem: z() }, byBarber = new Map(), walk = new Map(), byMonth = new Map();
        for (const { day } of days) for (const a of Object.values(day.appts || {})) {
          if (a.status !== "atendido") continue;
          const k = !a.clientId ? "sem" : a.payment === "plano" ? "plano" : "cadastrado";
          const v = a.payment === "plano" ? 0 : (a.price || 0);
          tot[k].n++; tot[k].v += v;
          const bb = byBarber.get(a.barberId) || { name: a.barberName, plano: z(), cadastrado: z(), sem: z() }; bb[k].n++; bb[k].v += v; byBarber.set(a.barberId, bb);
          const mk = a.date.slice(0, 7); const mm = byMonth.get(mk) || { plano: 0, cadastrado: 0, sem: 0 }; mm[k]++; byMonth.set(mk, mm);
          if (k === "sem") { const nk = a.clientName.trim().toLowerCase(); const w = walk.get(nk) || { name: a.clientName, n: 0, v: 0, last: "" }; w.n++; w.v += v; if (a.date > w.last) w.last = a.date; walk.set(nk, w); }
        }
        return json({ from, to, tot, byBarber: [...byBarber.values()], byMonth: [...byMonth].sort().map(([m, x]) => ({ month: m, ...x })), walkins: [...walk.values()].sort((x, y) => y.n - x.n || x.name.localeCompare(y.name, "pt-BR")) });
      }
      if (seg[1] === "sales" && M === "GET") {
        const from = q("from") || date, to = q("to") || date;
        const out = [];
        const moves = [];
        const ds = datesBetween(from, to); if (ds.length > 366) throw bad("Escolha no máximo 1 ano.");
        for (const d of ds) {
          for (const k of await store.list(`sales/${d}/`)) { const s = await store.get(k); if (s && !s.canceled) out.push(s); }
          for (const k of await store.list(`stockmv/${d}/`)) { const m = await store.get(k); if (m) moves.push(m); }
        }
        const cats = await getCats(store);
        const products = (await getProducts(store)).map((p) => ({ id: p.id, name: p.name, kind: p.kind, cat: catOf(p, cats).id, stock: p.stock ?? null, unitCost: p.cost + (p.extraCost || 0), price: p.price, active: p.active }));
        return json({ sales: out, moves, products, categories: cats });
      }
      // Desfazer venda lançada errada: devolve estoque, tira do fiado e dos pontos; some do balanço e da comissão.
      if (seg[1] === "sales" && M === "POST" && seg[2] && seg[3] && seg[4] === "cancel") {
        const [d, id] = [seg[2], seg[3]];
        let was = null;
        await mutate(store, `sales/${d}/${id}`, (x) => {
          if (!x || !x.id) throw bad("Venda não encontrada.", 404);
          if (x.canceled) throw bad("Essa venda já foi desfeita.");
          was = { ...x }; x.canceled = true; x.canceledAt = new Date().toISOString(); x.canceledBy = firstName(owner.name);
        });
        await mutate(store, "settings/products", (doc) => {
          for (const it of was.items) { const p = doc.list.find((y) => y.id === it.id); if (p && p.stock !== null && p.stock !== undefined) p.stock += it.qty; }
        }, () => ({ list: [] }));
        if (was.buyerId) {
          const u = await getUser(store, was.buyerId);
          if (u && was.pay === "fiado" && u.fiado) { u.fiado.balance = Math.max(0, (u.fiado.balance || 0) - was.total); u.fiado.items = [...(u.fiado.items || []), { date: d, what: "Venda desfeita", total: -was.total }].slice(-30); await saveUser(store, u); }
          await ctx.addPoints?.(store, was.buyerId, -Math.floor(was.total / 100), "Compra desfeita", date);
        }
        return json({ ok: true });
      }
      if (seg[1] === "fiado" && seg[2]) {
        const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
        const b = await body(req);
        u.fiado ||= { enabled: false, limit: (await getMS(store)).fiadoDefaultLimit, balance: 0, items: [] };
        if (M === "PUT") { if (b.enabled !== undefined) u.fiado.enabled = !!b.enabled; if (b.limit !== undefined) u.fiado.limit = Math.max(0, Math.round(Number(b.limit))); }
        if (M === "POST" && seg[3] === "paid") { u.fiado.balance = 0; u.fiado.items = []; u.fiado.paidAt = new Date().toISOString(); }
        await saveUser(store, u); return json({ fiado: u.fiado });
      }
      if (seg[1] === "vales") {
        if (M === "POST") {
          const b = await body(req); const barber = await getUser(store, b.barberId);
          if (!barber) throw bad("Barbeiro não encontrado.", 404);
          const amount = Math.round(Number(b.amount)); if (!(amount > 0)) throw bad("Valor inválido.");
          const v = { id: newId(), barberId: barber.id, barberName: barber.name, amount, date: isDate(b.date) ? b.date : date, note: String(b.note || "").slice(0, 120), method: b.method === "dinheiro" ? "dinheiro" : "pix", discounted: null, at: new Date().toISOString() };
          await store.set(`vales/${barber.id}/${v.id}`, v);
          await notifyBarber(store, barber.id, `Vale lançado: ${brlN(amount)}`, `Vale de ${brlN(amount)} em ${dm(v.date)} (${v.method === "pix" ? "Pix" : "dinheiro"})${v.note ? ` · ${v.note}` : ""}. Fica em aberto até você e o dono descontarem num acerto.`, "/barbeiro/comissao", `vale-${v.id}`);
          return json({ vale: v }, 201);
        }
        if (M === "DELETE" && seg[2] && seg[3]) { const v = await store.get(`vales/${seg[2]}/${seg[3]}`); if (v?.discounted) throw bad("Esse vale já foi descontado num acerto."); await store.del(`vales/${seg[2]}/${seg[3]}`); return json({ ok: true }); }
      }
      if (seg[1] === "payouts") {
        // simulação: GET /admin/payouts/preview?barber&from&to
        if (M === "GET" && seg[2] === "preview") {
          const bid = q("barber"); const from = q("from"), to = q("to");
          if (!bid || !isDate(from) || !isDate(to) || to < from) throw bad("Escolha o barbeiro e o período.");
          if (datesBetween(from, to).length > 62) throw bad("Período máximo de 2 meses.");
          const kinds = (q("kinds") || "avulso,plano,produto").split(",");
          const cm = await commission(store, bid, from, to);
          const { open: lines, done } = await openLines(store, bid, cm.lines.filter((l) => kinds.includes(l.kind)));
          const vales = (await Promise.all((await store.list(`vales/${bid}/`)).map((k) => store.get(k)))).filter((v) => v && !v.discounted);
          const paid = (await payoutsOf(store, bid)).filter((p) => !p.canceled);
          const overlap = paid.filter((p) => p.from <= to && p.to >= from && p.kinds.some((k) => kinds.includes(k)));
          const goal = await goalProgress(store, bid, to);
          return json({ lines: lines.map((l) => ({ ...l, key: lineKey(l) })), totals: { avulso: cm.totals.avulso, plano: cm.totals.plano, produto: cm.totals.produto, chosen: lines.reduce((a, l) => a + l.amount, 0) }, vales, overlap: overlap.map((p) => ({ from: p.from, to: p.to, kinds: p.kinds, total: p.total, paidAt: p.paidAt })), alreadyPaid: { n: done.length, amount: done.reduce((a, l) => a + l.amount, 0) }, goal });
        }
        if (M === "POST" && !seg[2]) {
          const b = await body(req); const barber = await getUser(store, b.barberId);
          if (!barber) throw bad("Barbeiro não encontrado.", 404);
          if (!isDate(b.from) || !isDate(b.to) || b.to < b.from) throw bad("Período inválido.");
          const kinds = (b.kinds || ["avulso", "plano", "produto"]).filter((k) => ["avulso", "plano", "produto"].includes(k));
          const cm = await commission(store, barber.id, b.from, b.to);
          let { open: lines } = await openLines(store, barber.id, cm.lines.filter((l) => kinds.includes(l.kind)));
          // Pagar só os itens marcados na tela (o resto continua em aberto para o próximo acerto).
          if (Array.isArray(b.keys)) { const ks = new Set(b.keys.map(String)); lines = lines.filter((l) => ks.has(lineKey(l))); }
          if (!lines.length && !(Array.isArray(b.valeIds) && b.valeIds.length) && !(Number(b.bonus) > 0)) throw bad("Marque pelo menos um item para pagar.");
          const sub = lines.reduce((a, l) => a + l.amount, 0);
          const bonus = Math.max(0, Math.round(Number(b.bonus || 0)));
          const valeIds = Array.isArray(b.valeIds) ? b.valeIds : [];
          const vales = (await Promise.all(valeIds.map((id) => store.get(`vales/${barber.id}/${id}`)))).filter((v) => v && !v.discounted);
          const valeSum = vales.reduce((a, v) => a + v.amount, 0);
          const p = { id: newId(), barberId: barber.id, barberName: barber.name, from: b.from, to: b.to, kinds, lines, subtotal: sub, bonus, bonusNote: String(b.bonusNote || "").slice(0, 120),
            vales: vales.map((v) => ({ id: v.id, amount: v.amount, date: v.date })), valeSum, total: sub + bonus - valeSum,
            method: b.method === "dinheiro" ? "dinheiro" : "pix", paidAt: isDate(b.paidAt) ? b.paidAt : date, by: owner.id, at: new Date().toISOString() };
          await store.set(`payouts/${barber.id}/${p.paidAt}-${p.id}`, p);
          for (const v of vales) { v.discounted = p.id; await store.set(`vales/${barber.id}/${v.id}`, v); }
          await notifyBarber(store, barber.id, `Pagamento registrado: ${brlN(p.total)}`,
            `Período ${dm(p.from)} a ${dm(p.to)}: comissão ${brlN(sub)}${bonus ? ` + bônus ${brlN(bonus)}` : ""}${valeSum ? ` − vales ${brlN(valeSum)}` : ""} = ${brlN(p.total)} (${p.method === "pix" ? "Pix" : "dinheiro"}).`, "/barbeiro/comissao", `pay-${p.id}`);
          return json({ payout: p }, 201);
        }
        // Desfazer um pagamento lançado errado: as linhas voltam a ficar em aberto e os vales voltam para "em aberto".
        if (M === "POST" && seg[2] === "cancel") {
          const b = await body(req);
          const p = (await payoutsOf(store, String(b.barberId || ""))).find((x) => x.id === b.id);
          if (!p) throw bad("Pagamento não encontrado.", 404);
          if (p.canceled) throw bad("Esse pagamento já foi desfeito.");
          const { key, ...rec } = p;
          await store.set(key, { ...rec, canceled: true, canceledAt: new Date().toISOString(), canceledBy: firstName(owner.name) });
          for (const v of p.vales || []) { const x = await store.get(`vales/${p.barberId}/${v.id}`); if (x && x.discounted === p.id) { delete x.discounted; await store.set(`vales/${p.barberId}/${v.id}`, x); } }
          await notifyBarber(store, p.barberId, "Pagamento desfeito", `O pagamento de ${brlN(p.total)} (${dm(p.from)} a ${dm(p.to)}) foi desfeito pelo dono. Os valores voltam para "a receber".`, "/barbeiro/comissao", `paycancel-${p.id}`);
          return json({ ok: true });
        }
        if (M === "GET" && seg[2]) {
          const list = (await Promise.all((await store.list(`payouts/${seg[2]}/`)).map((k) => store.get(k)))).filter((p) => p && !p.canceled).reverse();
          const vales = (await Promise.all((await store.list(`vales/${seg[2]}/`)).map((k) => store.get(k)))).filter(Boolean).reverse();
          return json({ payouts: list, vales });
        }
      }
    }

    if (seg[0] !== "staff") return null;
    const me = await requireUser(req, store);
    if (!(me.role === "barbeiro" || me.role === "dono")) throw bad("Sem permissão.", 403);
    const date = nowDate(req);
    const perms = me.role === "barbeiro" ? permsOf(await ctx.agendaSettings(store)) : null;
    const can = (k) => { if (perms && !perms[k]) throw bad("O dono desligou essa opção para o barbeiro.", 403); };

    // Tabela "Quanto eu ganho": quanto o barbeiro recebe por serviço, por corte do plano e por produto (sem custo nem margem).
    if (M === "GET" && seg[1] === "tabela") {
      const bid = me.role === "dono" ? (q("barber") || me.id) : me.id;
      const ms = await getMS(store); const rate = rateFor(ms, bid, date);
      const ag = await ctx.agendaSettings(store);
      const pct = (v) => Math.round((v * rate) / 100);
      const services = (ag.services || []).filter((s) => s.active !== false).map((s) => ({ name: s.name, price: s.price, earn: pct(s.price),
        priceSub: Number.isInteger(s.priceSub) ? s.priceSub : null, earnSub: Number.isInteger(s.priceSub) ? pct(s.priceSub) : null, extra: !!s.extra,
        plans: (s.plans || []).map((k) => PLANS[k]?.name).filter(Boolean) }));
      const plans = Object.values(PLANS).map((p) => ({ name: p.name, price: p.price, perCut: Math.round(p.price / ms.planDivisor), earn: pct(Math.round(p.price / ms.planDivisor)),
        earn5: ms.fifthDivides ? pct(Math.round(p.price / 5)) : null }));
      const cats = await getCats(store);
      const products = (await getProducts(store)).filter((p) => p.active).map((p) => ({ name: p.name, cat: catOf(p, cats).name, price: p.price,
        earn: p.commission?.type === "pct" ? Math.round((p.price * (p.commission.value || 0)) / 100) : (p.commission?.value || 0) }));
      return json({ rate, divisor: ms.planDivisor, fifthDivides: !!ms.fifthDivides, services, plans, products, goals: ms.goals?.enabled ? { tiers: ms.goals.tiers, subGoal: ms.goals.subGoal, minRating: undefined } : null });
    }

    // Comissão do mês (ou período) com extrato. Barbeiro: só a dele. Dono: de qualquer um.
    if (M === "GET" && seg[1] === "commission") {
      const bid = me.role === "dono" ? (q("barber") || me.id) : me.id;
      const c = cycleOfDate(date);
      const from = isDate(q("from")) ? q("from") : cycleStart(c);
      const to = isDate(q("to")) ? q("to") : date;
      if (datesBetween(from, to).length > 62) throw bad("Período máximo de 2 meses.");
      const cm = await commission(store, bid, from, to);
      const goal = await goalProgress(store, bid, date);
      if (me.role === "barbeiro") { delete goal.avg; delete goal.tiers; }
      if (perms && !perms.extrato) return json({ ...cm, lines: [], noExtract: true, goal });
      return json({ ...cm, goal });
    }

    // Meus recebimentos (acertos e vales)
    if (M === "GET" && seg[1] === "payouts") {
      const bid = me.role === "dono" ? (q("barber") || me.id) : me.id;
      const list = (await Promise.all((await store.list(`payouts/${bid}/`)).map((k) => store.get(k)))).filter((p) => p && !p.canceled).reverse();
      const vales = (await Promise.all((await store.list(`vales/${bid}/`)).map((k) => store.get(k)))).filter(Boolean).reverse();
      const counts = (ls) => { const c = { plano: 0, avulso: 0, produto: 0 }; const seen = new Map();
        for (const l of ls || []) { if (l.kind === "produto" || !l.apptId) { c[l.kind] = (c[l.kind] || 0) + 1; continue; } if (!seen.has(l.apptId) || l.kind === "plano") seen.set(l.apptId, l.kind); }
        for (const k of seen.values()) c[k] += 1; return c; };
      // Recibo: o barbeiro vê os clientes de cada acerto (se o extrato estiver liberado para ele).
      const showLines = !(perms && !perms.extrato);
      return json({ payouts: list.map((p) => ({ ...p, lines: showLines ? p.lines : undefined, counts: counts(p.lines), nLines: (p.lines || []).length })), vales });
    }

    // Catálogo para vender (sem custo)
    if (M === "GET" && seg[1] === "products") {
      const idx = await mediaIndex(store);
      const cats = await getCats(store);
      return json({ categories: cats, products: (await getProducts(store)).filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, kind: p.kind, cat: catOf(p, cats).id, price: p.price, stock: p.stock, alcohol: p.alcohol, photo: idx[`prod-${p.id}`] || null, earn: p.commission?.type === "pct" ? Math.round((p.price * (p.commission.value || 0)) / 100) : (p.commission?.value || 0) })) });
    }

    // Fiado do comprador (para mostrar se pode pendurar)
    if (M === "GET" && seg[1] === "fiado" && seg[2]) {
      const u = await getUser(store, seg[2]); if (!u || u.role !== "cliente") throw bad("Cliente não encontrado.", 404);
      const st = await planState(store, u, ctx.today(req));
      const day = +date.slice(8);
      const f = u.fiado || { enabled: false, limit: 0, balance: 0 };
      const blocked = f.balance > 0 && day >= 12 && (!f.paidAt || f.paidAt.slice(0, 7) < date.slice(0, 7));
      return json({ enabled: !!f.enabled && !blocked, limit: f.limit || 0, balance: f.balance || 0, blocked, planState: st.state });
    }

    // Registrar venda de bebida/produto (barbeiro escolhe o comprador; paga agora ou pendura)
    if (M === "POST" && seg[1] === "sales") {
      can("vender");
      const b = await body(req);
      const products = await getProducts(store);
      const items = (b.items || []).map((it) => {
        const p = products.find((x) => x.id === it.id && x.active); if (!p) throw bad("Produto não encontrado.", 404);
        const qty = Math.round(Number(it.qty)); if (!(qty >= 1 && qty <= 50)) throw bad("Quantidade inválida.");
        return { id: p.id, name: p.name, qty, price: p.price, commission: p.commission, cost: p.cost + (p.extraCost || 0) };
      });
      if (!items.length) throw bad("Escolha o que foi vendido.");
      const total = items.reduce((a, i) => a + i.price * i.qty, 0);
      let buyer = null;
      if (b.buyerId) { buyer = await getUser(store, b.buyerId); if (!buyer || buyer.role !== "cliente") throw bad("Cliente não encontrado.", 404); }
      if (buyer && items.some((i) => products.find((p) => p.id === i.id)?.alcohol) && buyer.birthDate) {
        const age = (Date.parse(date) - Date.parse(buyer.birthDate)) / (365.25 * 864e5);
        if (age < 18) throw bad("Bebida alcoólica não pode ser vendida para menor de 18 anos.");
      }
      // cliente sem cadastro: só o nome (sem ficha, sem pontos, sem fiado)
      const walkName = buyer ? "" : String(b.buyerName || "").replace(/\s+/g, " ").trim().slice(0, 60);
      const pay = b.pay === "fiado" ? "fiado" : "agora";
      // bebida que o cliente pediu no app escolhendo "pagar junto com o plano": já foi conferido no pedido
      const apX = pay === "fiado" && buyer && b.apptId ? (await store.get(`days/${date}`))?.appts?.[b.apptId] : null;
      const clientChosePlan = !!apX && apX.clientId === buyer.id && ["drinkOrder", "productOrder"].some((k) => apX[k]?.payPlan && apX[k]?.status === "pedido");
      if (pay === "fiado" && !clientChosePlan) can("fiado");
      if (pay === "fiado" && !clientChosePlan) {
        if (!buyer) throw bad("Só cliente cadastrado pode pagar junto com o plano.");
        const f = buyer.fiado || {};
        if (!f.enabled) throw bad("Este cliente paga na hora. Quem libera pagar junto com o plano é o dono.");
        if ((f.balance || 0) + total > (f.limit || 0)) throw bad(`Passa do limite para pagar junto com o plano (já tem ${(f.balance / 100).toFixed(2).replace(".", ",")} de ${(f.limit / 100).toFixed(2).replace(".", ",")}).`);
      }
      // baixa no estoque (gravação com etag)
      await mutate(store, "settings/products", (doc) => {
        for (const it of items) { const p = doc.list.find((x) => x.id === it.id); if (p && p.stock !== null && p.stock !== undefined) { if (p.stock < it.qty) throw bad(`${p.name}: só tem ${p.stock} no estoque.`); p.stock -= it.qty; } }
      }, () => ({ list: [] }));
      const now = new Date();
      const time = toHHMM(nowMinutesSP(now));
      // Quem vendeu: o barbeiro é sempre ele mesmo. O dono escolhe um barbeiro (comissão vai para ele)
      // ou "casa" (venda da barbearia, sem comissão).
      let seller = { id: me.id, name: firstName(me.name) };
      if (me.role === "dono" && b.sellerId) {
        if (b.sellerId === "casa") { seller = { id: "casa", name: "Barbearia" }; for (const i of items) i.commission = { type: "fixo", value: 0 }; }
        else { const sb = await getUser(store, b.sellerId); if (!sb || !(sb.role === "barbeiro" || (sb.role === "dono" && sb.barber))) throw bad("Barbeiro não encontrado.", 404); seller = { id: sb.id, name: firstName(sb.name) }; }
      }
      const sale = { id: newId(), date, time, barberId: seller.id, barberName: seller.name, by: me.id !== seller.id ? firstName(me.name) : undefined, buyerId: buyer?.id || null, buyerName: buyer ? buyer.name : walkName ? `${walkName} (sem cadastro)` : "Balcão (não é cliente)", walkin: !buyer && walkName ? true : undefined,
        items, total, pay, method: pay === "agora" ? (["pix", "dinheiro", "cartao"].includes(b.method) ? b.method : "dinheiro") : null, apptId: b.apptId || null, at: now.toISOString() };
      await store.set(`sales/${date}/${sale.id}`, sale);
      if (sale.apptId && (await store.get(`days/${date}`))?.appts?.[sale.apptId]?.drinkOrder) await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[sale.apptId]; if (x?.drinkOrder?.status === "pedido") { x.drinkOrder.status = "entregue"; x.drinkOrder.doneAt = sale.at; } }).catch(() => {});
      if (sale.apptId) { const po = (await store.get(`days/${date}`))?.appts?.[sale.apptId]?.productOrder; if (po?.status === "pedido" && po.items.some((i) => sale.items.some((s) => s.id === i.id))) await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[sale.apptId]; if (x?.productOrder?.status === "pedido") { x.productOrder.status = "entregue"; x.productOrder.doneAt = sale.at; } }).catch(() => {}); }
      if (pay === "fiado") { buyer.fiado ||= { enabled: false, limit: 0, balance: 0, items: [] }; buyer.fiado.balance = (buyer.fiado.balance || 0) + total; buyer.fiado.items = [...(buyer.fiado.items || []), { date, what: items.map((i) => `${i.qty}× ${i.name}`).join(", "), total }].slice(-30); await saveUser(store, buyer); }
      if (buyer) await ctx.addPoints?.(store, buyer.id, Math.floor(total / 100), `Compra: ${items.map((i) => i.name).join(", ")}`, date);
      return json({ sale }, 201);
    }

    // Transferir um atendimento para um colega (o colega aceita ou recusa). O dono transfere direto.
    if (M === "POST" && seg[1] === "transfer" && seg[2] && seg[3]) {
      can("transferir");
      const [d, id] = [seg[2], seg[3]]; const b = await body(req);
      const to = await getUser(store, b.to);
      if (!to || !(to.role === "barbeiro" || (to.role === "dono" && to.barber)) || to.active === false) throw bad("Barbeiro não encontrado.", 404);
      // O dono troca o barbeiro também de atendimento em andamento ou já feito (corrige a comissão),
      // desde que a comissão desse atendimento ainda não tenha sido paga.
      const OWNER_ST = ["marcado", "aguardando_pagamento", "em_atendimento", "atendido"];
      if (me.role === "dono") {
        const cur = (await store.get(`days/${d}`))?.appts?.[id];
        if (cur && cur.status === "atendido") {
          const paid = (await payoutsOf(store, cur.barberId)).some((p) => !p.canceled && (p.lines || []).some((l) => l.apptId === id));
          if (paid) throw bad(`A comissão desse atendimento já foi paga para ${cur.barberName}. Desfaça esse pagamento em Pagar barbeiros antes de trocar.`);
        }
      }
      const a = await mutate(store, `days/${d}`, (day) => {
        const a = day.appts?.[id]; if (!a) throw bad("Agendamento não encontrado.", 404);
        if (me.role === "dono" ? !OWNER_ST.includes(a.status) : a.status !== "marcado") throw bad(me.role === "dono" ? "Esse horário foi cancelado ou o cliente faltou." : "Só dá para transferir o que ainda está marcado.");
        if (me.role === "barbeiro" && a.barberId !== me.id) throw bad("Esse cliente é de outro barbeiro.", 403);
        if (to.id === a.barberId) throw bad("Escolha outro barbeiro.");
        if (me.role === "dono") {
          if (["marcado", "aguardando_pagamento"].includes(a.status)) { const c = conflictFor(day, to.id, toMin(a.start), toMin(a.start) + a.dur, a.id, a.steps); if (c) throw bad(`${firstName(to.name)} já tem horário nesse período.`, 409); }
          a.history ||= []; a.history.push({ at: new Date().toISOString(), by: me.id, byName: firstName(me.name), what: `transferiu de ${a.barberName} para ${firstName(to.name)}` });
          a.barberId = to.id; a.barberName = firstName(to.name); delete a.transfer;
        } else {
          a.transfer = { to: to.id, toName: firstName(to.name), from: me.id, fromName: firstName(me.name), at: new Date().toISOString(), status: "pendente", note: String(b.note || "").slice(0, 120) };
        }
        return a;
      }, emptyDay);
      if (me.role === "dono") {
        if (a.status === "atendido") await notifyBarber(store, to.id, "Atendimento passado para você", `O dono colocou na sua comissão: ${firstName(a.clientName)} · ${dm(a.date)} às ${a.start} · ${a.serviceNames}`, "/barbeiro/comissao", `apptfix-${a.id}`);
        else await notifyBarber(store, to.id, "Novo horário na sua agenda", `O dono passou para você: ${firstName(a.clientName)} · ${dm(a.date)} às ${a.start} · ${a.serviceNames}`, "/barbeiro", `appt-${a.id}`);
      } else {
        await notifyBarber(store, to.id, "Pedido para atender um cliente", `${firstName(me.name)} pediu para você atender ${firstName(a.clientName)} em ${dm(a.date)} às ${a.start}. Toque para aceitar ou recusar.`, "/barbeiro", `tr-${a.id}`);
      }
      return json({ appt: a, direct: me.role === "dono" });
    }
    if (M === "POST" && seg[1] === "transfer-answer" && seg[2] && seg[3]) {
      const [d, id] = [seg[2], seg[3]]; const b = await body(req);
      const a = await mutate(store, `days/${d}`, (day) => {
        const a = day.appts?.[id]; if (!a || !a.transfer || a.transfer.status !== "pendente") throw bad("Pedido de transferência não encontrado.", 404);
        if (a.transfer.to !== me.id) throw bad("Esse pedido é para outro barbeiro.", 403);
        if (b.accept) {
          const c = conflictFor(day, me.id, toMin(a.start), toMin(a.start) + a.dur, a.id, a.steps); if (c) throw bad("Você já tem horário nesse período.", 409);
          a.history ||= []; a.history.push({ at: new Date().toISOString(), by: me.id, byName: firstName(me.name), what: `aceitou a transferência de ${a.barberName}` });
          a.barberId = me.id; a.barberName = firstName(me.name); a.transfer.status = "aceita";
        } else { a.transfer.status = "recusada"; a.history ||= []; a.history.push({ at: new Date().toISOString(), by: me.id, byName: firstName(me.name), what: "recusou a transferência" }); }
        a.transfer.answeredAt = new Date().toISOString();
        return a;
      }, emptyDay);
      await addNotice(store, { kind: "transfer", text: `${firstName(me.name)} ${b.accept ? "aceitou" : "recusou"} a transferência de ${a.clientName} (${d.slice(8)}/${d.slice(5, 7)} ${a.start}).` });
      if (a.transfer?.from) await notifyBarber(store, a.transfer.from, b.accept ? "Transferência aceita" : "Transferência recusada", `${firstName(me.name)} ${b.accept ? "aceitou" : "recusou"} atender ${firstName(a.clientName)} em ${dm(a.date)} às ${a.start}.`, "/barbeiro", `tr-${a.id}`);
      return json({ appt: a });
    }
    // Pedidos de transferência para mim (próximos 30 dias)
    if (M === "GET" && seg[1] === "transfers") {
      const out = [];
      for (const { date: d, day } of await loadDays(store, date, addDays(date, 30))) for (const a of Object.values(day.appts || {})) if (a.transfer?.status === "pendente" && a.transfer.to === me.id) out.push({ date: d, id: a.id, start: a.start, end: a.end, clientName: a.clientName, serviceNames: a.serviceNames, fromName: a.transfer.fromName, note: a.transfer.note });
      return json({ transfers: out });
    }

    // Trocar serviço / acrescentar barba no atendimento (barbeiro não muda preço nem cria serviço)
    if (M === "POST" && seg[1] === "change-services" && seg[2] && seg[3]) {
      can("trocarServico");
      const [d, id] = [seg[2], seg[3]]; const b = await body(req);
      const settings = await ctx.agendaSettings(store);
      let sv; try { sv = sumServices(settings, b.services || []); } catch (e) { throw bad(e.message); }
      const day0 = (await store.get(`days/${d}`)) || emptyDay(); const a0 = day0.appts?.[id];
      if (!a0) throw bad("Agendamento não encontrado.", 404);
      if (me.role === "barbeiro" && a0.barberId !== me.id) throw bad("Esse cliente é de outro barbeiro.", 403);
      if (!["marcado", "em_atendimento"].includes(a0.status)) throw bad("Esse atendimento já foi fechado.");
      // preço: plano cobre o que cobre (mesma regra do app do cliente); o resto pelo preço da tabela
      let qt = { items: sv.list.map((s) => ({ id: s.id, name: s.name, price: s.price, covered: false })), total: sv.price, usesPlan: false };
      if (a0.clientId && (a0.usesPlan || a0.payment === "plano")) {
        const u = await getUser(store, a0.clientId);
        const st = await planState(store, u, ctx.today(req), a0.dependentId || null);
        const dep = a0.dependentId ? (u.dependents || []).find((x) => x.id === a0.dependentId) : null;
        const plan = dep ? dep.plan : u.plan;
        const week = [], limit = dep ? null : u.planCuts || null, [p0, p1] = planPeriod(d, limit);
        for (const { day } of await loadDays(store, p0, p1)) for (const x of Object.values(day.appts || {})) if (x.clientId === a0.clientId && (x.dependentId || null) === (a0.dependentId || null)) week.push(x);
        qt = quote({ settings, plan: PLANS[plan] ? plan : null, planOk: !["pausado", "inativo", "sem_plano"].includes(st.state), serviceIds: sv.list.map((s) => s.id), weekAppts: week, ignoreId: id, limit, date: d });
      }
      const a = await mutate(store, `days/${d}`, (day) => {
        const a = day.appts[id];
        const c = conflictFor(day, a.barberId, toMin(a.start), toMin(a.start) + sv.dur, a.id, sv.steps);
        if (c && a.status === "marcado") throw bad("Não cabe: o próximo horário já está ocupado. Fale com o colega ou com o dono.", 409);
        a.history ||= []; a.history.push({ at: new Date().toISOString(), by: me.id, byName: firstName(me.name), what: `trocou serviço: ${a.serviceNames} → ${sv.names}` });
        a.services = sv.list.map((s) => s.id); a.serviceNames = sv.names; a.dur = sv.dur; a.end = toHHMM(toMin(a.start) + sv.dur); if (sv.steps) a.steps = sv.steps; else delete a.steps;
        a.items = qt.items; a.usesPlan = qt.usesPlan;
        const paidBefore = a.paid ? a.paidAmount || 0 : 0;
        a.price = qt.total; a.toPay = Math.max(0, qt.total - paidBefore - (a.creditUsed || 0));
        if (a.payment === "plano" && qt.total > 0) a.payment = b.payment && ["pix", "dinheiro", "cartao"].includes(b.payment) ? b.payment : "dinheiro";
        return a;
      }, emptyDay);
      return json({ appt: a });
    }

    return null;
  };
  route.commission = commission;
  route.goalProgress = goalProgress;
  route.checkGoal = async (store, barberId, date) => notifyGoal(store, barberId, await goalProgress(store, barberId, date));
  route.formatPhone = formatPhone;
  return route;
}
