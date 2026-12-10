// Prévia: pagamento de teste (nunca chama a InfinitePay).
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.INFINITEPAY_HANDLE = "filipequeiroz01";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

const HOST = "https://deploy-preview-1--app-teste.netlify.app";
function client(hoje = "2026-12-09") {
  let cookie = "";
  const f = async (method, path, body, raw = false) => {
    const res = await handleApi(new Request(HOST + "/api" + path, { method, redirect: "manual", headers: { "content-type": "application/json", cookie, "x-hoje": hoje }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    if (raw) return res;
    return { status: res.status, data: await res.json() };
  };
  return f;
}

test("prévia: Pix de teste sem InfinitePay", async () => {
  _useMemoryStore();
  let called = false; const real = globalThis.fetch; globalThis.fetch = async (...a) => { called = true; return real(...a); };
  try {
    const dono = client();
    await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
    const c = (await dono("POST", "/admin/clients", { name: "Jorge Teste", phone: "21900000002", plan: "corte", startCycle: "2026-12" })).data.client;
    const tok = (await dono("POST", `/admin/clients/${c.id}/access`)).data.link.split("/acesso/")[1];
    const cli = client();
    assert.equal((await cli("POST", `/access/${tok}`, { pin: "1111", birthDate: "15/03/1990", terms: true })).status, 200);
    const r = await cli("POST", "/pay");
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.url, /\/api\/teste-pagamento\?o=/);
    const o = new URL(r.data.url).searchParams.get("o");
    const page = await cli("GET", `/teste-pagamento?o=${o}`, null, true);
    assert.match(await page.text(), /PAGAMENTO DE TESTE/);
    const pay = await cli("GET", `/teste-pagamento/pagar?o=${o}`, null, true);
    assert.equal(pay.status, 302);
    const me = await cli("GET", "/me");
    assert.equal(me.data.status.state, "em_dia");
    assert.equal(called, false, "não chamou nada de fora");
  } finally { globalThis.fetch = real; }
});
