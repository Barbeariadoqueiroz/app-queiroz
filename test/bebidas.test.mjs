import test from "node:test";
import assert from "node:assert/strict";
import { _useMemoryStore } from "../lib/store.mjs";
import { sendDrinkOffers, spDate } from "../lib/bebidas.mjs";

const deps = (min) => ({ shopName: "Barbearia", messages: async () => ({ settings: { bebidaMinutos: min }, texts: { oferta_bebida: "Oi {cliente}" } }) });

test("oferta de bebida: só depois dos X minutos e 1 vez por visita", async () => {
  const store = _useMemoryStore();
  const now = Date.parse("2026-12-09T15:00:00Z"); const date = spDate(now);
  await store.set("settings/products", { list: [{ id: "p1", name: "Coca", kind: "bebida", price: 600, stock: 5, active: true }] });
  await store.set("users/c1", { id: "c1", role: "cliente", name: "Jorge" });
  await store.set(`days/${date}`, { appts: { a1: { id: "a1", status: "em_atendimento", clientId: "c1", clientName: "Jorge", barberName: "João", startedAt: new Date(now - 3 * 60000).toISOString() } }, blocks: {} });
  await sendDrinkOffers(store, deps(5), { now });
  assert.equal((await store.get(`days/${date}`)).appts.a1.drinkOffer, undefined, "antes dos 5 min não oferece");
  await sendDrinkOffers(store, deps(5), { now: now + 3 * 60000 });
  const first = (await store.get(`days/${date}`)).appts.a1.drinkOffer;
  assert.ok(first, "depois dos 5 min marca a oferta");
  await sendDrinkOffers(store, deps(5), { now: now + 6 * 60000 });
  assert.equal((await store.get(`days/${date}`)).appts.a1.drinkOffer.at, first.at, "não repete");
});

test("oferta de bebida: 0 minutos desliga", async () => {
  const store = _useMemoryStore();
  const now = Date.parse("2026-12-09T15:00:00Z"); const date = spDate(now);
  await store.set(`days/${date}`, { appts: { a1: { id: "a1", status: "em_atendimento", clientId: "c1", startedAt: new Date(now - 30 * 60000).toISOString() } }, blocks: {} });
  await sendDrinkOffers(store, deps(0), { now });
  assert.equal((await store.get(`days/${date}`)).appts.a1.drinkOffer, undefined);
});
