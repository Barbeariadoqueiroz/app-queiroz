// Fluxo completo com banco em memória e InfinitePay simulada.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

const BASE = "https://teste.local";
const ipCalls = [];
let ipPaid = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://api.checkout.infinitepay.io")) {
    const b = JSON.parse(init.body);
    ipCalls.push({ url: u, body: b });
    if (u.endsWith("/links")) return new Response(JSON.stringify({ url: `https://checkout.infinitepay.io/filipequeiroz01?lenc=${b.order_nsu}` }), { status: 200 });
    if (u.endsWith("/payment_check")) return new Response(JSON.stringify({ success: true, paid: ipPaid, amount: 10000, paid_amount: 10000, capture_method: "pix" }), { status: 200 });
  }
  return realFetch(url, init);
};

function client() {
  let cookie = "";
  return async (method, path, body, hoje = "2026-12-04") => {
    const res = await handleApi(new Request(BASE + "/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": hoje },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}

test("plano pago junto com outro cliente (pai paga o do filho maior)", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe", phone: "(21) 96436-8195", pin: "123456" });
  await dono("POST", "/admin/import", { text: "Nome;Celular;Plano;Forma\nFabio Pai;21 99999-1111;Corte;Pix\nGuilherme Filho;21 98888-2222;Corte;Pix\nCarla Cartao;21 97777-3333;Corte;Cartão" });
  let r = await dono("GET", "/admin/overview");
  const pai = r.data.clients.find((c) => c.name === "Fabio Pai");
  const filho = r.data.clients.find((c) => c.name === "Guilherme Filho");
  const carla = r.data.clients.find((c) => c.name === "Carla Cartao");
  // não pode ligar a quem já é pago por outro
  r = await dono("PUT", `/admin/clients/${filho.id}`, { name: filho.name, phone: "21988882222", plan: "corte", method: "pix", payerId: pai.id });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await dono("PUT", `/admin/clients/${pai.id}`, { name: pai.name, phone: "21999991111", plan: "corte", method: "pix", payerId: filho.id });
  assert.equal(r.status, 400);
  r = await dono("GET", "/admin/overview");
  assert.equal(r.data.clients.find((c) => c.id === filho.id).payerName, "Fabio Pai");

  // pai entra e vê o total dos dois
  r = await dono("POST", `/admin/clients/${pai.id}/access`);
  const tk = r.data.link.split("/acesso/")[1];
  const cli = client();
  await cli("POST", `/access/${tk}`, { pin: "4321", birthDate: "15/03/1980" });
  r = await cli("GET", "/me", null, "2026-12-09");
  assert.equal(r.data.paidTogether.length, 1);
  assert.equal(r.data.payTotal, 20000, JSON.stringify(r.data.status));
  // o Pix do pai leva o plano do filho
  r = await cli("POST", "/pay", null, "2026-12-09");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const link = ipCalls.at(-1).body;
  assert.equal(link.items.reduce((a, i) => a + i.price * (i.quantity || 1), 0), 20000);

  // filho vê "pago junto" e não tem botão de pagar
  r = await dono("POST", `/admin/clients/${filho.id}/access`);
  const tk2 = r.data.link.split("/acesso/")[1];
  const f = client();
  await f("POST", `/access/${tk2}`, { pin: "5432", birthDate: "15/03/2004" });
  r = await f("GET", "/me", null, "2026-12-09");
  assert.equal(r.data.payerName, "Fabio Pai");
  assert.equal(r.data.payTotal, 0);
  assert.equal((await f("POST", "/pay", null, "2026-12-09")).status, 400);

  // cartão: o filho segue o pai e não entra na conferência
  r = await dono("PUT", `/admin/clients/${filho.id}`, { name: filho.name, phone: "21988882222", plan: "corte", method: "pix", payerId: carla.id });
  assert.equal(r.status, 200);
  r = await dono("GET", "/admin/cartoes", null, "2026-12-10");
  const ids = (r.data.clients || []).map((x) => x.id);
  assert.ok(ids.includes(carla.id)); assert.ok(!ids.includes(filho.id));
  r = await dono("GET", "/admin/overview");
  assert.equal(r.data.clients.find((c) => c.id === filho.id).method, "cartao");
});

test("plano de dias: dono configura; config mostra; staff não marca pelo plano fora do dia", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe", phone: "(21) 96436-8195", pin: "123456" });
  let r = await dono("GET", "/admin/plano-dias"); assert.equal(r.data.enabled, false);
  r = await dono("PUT", "/admin/plano-dias", { enabled: true, days: [1, 2, 3], corte: "85,00", completo: "105" });
  assert.equal(r.status, 200); assert.equal(r.data.corte, 8500); assert.equal(r.data.completo, 10500);
  r = await dono("GET", "/config"); const p = r.data.plans.find((x) => x.id === "corte_dias");
  assert.equal(p.offered, true); assert.equal(p.price, 8500);
  r = await dono("POST", "/admin/clients", { name: "Novo Cliente", phone: "21977776666", plan: "corte_dias", method: "pix" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.client.id;
  const bb = await dono("POST", "/admin/team", { name: "João Pedro", phone: "21988887777" });
  r = await dono("POST", "/agenda/appts", { barberId: bb.data.barber?.id || bb.data.user?.id || bb.data.member?.id, date: "2026-12-18", start: "10:00", services: ["corte"], clientId: id, payment: "plano" }, "2026-12-15");
  assert.equal(r.status, 400); assert.match(r.data.error, /seg a qua/);
  r = await dono("PUT", "/admin/plano-dias", { enabled: false });
  r = await dono("GET", "/config"); assert.equal(r.data.plans.find((x) => x.id === "corte_dias").offered, false);
});
