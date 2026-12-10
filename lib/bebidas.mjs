// Oferta de bebida durante o atendimento.
// X minutos depois que o barbeiro toca "Iniciar atendimento", o cliente recebe uma notificação.
// Ao tocar, abre as bebidas em estoque; o pedido aparece para o barbeiro, que leva e registra a venda.
// Sem relógio exato na Netlify grátis: a oferta sai na primeira checagem depois da hora
// (agenda aberta na barbearia atualiza a cada 2 min; o app publicado também checa a cada 15 min).
import { mutate } from "./store.mjs";
import { sendPush } from "./push.mjs";
import { mediaIndex } from "./media.mjs";
import { fiadoStatus } from "./fiado.mjs";
import { getCats, catOf, offersInBooking } from "./categorias.mjs";
import { fill } from "../public/messages.js";

const first = (n) => String(n || "").split(" ")[0];
const brl = (c) => `R$ ${((c || 0) / 100).toFixed(2).replace(".", ",")}`;
export const spDate = (ms = Date.now()) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);
const ageOf = (u, date) => (u?.birthDate ? (Date.parse(date) - Date.parse(u.birthDate)) / (365.25 * 864e5) : 99);
const products = async (store) => [...((await store.get("settings/products"))?.list || [])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
/** Bebidas que podem ser oferecidas para este cliente agora. */
async function drinksFor(store, u, date) {
  const minor = ageOf(u, date) < 18;
  return (await products(store)).filter((p) => p.kind === "bebida" && p.active !== false && (p.stock === null || p.stock === undefined || p.stock > 0) && !(minor && p.alcohol));
}

let lastCheck = 0;
/** Manda as ofertas que já passaram da hora. Barato: lê só o dia de hoje. throttleMs evita checar a cada pedido. */
export async function sendDrinkOffers(store, deps, { now = Date.now(), throttleMs = 0 } = {}) {
  if (throttleMs && now - lastCheck < throttleMs) return 0;
  lastCheck = now;
  const msgs = await deps.messages(store);
  const min = Number(msgs.settings.bebidaMinutos ?? 5);
  if (!(min > 0)) return 0;
  const date = spDate(now);
  const day = await store.get(`days/${date}`); if (!day) return 0;
  let sent = 0;
  for (const a of Object.values(day.appts || {})) {
    if (a.status !== "em_atendimento" || !a.clientId || a.drinkOffer || !a.startedAt) continue;
    if (Date.parse(a.startedAt) + min * 60000 > now) continue;
    // marca primeiro: no máximo uma oferta por visita, mesmo com duas checagens ao mesmo tempo
    const mine = await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[a.id]; if (!x || x.drinkOffer) return false; x.drinkOffer = { at: new Date(now).toISOString(), sent: 0 }; return true; });
    if (!mine) continue;
    const u = await store.get(`users/${a.clientId}`);
    if (!u || u.noDrinkOffer) continue;
    if (!(await drinksFor(store, u, date)).length) continue;
    const body = fill(msgs.texts.oferta_bebida, { cliente: first(a.clientName), barbeiro: a.barberName, nome_completo: a.clientName, barbearia: deps.shopName });
    const n = await sendPush(store, a.clientId, { title: "Que tal uma bebida? 🥤", body, url: `/app/bebida/${date}/${a.id}`, tag: `bebida-${a.id}`, ttl: 1800, urgency: "high" }).catch(() => 0);
    if (n) { sent += n; await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[a.id]; if (x?.drinkOffer) x.drinkOffer.sent = n; }); }
  }
  return sent;
}

export function drinkRoutes(ctx) {
  const { json, HttpError, body, requireUser, saveUser } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  return async function route(req, store, seg, M) {
    if (seg[0] !== "drink") return null;
    const me = await requireUser(req, store);
    // cliente liga/desliga a oferta
    if (seg[1] === "pref" && M === "POST") {
      if (me.role !== "cliente") throw bad("Sem permissão.", 403);
      const b = await body(req); me.noDrinkOffer = !b.on; await saveUser(store, me);
      return json({ on: !me.noDrinkOffer });
    }
    const [date, id] = [seg[1], seg[2]];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !id) throw bad("Pedido inválido.", 404);
    const day = await store.get(`days/${date}`); const a = day?.appts?.[id];
    if (!a) throw bad("Atendimento não encontrado.", 404);

    // barbeiro/dono: levou (venda registrada) ou dispensou
    if (seg[3] === "done" && M === "POST") {
      if (me.role === "cliente" || (me.role === "barbeiro" && a.barberId !== me.id)) throw bad("Sem permissão.", 403);
      const k = (await body(req).catch(() => ({})))?.kind === "prod" ? "productOrder" : "drinkOrder";
      await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[id]; if (x?.[k]) { x[k].status = "entregue"; x[k].doneAt = new Date().toISOString(); } });
      return json({ ok: true });
    }

    if (me.role !== "cliente" || a.clientId !== me.id) throw bad("Esse atendimento não é seu.", 403);
    // produto escolhido no agendamento ("Quer levar algum produto?"): fica no horário, o barbeiro entrega e registra a venda
    if (seg[3] === "levar" && M === "POST") {
      if (!["marcado", "aguardando_pagamento"].includes(a.status)) throw bad("Esse horário não aceita mais pedido.");
      const b = await body(req);
      const cats = await getCats(store);
      const prods = (await products(store)).filter((p) => p.active !== false && offersInBooking(catOf(p, cats)));
      const items = (b.items || []).map((it) => {
        const p = prods.find((x) => x.id === it.id); if (!p) throw bad("Produto indisponível.", 404);
        const qty = Math.round(Number(it.qty)); if (!(qty >= 1 && qty <= 6)) throw bad("Quantidade inválida.");
        if (p.stock !== null && p.stock !== undefined && p.stock < qty) throw bad(`${p.name}: só tem ${p.stock}.`);
        return { id: p.id, name: p.name, price: p.price, qty };
      });
      const order = items.length ? { items, total: items.reduce((s, i) => s + i.price * i.qty, 0), at: new Date().toISOString(), status: "pedido" } : null;
      if (order && b.payPlan) { const fs = fiadoStatus(me, date, order.total); if (!fs.ok) throw bad(fs.reason || "Não dá para pagar junto com o plano."); order.payPlan = true; }
      await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[id]; if (!x) return; if (order) x.productOrder = order; else delete x.productOrder; });
      return json({ order }, 201);
    }
    const open = date === spDate() && ["em_atendimento", "marcado"].includes(a.status);
    if (M === "GET") {
      const idx = await mediaIndex(store);
      const drinks = (await drinksFor(store, me, date)).map((p) => ({ id: p.id, name: p.name, price: p.price, stock: p.stock ?? null, alcohol: !!p.alcohol, photo: idx[`prod-${p.id}`] || null }));
      const fs = fiadoStatus(me, date);
      return json({ open, barber: a.barberName, order: a.drinkOrder || null, drinks, on: !me.noDrinkOffer, planBill: fs.enabled ? { ok: fs.ok, room: fs.room, reason: fs.reason } : null });
    }
    if (M === "POST") {
      if (!open) throw bad("Esse atendimento já terminou. Peça direto ao barbeiro.");
      const b = await body(req);
      const list = await drinksFor(store, me, date);
      const items = (b.items || []).map((it) => {
        const p = list.find((x) => x.id === it.id); if (!p) throw bad("Bebida indisponível.", 404);
        const qty = Math.round(Number(it.qty)); if (!(qty >= 1 && qty <= 6)) throw bad("Quantidade inválida.");
        if (p.stock !== null && p.stock !== undefined && p.stock < qty) throw bad(`${p.name}: só tem ${p.stock}.`);
        return { id: p.id, name: p.name, price: p.price, qty };
      });
      if (!items.length) throw bad("Escolha uma bebida.");
      const order = { items, total: items.reduce((s, i) => s + i.price * i.qty, 0), at: new Date().toISOString(), status: "pedido" };
      if (b.payPlan) { const fs = fiadoStatus(me, date, order.total); if (!fs.ok) throw bad(fs.reason || "Não dá para pagar junto com o plano."); order.payPlan = true; }
      const ok = await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[id]; if (!x) return false; if (x.drinkOrder?.status === "pedido") return "dup"; x.drinkOrder = order; return true; });
      if (ok === "dup") throw bad("Você já pediu. O barbeiro já foi avisado.");
      const what = items.map((i) => `${i.qty}× ${i.name}`).join(", ");
      await sendPush(store, a.barberId, { title: `🥤 ${first(a.clientName)} pediu bebida`, body: `${what} (${brl(order.total)})${order.payPlan ? " · paga junto com o plano" : ""}. Leve e registre a venda no app.`, url: "/barbeiro", tag: `bebida-${id}`, ttl: 1800, urgency: "high" }).catch(() => 0);
      return json({ order }, 201);
    }
    return null;
  };
}
