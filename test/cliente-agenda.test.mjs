// App do cliente: agendar com regras do plano, pagar adiantado, cancelar, remarcar, crédito e devolução.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

let ipPaid = true;
globalThis.fetch = async (url, init) => {
  const u = String(url); const b = JSON.parse(init.body);
  if (u.endsWith("/links")) return new Response(JSON.stringify({ url: `https://checkout.infinitepay.io/x?lenc=${b.order_nsu}` }));
  if (u.endsWith("/payment_check")) return new Response(JSON.stringify({ success: true, paid: ipPaid, amount: 4000, paid_amount: 4000, capture_method: "pix" }));
  throw new Error("rede " + u);
};

function client(hoje = "2026-12-09", agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  f.hoje = hoje; f.agora = agora;
  return f;
}

async function setup() {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const mk = async (name, phone, plan, method = "pix") => {
    const r = await dono("POST", "/admin/clients", { name, phone, plan, method, startCycle: "2026-12" });
    const id = r.data.client.id;
    if (plan !== "nenhum") await dono("POST", `/admin/clients/${id}/payments`, { cycle: "2026-12", method: "pix" });
    const tok = (await dono("POST", `/admin/clients/${id}/access`)).data.link.split("/acesso/")[1];
    const c = client();
    await c("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/01/1990" });
    return c;
  };
  return { dono, mk };
}

test("assinante: 1º da semana pelo plano, 2º avulso; extra com preço de assinante", async () => {
  const { mk } = await setup();
  const c = await mk("Carlos Souza", "21977776666", "corte");
  let r = await c("GET", "/agenda/my/quote?date=2026-12-10&services=corte,limpeza");
  assert.equal(r.data.total, 2500, "corte pelo plano + limpeza a R$25");
  assert.equal(r.data.usesPlan, true);
  r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "09:00", services: ["corte"], barberId: "any" });
  assert.equal(r.status, 201); assert.equal(r.data.appt.payment, "plano"); assert.equal(r.data.appt.status, "marcado");
  // mesma semana: avulso
  r = await c("GET", "/agenda/my/quote?date=2026-12-12&services=corte");
  assert.equal(r.data.total, 4000); assert.match(r.data.note, /já usou/);
  assert.equal((await c("POST", "/agenda/my/book", { date: "2026-12-12", start: "10:00", services: ["corte"] })).status, 400, "precisa escolher a forma");
  r = await c("POST", "/agenda/my/book", { date: "2026-12-12", start: "10:00", services: ["corte"], payment: "dinheiro", troco: "50" });
  assert.equal(r.data.appt.payment, "dinheiro"); assert.equal(r.data.appt.troco, "50");
  // semana seguinte (domingo 13 em diante) volta a ter plano
  r = await c("GET", "/agenda/my/quote?date=2026-12-14&services=corte");
  assert.equal(r.data.total, 0);
  // combo não está no plano corte
  r = await c("GET", "/agenda/my/quote?date=2026-12-14&services=combo");
  assert.equal(r.data.total, 6000);
});

test("cancelar a tempo devolve o corte da semana; em cima da hora perde", async () => {
  const { mk } = await setup();
  const c = await mk("Carlos Souza", "21977776666", "completo");
  let r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "15:00", services: ["combo"] });
  const a = r.data.appt;
  r = await c("POST", `/agenda/my/cancel/2026-12-10/${a.id}`, {});
  assert.equal(r.data.late, false);
  assert.equal((await c("GET", "/agenda/my/quote?date=2026-12-11&services=combo")).data.total, 0, "corte da semana voltou");
  r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "15:00", services: ["combo"] });
  c.hoje = "2026-12-10"; c.agora = "14:00";
  r = await c("POST", `/agenda/my/cancel/2026-12-10/${r.data.appt.id}`, {});
  assert.equal(r.data.late, true);
  assert.equal((await c("GET", "/agenda/my/quote?date=2026-12-11&services=combo")).data.total, 6000, "perdeu o corte da semana");
});

test("avulso com Pix antecipado: segura 15 min, webhook confirma, cancelar a tempo vira crédito ou devolução", async () => {
  const { dono, mk } = await setup();
  await dono("PUT", "/admin/agenda-settings", { firstCut: { on: false, price: 2000 } }); // 1º corte R$20 tem teste próprio
  const c = await mk("Pedro Avulso", "21955554444", "nenhum");
  let r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "11:00", services: ["corte"], payment: "pix" });
  assert.equal(r.data.appt.status, "aguardando_pagamento"); assert.match(r.data.payUrl, /infinitepay/);
  const a = r.data.appt;
  // outro cliente não pega o horário enquanto está guardado
  const c2 = await mk("Outro", "21944443333", "nenhum");
  assert.equal((await c2("POST", "/agenda/my/book", { date: "2026-12-10", start: "11:00", services: ["corte"], payment: "dinheiro" })).status, 409);
  // webhook
  const nsu = r.data.payUrl.split("lenc=")[1];
  r = await handleApi(new Request("https://t.local/api/webhook/infinitepay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order_nsu: nsu, transaction_nsu: "tx1", invoice_slug: "s1" }) }));
  assert.equal((await r.json()).recorded, true);
  r = await c("GET", "/agenda/my");
  assert.equal(r.data.upcoming[0].status, "marcado"); assert.equal(r.data.upcoming[0].paid, true);
  // mensalidade não foi afetada
  assert.equal((await dono("GET", "/admin/overview")).data.summary.recebidoApp, 0);
  // cancela a tempo -> crédito
  r = await c("POST", `/agenda/my/cancel/2026-12-10/${a.id}`, { refund: "credito" });
  assert.equal(r.data.credit, 4000);
  // usa o crédito no próximo
  r = await c("POST", "/agenda/my/book", { date: "2026-12-11", start: "11:00", services: ["corte"], useCredit: true });
  assert.equal(r.status, 201); assert.equal(r.data.appt.toPay, 0); assert.equal(r.data.appt.creditUsed, 4000);
  assert.equal((await c("GET", "/agenda/my")).data.credit, 0);
  // cancela a tempo: crédito volta
  r = await c("POST", `/agenda/my/cancel/2026-12-11/${r.data.appt.id}`, {});
  assert.equal(r.data.credit, 4000);
  // devolução em dinheiro vira aviso para o dono
  r = await c("POST", "/agenda/my/book", { date: "2026-12-11", start: "14:00", services: ["corte"], payment: "pix" });
  const nsu2 = r.data.payUrl.split("lenc=")[1];
  await handleApi(new Request("https://t.local/api/webhook/infinitepay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order_nsu: nsu2, transaction_nsu: "tx2", invoice_slug: "s2" }) }));
  r = await c("POST", `/agenda/my/cancel/2026-12-11/${r.data.appt.id}`, { refund: "devolucao" });
  assert.equal(r.data.refund, true);
  r = await dono("GET", "/admin/overview");
  assert.equal(r.data.refunds.length, 1); assert.equal(r.data.refunds[0].amount, 4000);
  await dono("POST", `/admin/refunds/${r.data.refunds[0].key}/done`);
  assert.equal((await dono("GET", "/admin/overview")).data.refunds.length, 0);
});

test("Pix não pago a tempo libera o horário", async () => {
  const { mk } = await setup();
  const c = await mk("Pedro Avulso", "21955554444", "nenhum");
  const realNow = Date.now;
  await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "11:00", services: ["corte"], payment: "pix" });
  Date.now = () => realNow() + 16 * 60000;
  try {
    const c2 = await mk("Outro", "21944443333", "nenhum");
    assert.equal((await c2("POST", "/agenda/my/book", { date: "2026-12-10", start: "11:00", services: ["corte"], payment: "dinheiro" })).status, 201);
  } finally { Date.now = realNow; }
});

test("remarcar leva o pagamento e respeita o prazo", async () => {
  const { mk } = await setup();
  const c = await mk("Carlos Souza", "21977776666", "corte");
  let r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "09:00", services: ["corte"] });
  const old = r.data.appt;
  r = await c("POST", "/agenda/my/book", { date: "2026-12-11", start: "16:00", services: ["corte"], replaces: `2026-12-10/${old.id}` });
  assert.equal(r.status, 201); assert.equal(r.data.appt.payment, "plano", "o corte da semana passa para o novo horário");
  r = await c("GET", "/agenda/my");
  assert.equal(r.data.upcoming.length, 1); assert.equal(r.data.upcoming[0].start, "16:00");
  c.hoje = "2026-12-11"; c.agora = "15:00";
  assert.equal((await c("POST", "/agenda/my/book", { date: "2026-12-12", start: "10:00", services: ["corte"], replaces: `2026-12-11/${r.data.upcoming[0].id}` })).status, 400, "fora do prazo de 2h");
});

test("app abre em data: antes dela o cliente só marca a partir da abertura", async () => {
  const { dono, mk } = await setup();
  assert.equal((await dono("PUT", "/admin/agenda-settings", { openFrom: "2026-12-20" })).status, 200);
  const c = await mk("Ana Lima", "21955554444", "nenhum");
  let r = await c("GET", "/agenda/info");
  assert.equal(r.data.openFrom, "2026-12-20");
  assert.equal((await c("GET", "/agenda/my")).data.openFrom, "2026-12-20");
  r = await c("POST", "/agenda/my/book", { date: "2026-12-10", start: "09:00", services: ["corte"], payment: "dinheiro" });
  assert.equal(r.status, 400); assert.match(r.data.error, /abre no dia 20\/12\/2026/);
  r = await c("POST", "/agenda/my/book", { date: "2026-12-21", start: "09:00", services: ["corte"], payment: "dinheiro" });
  assert.equal(r.status, 201);
  c.hoje = "2026-12-20";
  assert.equal((await c("GET", "/agenda/info")).data.openFrom, "");
});
