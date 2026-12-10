// Termos, avaliação, pontos, desafio do mês e dependentes.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.INFINITEPAY_HANDLE = "filipequeiroz01";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

globalThis.fetch = async (url, init) => {
  const u = String(url); const b = JSON.parse(init.body);
  if (u.endsWith("/links")) return new Response(JSON.stringify({ url: `https://checkout.infinitepay.io/x?lenc=${b.order_nsu}`, _price: b.items[0].price }));
  if (u.endsWith("/payment_check")) return new Response(JSON.stringify({ success: true, paid: true, amount: 22000, paid_amount: 22000, capture_method: "pix" }));
  throw new Error("rede");
};

function client(hoje = "2026-12-09", agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: res.headers.get("content-type")?.includes("json") ? await res.json() : null };
  };
  f.hoje = hoje; f.agora = agora; return f;
}

test("termos: depois de publicados, 1º acesso exige aceite e versão nova pede de novo", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("PUT", "/admin/terms", { terms: "Regras do clube...", privacy: "Seus dados...", publish: true });
  const r0 = await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21911112222" });
  const tok = (await dono("POST", `/admin/clients/${r0.data.client.id}/access`)).data.link.split("/acesso/")[1];
  const c = client();
  assert.equal((await c("GET", `/access/${tok}`)).data.termsVersion, 1);
  assert.equal((await c("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/01/1990" })).status, 400);
  assert.equal((await c("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/01/1990", acceptTerms: true })).status, 200);
  assert.equal((await c("GET", "/me")).data.needsTerms, undefined);
  await dono("PUT", "/admin/terms", { publish: true });
  let r = await c("GET", "/me");
  assert.equal(r.data.needsTerms, true); assert.equal(r.data.termsUpdate, true);
  assert.equal((await c("POST", "/me/terms", { version: 1 })).status, 409);
  await c("POST", "/me/terms", { version: 2 });
  assert.equal((await c("GET", "/me")).data.needsTerms, undefined);
});

test("avaliação, pontos, resgate, indicação e dependentes", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const mk = async (name, phone, plan) => {
    const id = (await dono("POST", "/admin/clients", { name, phone, plan, startCycle: "2026-12" })).data.client.id;
    const tok = (await dono("POST", `/admin/clients/${id}/access`)).data.link.split("/acesso/")[1];
    const c = client(); await c("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/01/1990" }); c.id = id; return c;
  };
  const ana = await mk("Ana Lima", "21911112222", "nenhum");
  // atendimento avulso de R$40 finalizado -> 40 pontos
  let r = await ana("POST", "/agenda/my/book", { date: "2026-12-09", start: "09:00", services: ["corte"], payment: "dinheiro" });
  const ap = r.data.appt;
  dono.agora = "09:00"; await dono("POST", `/agenda/appts/2026-12-09/${ap.id}/start`);
  await dono("POST", `/agenda/appts/2026-12-09/${ap.id}/finish`);
  ana.agora = "10:00";
  r = await ana("GET", "/extras/home");
  assert.equal(r.data.pendingRating.id, ap.id); assert.equal(r.data.points.total, 40);
  // avalia com foto (+10)
  const foto = "data:image/jpeg;base64," + Buffer.from("fakejpeg").toString("base64");
  r = await ana("POST", "/extras/rate", { date: "2026-12-09", id: ap.id, stars: 2, tags: ["Pontualidade"], text: "Atrasou", photos: [foto] });
  assert.equal(r.data.points, 10);
  assert.equal((await ana("POST", "/extras/rate", { date: "2026-12-09", id: ap.id, stars: 5 })).status, 400, "não avalia duas vezes");
  assert.equal((await ana("GET", "/extras/home")).data.pendingRating, null);
  r = await dono("GET", "/admin/ratings");
  assert.equal(r.data.ratings[0].stars, 2); assert.equal(r.data.unseenLow, 1);
  const ph = await handleApi(new Request(`https://t.local/api/admin/photos/${r.data.ratings[0].photos[0]}`, { headers: { cookie: "" } }));
  assert.equal(ph.status, 401, "foto só com login do dono");
  assert.equal((await dono("GET", "/admin/overview")).data.lowRatings, 1);
  // barbeiro não vê avaliações
  // pontos: dono dá 500, Ana resgata produto (500), dono entrega
  await dono("POST", `/admin/points/${ana.id}`, { pts: 500, what: "Aniversário" });
  r = await ana("GET", "/extras/points");
  assert.equal(r.data.balance, 550);
  r = await ana("POST", "/extras/redeem", { rewardId: "prod20" });
  assert.match(r.data.code, /^\d{4}$/);
  assert.equal((await ana("GET", "/extras/points")).data.balance, 50);
  assert.equal((await ana("POST", "/extras/redeem", { rewardId: "corte" })).status, 400);
  r = await dono("GET", "/admin/redeem");
  await dono("POST", `/admin/redeem/${r.data.redeem[0].key}/reject`);
  assert.equal((await ana("GET", "/extras/points")).data.balance, 550, "recusado devolve os pontos");
  // indicação: Ana indica Bruno; conta quando Bruno paga o 1º mês
  const ch = await ana("GET", "/extras/challenge");
  const bruno = await mk("Bruno Reis", "21933334444", "corte");
  assert.equal((await dono("POST", `/admin/referred-by/${bruno.id}`, { code: ch.data.code })).data.referrerName, "Ana Lima");
  assert.equal((await ana("GET", "/extras/challenge")).data.myCount, 0);
  await dono("POST", `/admin/clients/${bruno.id}/payments`, { cycle: "2026-12", method: "pix" });
  r = await ana("GET", "/extras/challenge");
  assert.equal(r.data.myCount, 1); assert.equal(r.data.myPos, 1); assert.equal(r.data.myReferrals[0].name, "Bruno");
  assert.equal((await ana("GET", "/extras/points")).data.balance, 650);
  // Bruno ganhou pontos da mensalidade do plano corte (100) + Pix até dia 8? pagou dia 9 -> não
  assert.equal((await bruno("GET", "/extras/points")).data.balance, 100);
  // dependentes: dono adiciona filho com plano corte; pai paga os dois num Pix só
  r = await dono("POST", `/admin/dependents/${bruno.id}`, { name: "Lucas Reis", birthDate: "10/05/2015", plan: "corte", startCycle: "2026-12" });
  const lucas = r.data.dependents[0];
  r = await bruno("GET", "/me");
  assert.equal(r.data.dependents[0].name, "Lucas Reis"); assert.equal(r.data.dependents[0].state, "atrasado");
  r = await bruno("POST", "/pay");
  const nsu = r.data.url.split("lenc=")[1];
  await handleApi(new Request("https://t.local/api/webhook/infinitepay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order_nsu: nsu, transaction_nsu: "tx9", invoice_slug: "s9" }) }));
  r = await bruno("GET", "/me");
  assert.equal(r.data.dependents[0].state, "em_dia");
  // filho agenda pelo plano dele, mesmo o pai já tendo usado na semana
  await bruno("POST", "/agenda/my/book", { date: "2026-12-10", start: "10:00", services: ["corte"] });
  r = await bruno("GET", `/agenda/my/quote?date=2026-12-10&services=corte&dependent=${lucas.id}`);
  assert.equal(r.data.total, 0); assert.equal(r.data.who, "Lucas Reis");
  r = await bruno("POST", "/agenda/my/book", { date: "2026-12-10", start: "11:00", services: ["corte"], dependentId: lucas.id });
  assert.equal(r.data.appt.clientName, "Lucas Reis"); assert.equal(r.data.appt.payment, "plano");
  // cliente adiciona dependente sem plano
  assert.equal((await ana("POST", "/extras/dependents", { name: "Maria Lima", birthDate: "01/02/2018" })).status, 400, "precisa do consentimento do responsável");
  r = await ana("POST", "/extras/dependents", { name: "Maria Lima", birthDate: "01/02/2018", guardianOk: true });
  assert.equal(r.status, 201);
});
