// Login à prova de tentativas em massa, código de 6 números da equipe, backup e gravações simultâneas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";

process.env.INFINITEPAY_HANDLE = "filipequeiroz01";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore, mergeUser, backupDb } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");
const { runBackup, restore } = await import("../lib/backup.mjs");

const BASE = "https://teste.local";
globalThis.fetch = async (url, init) => {
  const u = String(url); const b = JSON.parse(init.body);
  if (u.endsWith("/links")) return new Response(JSON.stringify({ url: `https://checkout.infinitepay.io/x?lenc=${b.order_nsu}` }));
  if (u.endsWith("/payment_check")) { await new Promise((r) => setTimeout(r, 5)); return new Response(JSON.stringify({ success: true, paid: true, amount: 10000, paid_amount: 10000, capture_method: "pix" })); }
  throw new Error("fetch inesperado " + u);
};

function client(ip = "1.1.1.1") {
  let cookie = "";
  const f = async (method, path, body, hoje = "2026-12-04") => {
    const res = await handleApi(new Request(BASE + "/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": hoje, "x-nf-client-connection-ip": ip },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    const ct = res.headers.get("content-type") || "";
    return { status: res.status, data: ct.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return f;
}

async function setup() {
  const store = _useMemoryStore();
  const dono = client();
  assert.equal((await dono("POST", "/access/setup-123", { name: "Filipe", phone: "21964368195", pin: "1234" })).status, 400, "dono precisa de 6 números");
  assert.equal((await dono("POST", "/access/setup-123", { name: "Filipe", phone: "21964368195", pin: "123456" })).status, 200);
  return { store, dono };
}

test("muitas tentativas ao mesmo tempo não furam a trava do login", async () => {
  await setup();
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => client(`9.9.9.${i}`)("POST", "/login", { phone: "21964368195", pin: String(100000 + i) })));
  const wrong = results.filter((r) => r.status === 401).length;
  assert.ok(wrong <= 5, `no máximo 5 tentativas conferidas, foram ${wrong}`);
  assert.ok(results.every((r) => r.status === 401 || r.status === 429));
  // travado: nem o código certo entra agora
  assert.equal((await client("8.8.8.8")("POST", "/login", { phone: "21964368195", pin: "123456" })).status, 429);
});

test("mesmo IP testando vários celulares é barrado", async () => {
  await setup();
  const atk = client("6.6.6.6");
  let last;
  for (let i = 0; i < 25; i++) last = await atk("POST", "/login", { phone: `2198888${String(1000 + i)}`, pin: "1111" });
  assert.equal(last.status, 429);
  // outro IP continua entrando normalmente
  assert.equal((await client("7.7.7.7")("POST", "/login", { phone: "21964368195", pin: "123456" })).status, 200);
});

test("dono troca o código e vê o aviso de código curto", async () => {
  const { dono } = await setup();
  let r = await dono("GET", "/admin/overview");
  assert.equal(r.data.pinShort, false);
  assert.equal((await dono("POST", "/me/pin", { current: "000000", pin: "654321" })).status, 401);
  assert.equal((await dono("POST", "/me/pin", { current: "123456", pin: "1234" })).status, 400);
  assert.equal((await dono("POST", "/me/pin", { current: "123456", pin: "654321" })).status, 200);
  assert.equal((await dono("GET", "/admin/overview")).status, 200, "continua logado no aparelho que trocou");
  assert.equal((await client()("POST", "/login", { phone: "21964368195", pin: "654321" })).status, 200);
});

test("backup diário e download do dono", async () => {
  const { store, dono } = await setup();
  await dono("POST", "/admin/clients", { name: "João Silva", phone: "21999991111" });
  const info = await runBackup(store, "2026-12-10");
  assert.ok(info.count >= 3);
  const b = await backupDb();
  assert.deepEqual(await b.list("diario/"), ["diario/2026-12-10"]);
  // guarda só 30 dias
  await b.set("diario/2026-10-01", { velho: true });
  await runBackup(store, "2026-12-11");
  assert.deepEqual(await b.list("diario/"), ["diario/2026-12-10", "diario/2026-12-11"]);
  assert.equal((await dono("GET", "/admin/overview")).data.lastBackup.date, "2026-12-11");
  // download
  const r = await dono("GET", "/admin/backup");
  assert.equal(r.status, 200);
  const snap = JSON.parse(gunzipSync(r.data).toString());
  assert.ok(Object.values(snap.data).some((v) => v?.name === "João Silva"));
  // cliente não baixa
  assert.equal((await client()("GET", "/admin/backup")).status, 401);
  // restaurar num store vazio
  const fresh = _useMemoryStore();
  assert.equal(await restore(fresh, snap), snap.count);
  assert.equal((await fresh.get("meta/owner")) !== null, true);
});

test("juntar gravações: fiado lançado não some quando o cliente abre o app", () => {
  const orig = { id: "u", lastSeen: "a", credit: 10, fiado: { enabled: true, limit: 5000, balance: 0, items: [] } };
  // outro aparelho lançou R$ 15 no fiado e deu R$ 5 de crédito
  const cur = { id: "u", lastSeen: "a", credit: 15, fiado: { enabled: true, limit: 5000, balance: 1500, items: [{ what: "cerveja", total: 1500 }] } };
  // este pedido só mudou lastSeen
  const mine = { ...structuredClone(orig), lastSeen: "b", updatedAt: "t" };
  const out = mergeUser(structuredClone(cur), orig, mine);
  assert.equal(out.lastSeen, "b");
  assert.equal(out.fiado.balance, 1500);
  assert.equal(out.credit, 15);
  // dois lançamentos de fiado ao mesmo tempo somam
  const mine2 = structuredClone(orig); mine2.fiado.balance = 800; mine2.fiado.items = [{ what: "água", total: 800 }]; mine2.credit = 12;
  const out2 = mergeUser(structuredClone(cur), orig, mine2);
  assert.equal(out2.fiado.balance, 2300);
  assert.equal(out2.fiado.items.length, 2);
  assert.equal(out2.credit, 17);
});

test("pagamento confirmado pelo aviso e pela volta ao mesmo tempo dá pontos uma vez só", async () => {
  const { store, dono } = await setup();
  await dono("PUT", "/admin/points-settings", { enabled: true, plan: { corte: 100, completo: 200 }, pixOnTime: 0 });
  await dono("POST", "/admin/import", { text: "João Silva;21 99999-1111;Corte;Pix" });
  const joao = (await dono("GET", "/admin/overview")).data.clients[0];
  await dono("POST", `/admin/clients/${joao.id}/payments`, { cycle: "2026-11", method: "pix" });
  const token = (await dono("POST", `/admin/clients/${joao.id}/access`)).data.link.split("/acesso/")[1];
  const cli = client();
  assert.equal((await cli("POST", `/access/${token}`, { pin: "4321", birthDate: "15/03/1990" })).status, 200);
  const before = ((await store.get(`pts/${joao.id}`))?.entries || []).length;
  const pay = await cli("POST", "/pay", null, "2026-12-09");
  const order = new URL(pay.data.url).searchParams.get("lenc");
  const tx = { order_nsu: order, transaction_nsu: "tx-9", invoice_slug: "slug-9" };
  await Promise.all([
    client()("POST", "/webhook/infinitepay", tx, "2026-12-09"),
    cli("POST", "/pay/confirm", { order_nsu: order, transaction_nsu: "tx-9", slug: "slug-9" }, "2026-12-09"),
    client()("POST", "/webhook/infinitepay", tx, "2026-12-09"),
  ]);
  const entries = ((await store.get(`pts/${joao.id}`))?.entries || []).slice(before);
  assert.equal(entries.filter((e) => /Mensalidade/.test(e.what)).length, 1);
});
