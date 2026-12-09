// Regras da agenda (puras, sem banco), para poder testar.
//
// Horários são "HH:MM" no fuso de São Paulo; internamente viram minutos desde 00:00.
// Datas são "AAAA-MM-DD". Dia da semana: 0 = domingo ... 6 = sábado.

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); return m ? +m[1] * 60 + +m[2] : null; };
export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const isHHMM = (s) => { const v = toMin(s); return v !== null && v >= 0 && v < 24 * 60 && /^\d{2}:\d{2}$/.test(s); };
export const isDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
export const weekday = (date) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
export const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const dateOf = (t) => `${t.y}-${String(t.m).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
export function dateLabel(date) {
  const [, m, d] = date.split("-").map(Number);
  return `${WEEKDAYS[weekday(date)]}, ${d} de ${MONTHS[m - 1]}`;
}

/** Hora atual em São Paulo, em minutos. */
export function nowMinutesSP(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  return Number(p.find((x) => x.type === "hour").value) * 60 + Number(p.find((x) => x.type === "minute").value);
}

// ---------- configurações padrão (todas editáveis pelo dono) ----------

const dayHours = (start, end, breakStart = null, breakEnd = null) => ({ start, end, breakStart, breakEnd });

export function defaultBarberHours() {
  const h = {};
  for (let d = 0; d < 7; d++) h[d] = d === 0 ? null : dayHours("09:00", "19:00", "13:00", "14:00");
  return h;
}

export function defaultAgendaSettings() {
  const shop = {};
  for (let d = 0; d < 7; d++) shop[d] = d === 0 ? null : { start: "09:00", end: "20:00" };
  return {
    slotMin: 15,          // de quanto em quanto tempo aparecem os horários
    bookAheadDays: 30,    // até quantos dias à frente o cliente pode marcar
    cancelHours: 2,       // até quantas horas antes cancelar é livre
    barberEditsHours: true,
    shop,
    // price = avulso; priceSub = preço para assinante (extras); plans = planos que cobrem o serviço
    services: [
      { id: "corte", name: "Corte", dur: 45, price: 4000, plans: ["corte", "completo"], active: true },
      { id: "barba", name: "Barba com toalha quente", dur: 30, price: 2500, plans: ["completo"], active: true },
      { id: "sobrancelha", name: "Sobrancelha", dur: 15, price: 1000, plans: ["completo"], active: true },
      { id: "combo", name: "Combo (cabelo, barba e sobrancelha)", dur: 60, price: 6000, plans: ["completo"], active: true },
      { id: "limpeza", name: "Limpeza de pele", dur: 30, price: 3500, priceSub: 2500, plans: [], extra: true, active: true },
      { id: "pigmentacao", name: "Pigmentação", dur: 15, price: 1500, priceSub: 1000, plans: [], extra: true, active: true },
    ],
  };
}

export function mergeAgendaSettings(saved) {
  const def = defaultAgendaSettings();
  if (!saved) return def;
  return { ...def, ...saved, shop: { ...def.shop, ...(saved.shop || {}) }, services: saved.services || def.services };
}

// ---------- validação ----------

export function cleanDayHours(v, { withBreak = true } = {}) {
  if (!v) return null;
  const out = { start: v.start, end: v.end };
  if (!isHHMM(out.start) || !isHHMM(out.end) || toMin(out.end) <= toMin(out.start)) throw new Error("Confira a hora de entrada e de saída.");
  if (withBreak) {
    out.breakStart = v.breakStart || null; out.breakEnd = v.breakEnd || null;
    if (out.breakStart || out.breakEnd) {
      if (!isHHMM(out.breakStart) || !isHHMM(out.breakEnd)) throw new Error("Confira o horário do intervalo.");
      const bs = toMin(out.breakStart), be = toMin(out.breakEnd);
      if (be <= bs || bs < toMin(out.start) || be > toMin(out.end)) throw new Error("O intervalo precisa ficar dentro do expediente.");
    }
  }
  return out;
}

export function cleanWeekHours(h, opts) {
  const out = {};
  for (let d = 0; d < 7; d++) {
    try { out[d] = cleanDayHours(h?.[d] ?? h?.[String(d)] ?? null, opts); }
    catch (e) { throw new Error(`${WEEKDAYS[d]}: ${e.message}`); }
  }
  return out;
}

const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);

export function cleanServices(list, plans) {
  if (!Array.isArray(list) || !list.length) throw new Error("Cadastre pelo menos um serviço.");
  const seen = new Set();
  return list.map((s) => {
    const name = String(s.name || "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (name.length < 2) throw new Error("Todo serviço precisa de nome.");
    let id = s.id && /^[a-z0-9_]{1,30}$/.test(s.id) ? s.id : slug(name) || "servico";
    while (seen.has(id)) id += "_2";
    seen.add(id);
    const dur = Math.round(Number(s.dur));
    if (!Number.isFinite(dur) || dur < 5 || dur > 300) throw new Error(`${name}: duração entre 5 e 300 minutos.`);
    const price = Math.round(Number(s.price));
    if (!Number.isFinite(price) || price < 0) throw new Error(`${name}: preço inválido.`);
    const out = { id, name, dur, price, plans: (s.plans || []).filter((p) => plans.includes(p)), active: s.active !== false };
    if (s.priceSub !== undefined && s.priceSub !== null && s.priceSub !== "") {
      const ps = Math.round(Number(s.priceSub));
      if (!Number.isFinite(ps) || ps < 0) throw new Error(`${name}: preço de assinante inválido.`);
      out.priceSub = ps;
    }
    if (s.extra) out.extra = true;
    if (s.desc) out.desc = String(s.desc).slice(0, 200);
    return out;
  });
}

// ---------- disponibilidade ----------

const overlaps = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

/** Agendamentos que ocupam a cadeira (cancelado não ocupa). */
export const occupies = (a) => a.status !== "cancelado";

/** Intervalos ocupados de um barbeiro num dia: agendamentos + bloqueios. */
export function busyRanges(day, barberId) {
  const out = [];
  for (const a of Object.values(day?.appts || {})) if (a.barberId === barberId && occupies(a)) out.push([toMin(a.start), toMin(a.start) + a.dur, "appt", a.id]);
  for (const b of Object.values(day?.blocks || {})) if (b.barberId === barberId) out.push([toMin(b.start), toMin(b.end), "block", b.id]);
  return out;
}

/** Expediente do barbeiro no dia (já cruzado com o horário da barbearia). null = não trabalha. */
export function workHours(barber, settings, date) {
  const wd = weekday(date);
  const shop = settings.shop?.[wd];
  const h = (barber.hours || defaultBarberHours())[wd];
  if (!shop || !h) return null;
  const start = Math.max(toMin(h.start), toMin(shop.start));
  const end = Math.min(toMin(h.end), toMin(shop.end));
  if (end <= start) return null;
  return { start, end, breakStart: h.breakStart ? toMin(h.breakStart) : null, breakEnd: h.breakEnd ? toMin(h.breakEnd) : null };
}

/** Lista de horários livres (minutos) para um serviço de `dur` minutos. */
export function freeSlots({ day, barber, settings, date, dur, nowDate = null, nowMin = 0 }) {
  const w = workHours(barber, settings, date);
  if (!w) return [];
  const step = settings.slotMin || 15;
  const busy = busyRanges(day, barber.id);
  if (w.breakStart !== null) busy.push([w.breakStart, w.breakEnd, "break"]);
  const out = [];
  for (let t = w.start; t + dur <= w.end; t += step) {
    if (nowDate && date === nowDate && t <= nowMin) continue;
    if (nowDate && date < nowDate) continue;
    if (busy.some(([b1, b2]) => overlaps(t, t + dur, b1, b2))) continue;
    out.push(t);
  }
  return out;
}

/** Conflito para um novo agendamento/bloqueio (null se livre). */
export function conflictFor(day, barberId, startMin, endMin, ignoreId = null) {
  for (const [b1, b2, kind, id] of busyRanges(day, barberId)) {
    if (id === ignoreId) continue;
    if (overlaps(startMin, endMin, b1, b2)) return kind === "block" ? "Esse horário está fechado na agenda do barbeiro." : "Esse horário acabou de ser ocupado. Escolha outro.";
  }
  return null;
}

/** Soma duração e preço avulso de uma lista de serviços. */
export function sumServices(settings, ids) {
  const list = ids.map((id) => settings.services.find((s) => s.id === id));
  if (!list.length || list.some((s) => !s)) throw new Error("Escolha o serviço.");
  return { list, dur: list.reduce((a, s) => a + s.dur, 0), price: list.reduce((a, s) => a + s.price, 0), names: list.map((s) => s.name).join(" + ") };
}
