// Regras de cobrança do clube (puras, sem acesso a banco), para poder testar.
//
// Ciclo = "AAAA-MM": o mês que vence no dia 8 e vale do dia 8 até o dia 7 do mês seguinte.
// Regras combinadas com o Filipe:
//   - vence dia 8; lembretes nos dias 5 e 8
//   - dias 9 a 11: ainda agenda, com aviso e etiqueta PIX ATRASADO
//   - dia 12 em diante: plano pausado
//   - cartão (Planos e Assinaturas InfinitePay) é cobrado sozinho; o app considera pago,
//     a menos que o dono marque "cartão recusado" naquele ciclo.

export const DUE_DAY = 8;
export const PAUSE_DAY = 12;
export const REMINDER_DAY = 5;

export const PLANS = {
  corte: { id: "corte", name: "Plano Corte", price: 10000 },
  completo: { id: "completo", name: "Plano Completo", price: 12000 },
  // Plano de dias (ex.: seg a qua, mais barato, para atrair cliente novo). Vem DESLIGADO; o dono liga e ajusta em Ajustes › Plano de dias.
  // Cobre os mesmos serviços do plano "base"; fora dos dias escolhidos o corte sai como avulso.
  corte_dias: { id: "corte_dias", name: "Plano Corte (seg a qua)", price: 8500, base: "corte", promo: true, days: [1, 2, 3], offered: false, newOnly: true },
  completo_dias: { id: "completo_dias", name: "Plano Completo (seg a qua)", price: 10500, base: "completo", promo: true, days: [1, 2, 3], offered: false, newOnly: true },
};

const DAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export function daysLabel(days) {
  const d = [...new Set(days)].sort();
  if (!d.length) return "nenhum dia";
  const run = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  return run && d.length > 2 ? `${DAY_SHORT[d[0]]} a ${DAY_SHORT[d.at(-1)]}` : d.map((x) => DAY_SHORT[x]).join(", ");
}
export const defaultPlanDays = () => ({ enabled: false, days: [1, 2, 3], newOnly: true, corte: 8500, completo: 10500 });
/** Aplica a configuração do dono (settings/plano-dias) aos planos de dias. Chamado a cada requisição. */
export function applyPlanDays(s) {
  const c = { ...defaultPlanDays(), ...(s || {}) };
  for (const [id, base, label] of [["corte_dias", "corte", "Corte"], ["completo_dias", "completo", "Completo"]]) {
    Object.assign(PLANS[id], { price: c[base], days: c.days, offered: !!c.enabled, newOnly: c.newOnly !== false, name: `Plano ${label} (${daysLabel(c.days)})` });
  }
  return c;
}
/** Serviços do plano: o plano de dias cobre o mesmo que o plano base. */
export const planBase = (plan) => PLANS[plan]?.base || plan;

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function todayInSaoPaulo(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

export const ym = (y, m) => `${y}-${String(m).padStart(2, "0")}`;

export function parseCycle(c) {
  const [y, m] = c.split("-").map(Number);
  return { y, m };
}

export function addMonths(cycle, n) {
  const { y, m } = parseCycle(cycle);
  const idx = y * 12 + (m - 1) + n;
  return ym(Math.floor(idx / 12), (idx % 12) + 1);
}

export const isCycle = (c) => typeof c === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(c);

/** Ciclo em vigor na data: do dia 8 em diante é o do mês; antes, o do mês anterior. */
export function currentCycle(t) {
  return t.d >= DUE_DAY ? ym(t.y, t.m) : addMonths(ym(t.y, t.m), -1);
}

export function cycleLabel(cycle) {
  const { y, m } = parseCycle(cycle);
  return `${MONTHS[m - 1]}/${y}`;
}

export function dueDateLabel(cycle) {
  const { y, m } = parseCycle(cycle);
  return `08/${String(m).padStart(2, "0")}/${y}`;
}

/** Valor do plano para a comissão: na cortesia da casa vale o preço normal do plano. */
export function commissionPriceFor(client) {
  if (client.courtesy && PLANS[client.plan]) return PLANS[client.plan].price;
  return priceFor(client);
}

export function priceFor(client) {
  if (Number.isInteger(client.price) && client.price >= 100) return client.price;
  return PLANS[client.plan] ? PLANS[client.plan].price : 0;
}

/**
 * Situação do assinante na data `t`.
 * paidCycles: Set de ciclos com pagamento confirmado.
 * Devolve { state, label, cycle, payCycle, nextDue, canSchedule, warn }
 *   state: em_dia | a_vencer | vence_hoje | atrasado | pausado | inativo
 *   payCycle: ciclo que o cliente pode pagar agora (ou null)
 */
export const hasPlan = (client) => !!PLANS[client.plan];

/** Cancelamento no fim do mês: o plano vale até o dia 7 depois do ciclo planEndsAfter e vira avulso no dia 8. */
export const planExpired = (u, t = todayInSaoPaulo()) => !!(u && u.planEndsAfter && PLANS[u.plan] && currentCycle(t) > u.planEndsAfter);
export function expirePlan(u) {
  u.planEndedFrom = u.plan; u.plan = "nenhum"; u.planEndedAt = new Date().toISOString(); delete u.planEndsAfter;
  return u;
}
/** "07/01/2027": último dia do plano que termina depois do ciclo c. */
export function planEndLabel(c) { const { y, m } = parseCycle(addMonths(c, 1)); return `07/${String(m).padStart(2, "0")}/${y}`; }

export function clientStatus(client, paidCycles, t) {
  const cur = currentCycle(t);
  if (planExpired(client, t)) client = { ...client, plan: "nenhum" };
  if (client.active !== false && !hasPlan(client)) {
    // Cliente cadastrado sem plano (avulso): não tem mensalidade.
    return { state: "sem_plano", label: "Sem plano", cycle: cur, payCycle: null, nextDue: null, canSchedule: true, warn: null };
  }
  const thisMonth = ym(t.y, t.m);
  const start = isCycle(client.startCycle) ? client.startCycle : cur;
  const cardFailed = new Set(client.cardFailed || []);
  const isPaid = (c) =>
    c < start || client.courtesy || paidCycles.has(c) || (client.method === "cartao" && !cardFailed.has(c));

  if (client.active === false) {
    return { state: "inativo", label: "Inativo", cycle: cur, payCycle: null, nextDue: null, canSchedule: false, warn: null };
  }

  if (isPaid(cur) && client.planEndsAfter && client.planEndsAfter <= cur) {
    // Pediu para cancelar: vale até o dia 7 e não cobra o próximo mês.
    return { state: "em_dia", label: `Plano até ${planEndLabel(client.planEndsAfter).slice(0, 5)}`, cycle: cur, payCycle: null, nextDue: null, canSchedule: true,
      warn: `Seu plano foi cancelado e vale até ${planEndLabel(client.planEndsAfter)}. Depois disso os cortes são avulsos.` };
  }
  if (isPaid(cur)) {
    // Ciclo atual pago. Entre o dia 1 e o 7, o próximo (que vence dia 8 deste mês) já pode ser pago.
    if (t.d < DUE_DAY && !isPaid(thisMonth)) {
      const soon = t.d >= REMINDER_DAY;
      return {
        state: soon ? "a_vencer" : "em_dia",
        label: soon ? "Vence dia 8" : "Em dia",
        cycle: cur, payCycle: thisMonth, nextDue: thisMonth, canSchedule: true,
        warn: soon ? `Sua mensalidade de ${cycleLabel(thisMonth)} vence dia 8.` : null,
      };
    }
    const next = t.d < DUE_DAY ? addMonths(thisMonth, 1) : addMonths(cur, 1);
    return { state: "em_dia", label: "Em dia", cycle: cur, payCycle: null, nextDue: next, canSchedule: true, warn: null };
  }

  // Ciclo atual em aberto.
  if (t.d < DUE_DAY || t.d >= PAUSE_DAY) {
    return {
      state: "pausado", label: "Plano pausado", cycle: cur, payCycle: cur, nextDue: cur, canSchedule: false,
      warn: "Seu plano está pausado por falta de pagamento. Pague para voltar a agendar pelo plano.",
    };
  }
  if (t.d === DUE_DAY) {
    return {
      state: "vence_hoje", label: "Vence hoje", cycle: cur, payCycle: cur, nextDue: cur, canSchedule: true,
      warn: "Sua mensalidade vence hoje.",
    };
  }
  return {
    state: "atrasado", label: "PIX ATRASADO", cycle: cur, payCycle: cur, nextDue: cur, canSchedule: true,
    warn: `Mensalidade atrasada. No dia ${PAUSE_DAY} o plano é pausado.`,
  };
}

export function formatBRL(cents) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
