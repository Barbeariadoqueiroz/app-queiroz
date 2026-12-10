// LGPD: menores, dependentes, apagar conta, limpeza de fotos antigas; pagamento sem InfiniteTag configurada.
import { test } from "node:test";
import assert from "node:assert/strict";

delete process.env.INFINITEPAY_HANDLE; // de propósito: sem padrão
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi, runScheduled } = await import("../lib/api.mjs");

globalThis.fetch = async (url) => { throw new Error("não deveria chamar a InfinitePay: " + url); };

function client() {
  let cookie = "";
  return async (method, path, body, hoje = "2026-12-09") => {
    const res = await handleApi(new Request("https://teste.local/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": hoje }, body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}

async function setup() {
  const store = _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe", phone: "21964368195", pin: "123456" });
  const mk = async (name, phone) => {
    const c = (await dono("POST", "/admin/clients", { name, phone, plan: "corte", startCycle: "2026-11" })).data.client;
    const tok = (await dono("POST", `/admin/clients/${c.id}/access`)).data.link.split("/acesso/")[1];
    return { id: c.id, tok };
  };
  return { store, dono, mk };
}

test("sem InfiniteTag configurada o Pix fica desligado (não cai na conta de outro)", async () => {
  const { dono, mk } = await setup();
  const j = await mk("João Silva", "21999991111");
  const cli = client();
  assert.equal((await cli("POST", `/access/${j.tok}`, { pin: "4321", birthDate: "15/03/1990" })).status, 200);
  const r = await cli("POST", "/pay");
  assert.equal(r.status, 503);
  assert.equal((await dono("GET", "/admin/overview")).data.payConfigured, false);
});

test("menores: até 11 anos não criam conta; 12 a 17 precisam do ok do responsável", async () => {
  const { store, mk } = await setup();
  const a = await mk("Criança", "21999992222");
  assert.equal((await client()("POST", `/access/${a.tok}`, { pin: "4321", birthDate: "01/01/2018" })).status, 400);
  const b = await mk("Adolescente", "21999993333");
  const c = client();
  assert.equal((await c("POST", `/access/${b.tok}`, { pin: "4321", birthDate: "01/01/2011" })).status, 400);
  assert.equal((await c("POST", `/access/${b.tok}`, { pin: "4321", birthDate: "01/01/2011", guardianOk: true })).status, 200);
  assert.ok((await store.get(`users/${b.id}`)).guardianOkAt);
});

test("cliente apaga a própria conta; pagamentos ficam sem nome", async () => {
  const { store, dono, mk } = await setup();
  const j = await mk("João Silva", "21999991111");
  const cli = client();
  await cli("POST", `/access/${j.tok}`, { pin: "4321", birthDate: "15/03/1990" });
  await dono("POST", `/admin/clients/${j.id}/payments`, { cycle: "2026-11", method: "pix" });
  await store.set("photos/p1", { data: "x", uid: j.id, at: new Date().toISOString() });
  assert.equal((await cli("POST", "/me/delete", { pin: "0000" })).status, 401);
  assert.equal((await cli("POST", "/me/delete", { pin: "4321" })).status, 200);
  const u = await store.get(`users/${j.id}`);
  assert.equal(u.name, "Cliente removido");
  assert.equal(u.phone, null);
  assert.equal(u.birthDate, undefined);
  assert.equal(await store.get("phones/5521999991111"), null);
  assert.equal(await store.get("photos/p1"), null);
  assert.equal((await store.list(`payments/2026-11/${j.id}/`)).length, 1, "pagamento fica");
  assert.equal((await cli("GET", "/me")).status, 401);
  assert.equal((await client()("POST", "/login", { phone: "21999991111", pin: "4321" })).status, 401);
  // o celular pode ser cadastrado de novo
  assert.equal((await dono("POST", "/admin/clients", { name: "João Novo", phone: "21999991111" })).status, 201);
});

test("dono apaga dados a pedido; fiado em aberto impede", async () => {
  const { store, dono, mk } = await setup();
  const j = await mk("João Silva", "21999991111");
  const u = await store.get(`users/${j.id}`); u.fiado = { enabled: true, limit: 5000, balance: 1200, items: [] }; await store.set(`users/${j.id}`, u);
  assert.equal((await dono("POST", `/admin/clients/${j.id}/erase`)).status, 409);
  u.fiado.balance = 0; await store.set(`users/${j.id}`, u);
  assert.equal((await dono("POST", `/admin/clients/${j.id}/erase`)).status, 200);
  assert.equal((await store.get(`users/${j.id}`)).name, "Cliente removido");
  assert.equal((await client()("POST", `/admin/clients/${j.id}/erase`)).status, 401);
});

test("limpeza diária: fotos de avaliação com mais de 1 ano e registros da InfinitePay com mais de 6 meses", async () => {
  const { store } = await setup();
  const now = new Date("2026-12-10T06:00:00Z"); // 03h em São Paulo
  await store.set("photos/velha", { data: "x", uid: "u", at: "2025-11-01T00:00:00.000Z" });
  await store.set("photos/nova", { data: "x", uid: "u", at: "2026-11-01T00:00:00.000Z" });
  await store.set("webhook-log/2026-01-01T00:00:00.000Z-abc", { body: {} });
  await store.set("webhook-log/2026-12-01T00:00:00.000Z-abc", { body: {} });
  await runScheduled(now);
  assert.equal(await store.get("photos/velha"), null);
  assert.ok(await store.get("photos/nova"));
  assert.deepEqual(await store.list("webhook-log/"), ["webhook-log/2026-12-01T00:00:00.000Z-abc"]);
});
