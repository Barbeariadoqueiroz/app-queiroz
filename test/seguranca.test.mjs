// Login à prova de tentativas em massa e cópia de segurança.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore, backupDb } = await import("../lib/store.mjs");
const { handleApi, runDailyBackup } = await import("../lib/api.mjs");
const { runBackup, restore } = await import("../lib/backup.mjs");
const { recepNeed } = await import("../lib/recepcao.mjs");

const DONO = "21964368195";
function client(ip = "1.1.1.1") {
  let cookie = "";
  return async (method, path, body) => {
    const res = await handleApi(new Request("https://teste.local/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": "2026-12-04", "x-nf-client-connection-ip": ip },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    const json = (res.headers.get("content-type") || "").includes("json");
    return { status: res.status, data: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
}
async function setup() {
  const store = _useMemoryStore();
  const dono = client();
  const r = await dono("POST", "/access/setup-123", { name: "Filipe", phone: DONO, pin: "1234" });
  assert.equal(r.status, 200);
  return { store, dono, recovery: r.data.recoveryCodes };
}
const login = (ip, pin, phone = DONO) => client(ip)("POST", "/login", { phone, pin });

test("muitas tentativas ao mesmo tempo não furam a trava do login", async () => {
  await setup();
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => login(`9.9.9.${i}`, String(5000 + i))));
  assert.ok(rs.every((r) => r.status === 401 || r.status === 429));
  assert.ok(rs.filter((r) => r.status === 401).length <= 5, "no máximo 5 códigos conferidos");
});

test("trava depois de 5 erros, diz o horário e solta depois de 30 minutos", async () => {
  const { store } = await setup();
  for (let i = 0; i < 5; i++) assert.equal((await login("2.2.2.2", "9999")).status, 401);
  const r = await login("3.3.3.3", "1234");
  assert.equal(r.status, 429, "travado: nem o código certo entra");
  assert.match(r.data.error, /a partir de \d{2}\/\d{2},? \d{2}:\d{2}/);
  // 31 minutos depois
  const key = `attempts/55${DONO}`, a = await store.get(key);
  await store.set(key, { fails: a.fails.map((t) => t - 31 * 60000), lockedUntil: a.lockedUntil - 31 * 60000 });
  assert.equal((await login("3.3.3.3", "1234")).status, 200);
  assert.equal(await store.get(key), null, "acertou: zera a contagem");
});

test("20 erros em 24 h travam o celular mesmo devagar", async () => {
  const { store } = await setup();
  const key = `attempts/55${DONO}`;
  await store.set(key, { fails: Array.from({ length: 20 }, (_, i) => Date.now() - (i + 1) * 3600e3) });
  assert.equal((await login("3.3.3.3", "1234")).status, 429);
});

test("mesma rede testando vários celulares é barrada; as outras entram; quem acerta não gasta a cota", async () => {
  await setup();
  for (let i = 0; i < 40; i++) assert.equal((await login("4.4.4.4", "1234")).status, 200, "wi-fi da barbearia: acertos não contam");
  let last;
  for (let i = 0; i < 31; i++) last = await login("6.6.6.6", "1111", `2198888${1000 + i}`);
  assert.equal(last.status, 429);
  assert.equal((await login("7.7.7.7", "1234")).status, 200);
});

test("trava antiga (formato anterior) continua valendo", async () => {
  const { store } = await setup();
  await store.set(`attempts/55${DONO}`, { count: 0, lockedUntil: Date.now() + 600000 });
  assert.equal((await login("3.3.3.3", "1234")).status, 429);
  await store.set(`attempts/55${DONO}`, { count: 3 });
  assert.equal((await login("3.3.3.3", "1234")).status, 200);
});

test("código de recuperação e troca de código usam a mesma trava", async () => {
  const { dono, recovery } = await setup();
  assert.equal((await dono("POST", "/me/pin", { current: "0000", pin: "4321" })).status, 401);
  assert.equal((await dono("POST", "/me/pin", { current: "1234", pin: "4321" })).status, 200);
  const c = client("5.5.5.5");
  for (let i = 0; i < 5; i++) assert.equal((await c("POST", "/forgot/owner", { phone: DONO, code: "ZZZZ-9999", pin: "5678" })).status, 401);
  assert.equal((await c("POST", "/forgot/owner", { phone: DONO, code: recovery[0], pin: "5678" })).status, 429);
});

test("backup diário: guarda 30 dias e aparece no painel", async () => {
  const { store, dono } = await setup();
  await store.set("cutphotos/a", { data: "foto" });
  await runDailyBackup(new Date("2026-12-10T06:00:00Z"));
  const b = await backupDb();
  await b.set("diario/2026-10-01", { velho: true });
  await runBackup(store, "2026-12-11");
  assert.deepEqual(await b.list("diario/"), ["diario/2026-12-10", "diario/2026-12-11"]);
  const snap = await b.get("diario/2026-12-11");
  assert.ok(!Object.keys(snap.data).some((k) => /^(cutphotos|attempts)/.test(k)));
  assert.equal((await dono("GET", "/admin/overview")).data.lastBackup.date, "2026-12-11");
});

test("backup não grava cópia vazia por cima das boas", async () => {
  const store = _useMemoryStore();
  await assert.rejects(runBackup(store, "2026-12-11"));
  assert.deepEqual(await (await backupDb()).list("diario/"), []);
});

test("só o dono baixa a cópia, e ela restaura tudo", async () => {
  const { dono } = await setup();
  await dono("POST", "/admin/clients", { name: "João Silva", phone: "21999991111" });
  assert.equal((await client()("GET", "/admin/backup")).status, 401);
  assert.equal(recepNeed(["admin", "backup"], "GET"), "never", "recepção não baixa");
  const r = await dono("GET", "/admin/backup");
  assert.equal(r.status, 200);
  const snap = JSON.parse(gunzipSync(r.data).toString());
  const fresh = _useMemoryStore();
  assert.equal(await restore(fresh, snap), snap.count);
  assert.equal((await login("3.3.3.3", "1234")).status, 200, "dono entra no banco restaurado");
  assert.ok((await fresh.list("users/")).length === 2);
});
