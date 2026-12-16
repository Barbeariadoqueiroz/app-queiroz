// "Pagar junto com o plano" (fiado): o dono libera por cliente, com limite.
// Sem pagar até o dia 11, a partir do dia 12 não deixa mais (até acertar).
export function fiadoStatus(u, date, extra = 0) {
  const f = u?.fiado || { enabled: false, limit: 0, balance: 0 };
  const day = +String(date).slice(8, 10);
  const blocked = (f.balance || 0) > 0 && day >= 12 && (!f.paidAt || f.paidAt.slice(0, 7) < String(date).slice(0, 7));
  const room = (f.limit || 0) - (f.balance || 0);
  const ok = !!f.enabled && !blocked && extra <= room;
  const reason = !f.enabled ? "A barbearia ainda não liberou pagar junto com o plano para você." : blocked ? "Acerte o que ficou do mês passado para usar de novo." : extra > room ? `Passa do seu limite (sobra ${(Math.max(0, room) / 100).toFixed(2).replace(".", ",")}).` : "";
  return { ok, enabled: !!f.enabled, blocked, balance: f.balance || 0, limit: f.limit || 0, room: Math.max(0, room), reason };
}
/** Lança um valor na conta "junto com o plano" do cliente. */
export function addToPlanBill(u, date, what, total, extra = {}) {
  u.fiado ||= { enabled: false, limit: 3000, balance: 0, items: [] };
  u.fiado.balance = (u.fiado.balance || 0) + total;
  u.fiado.items = [...(u.fiado.items || []), { date, what, total, ...extra }].slice(-30);
}
