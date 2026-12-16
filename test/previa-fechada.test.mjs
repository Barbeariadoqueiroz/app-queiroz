// Prévia fechada depois de publicar: ninguém marca nem paga; o dono só consulta; todos veem "O app mudou de endereço".
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

function client(host = "https://deploy-preview-1--app.netlify.app") {
  let cookie = "";
  return async (method, path, body) => {
    const res = await handleApi(new Request(host + "/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": "2026-12-28" }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}

test("prévia fechada: bloqueia agendar e pagar, dono só consulta, config avisa", async () => {
  const st = _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const ana = (await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21911112222" })).data.client;
  const tok = (await dono("POST", `/admin/clients/${ana.id}/access`)).data.link.split("/acesso/")[1];
  const cl = client(); await cl("POST", `/access/${tok}`, { pin: "1234", birthDate: "10/05/1990", acceptTerms: true });
  await st.set("settings/preview-closed", { at: "x", url: "https://app-barbeariadoqueiroz.netlify.app/app" });
  let r = await cl("GET", "/me");
  assert.equal(r.status, 410); assert.equal(r.data.moved, "https://app-barbeariadoqueiroz.netlify.app/app");
  r = await cl("POST", "/agenda/my/book", { date: "2027-01-04", start: "10:00", services: ["corte"], payment: "dinheiro" });
  assert.equal(r.status, 410);
  r = await client()("GET", "/config");
  assert.equal(r.status, 200); assert.equal(r.data.moved, "https://app-barbeariadoqueiroz.netlify.app/app");
  assert.equal((await dono("GET", "/admin/overview")).status, 200, "dono ainda consulta");
  assert.equal((await dono("POST", "/admin/clients", { name: "Novo Cliente", phone: "21922223333" })).status, 410, "mas não grava");
  // no app oficial (sem "--" no endereço) nada muda
  assert.notEqual((await client("https://app-barbeariadoqueiroz.netlify.app")("GET", "/config")).status, 410);
});
