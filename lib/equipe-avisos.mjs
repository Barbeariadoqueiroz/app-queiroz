// Avisos automáticos no celular do barbeiro: agenda (marcou, remarcou, cancelou, transferência),
// dinheiro (pagamento e vale) e meta perto. Nunca trava a ação principal se o aviso falhar.
import { sendPush } from "./push.mjs";

export const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");
export const brl = (c) => `R$ ${((c || 0) / 100).toFixed(2).replace(".", ",")}`;
const first = (n) => String(n || "").split(" ")[0];

export async function notifyBarber(store, uid, title, body, url = "/barbeiro", tag) {
  if (!uid) return 0;
  try { return await sendPush(store, uid, { title, body, url, tag, ttl: 3600 * 12 }); } catch (e) { console.error("aviso barbeiro", e.message); return 0; }
}

/** Cliente marcou/remarcou/cancelou com o barbeiro. kind: "marcou" | "remarcou" | "cancelou" | "pagou" */
export async function notifyAppt(store, a, kind) {
  if (!a?.barberId) return;
  const when = `${dm(a.date)} às ${a.start}`;
  const who = first(a.clientName);
  const t = { marcou: "Novo horário na sua agenda", pagou: "Novo horário na sua agenda (pago)", remarcou: "Cliente remarcou", cancelou: "Cliente cancelou" }[kind];
  const b = kind === "cancelou" ? `${who} cancelou ${when}. O horário ficou livre.` : `${who} · ${when} · ${a.serviceNames}`;
  await notifyBarber(store, a.barberId, t, b, "/barbeiro", `appt-${a.id}`);
}

/**
 * Meta do mês perto: avisa quando faltam 10, 5 ou 1 atendimento para a próxima faixa, e quando bate a faixa.
 * Nunca mostra a nota. Cada aviso sai uma vez por mês do plano (marca em goalnote/).
 */
export async function notifyGoal(store, barberId, goal) {
  if (!goal?.enabled) return;
  const marks = [];
  if (goal.next && [10, 5, 1].includes(goal.missing)) marks.push({ k: `${goal.next.n}-${goal.missing}`, t: goal.missing === 1 ? "Falta só 1 atendimento!" : `Faltam ${goal.missing} atendimentos`, b: `Faltam ${goal.missing} para o bônus de ${brl(goal.next.bonus)} da meta do mês.` });
  if (goal.reached && goal.done === goal.reached.n) marks.push({ k: `${goal.reached.n}-bateu`, t: "Meta batida! 🎉", b: `Você chegou a ${goal.reached.n} atendimentos no mês. Bônus de ${brl(goal.reached.bonus)}${goal.qualityOk ? "" : " (depende da qualidade do mês)"}.` });
  for (const m of marks) {
    const key = `goalnote/${barberId}/${goal.cycle}/${m.k}`;
    if (await store.get(key)) continue;
    await store.set(key, { at: new Date().toISOString() });
    await notifyBarber(store, barberId, m.t, m.b, "/barbeiro/comissao", `meta-${goal.cycle}`);
  }
}
