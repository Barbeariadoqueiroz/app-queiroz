// Cupom de parceiro (QR Code): dono cria, cliente novo se cadastra sozinho e o desconto entra no 1º agendamento.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.INFINITEPAY_HANDLE = "filipequeiroz01";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

globalThis.fetch = async (url) => { throw new Error("rede " + url); };

let ipN = 0;
function client(ip = `10.0.0.${++ipN}`) {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": "2026-12-14", "x-agora": "08:00", "x-nf-client-connection-ip": ip }, body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  return f;
}

async function setup() {
  const store = _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  return { store, dono };
}
const pessoa = (n) => ({ name: `Cliente Novo ${n}`, phone: `2198877${String(n).padStart(4, "0")}`, pin: "1234", birthDate: "01/01/1995", acceptTerms: true });

test("dono cria cupom de parceiro; cliente novo se cadastra pelo QR e o desconto aparece no 1º agendamento", async () => {
  const { store, dono } = await setup();
  assert.equal((await client()("POST", "/admin/promos", { partner: "Loja do João" })).status, 401, "só o dono cria");
  let r = await dono("POST", "/admin/promos", { partner: "Loja do João", code: "joao-25", kind: "valor", value: 1500, appliesTo: "svc:corte", validDays: 30, maxUses: 2, until: "2027-03-31" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.promo.code, "JOAO25");
  assert.match(r.data.promo.label, /R\$ 15,00 de desconto em Corte/);
  assert.equal((await dono("POST", "/admin/promos", { partner: "Outro", code: "JOAO25", kind: "pct", value: 10, maxUses: 5 })).status, 409, "código repetido");
  const auto = await dono("POST", "/admin/promos", { partner: "Padaria Pão Quente", kind: "pct", value: 10, maxUses: 5 });
  assert.match(auto.data.promo.code, /^PADARI[0-9A-F]{3}$/, "código gerado pelo nome");

  // a pessoa lê o QR (sem login)
  r = await client()("GET", "/promo/joao25");
  assert.equal(r.data.valid, true);
  assert.equal(r.data.partner, "Loja do João");
  assert.equal((await client()("GET", "/promo/NAOEXISTE")).data.valid, false);

  const c = client();
  assert.equal((await c("POST", "/promo/JOAO25", { ...pessoa(1), pin: "12" })).status, 400);
  r = await c("POST", "/promo/JOAO25", pessoa(1));
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.coupon.expires, "2027-01-13");
  const me = await c("GET", "/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, "cliente");
  assert.equal(me.data.user.planName, "Sem plano");

  // o desconto já vem no orçamento do 1º agendamento e é usado ao marcar
  r = await c("GET", "/agenda/my/quote?date=2026-12-15&services=corte");
  assert.equal(r.data.coupons.length, 1);
  assert.equal(r.data.coupons[0].off, 1500);
  const total = r.data.total;
  r = await c("POST", "/agenda/my/book", { date: "2026-12-15", start: "10:00", services: ["corte"], barberId: "any", payment: "dinheiro", couponId: r.data.coupons[0].id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.appt.price, total - 1500);
  assert.equal((await c("GET", "/agenda/my/quote?date=2026-12-16&services=corte")).data.coupons.length, 0, "uso único");

  // painel: quem veio e quem usou
  r = await dono("GET", "/admin/promos");
  const p = r.data.promos.find((x) => x.code === "JOAO25");
  assert.equal(p.uses, 1);
  assert.equal(p.people[0].name, "Cliente Novo 1");
  assert.equal(p.people[0].used, true);
  assert.ok((await store.list("notices/")).length >= 1, "aviso no painel do dono");
});

test("só cliente novo, limite de usos, pausa e validade", async () => {
  const { dono } = await setup();
  const id = (await dono("POST", "/admin/promos", { partner: "Bar do Zé", code: "ZE10", kind: "pct", value: 10, maxUses: 2, until: "2026-12-31" })).data.promo.id;
  // celular que já é cliente não ganha
  await dono("POST", "/admin/clients", { name: "Antigo Cliente", phone: "21999990000" });
  let r = await client()("POST", "/promo/ZE10", { ...pessoa(9), phone: "21999990000" });
  assert.equal(r.status, 409);
  // mesmo celular duas vezes
  assert.equal((await client()("POST", "/promo/ZE10", pessoa(1))).status, 201);
  assert.equal((await client()("POST", "/promo/ZE10", pessoa(1))).status, 409);
  // limite de 2
  assert.equal((await client()("POST", "/promo/ZE10", pessoa(2))).status, 201);
  r = await client()("POST", "/promo/ZE10", pessoa(3));
  assert.equal(r.status, 410);
  assert.match(r.data.error, /acabaram/);
  assert.equal((await client()("GET", "/promo/ZE10")).data.valid, false);
  // aumenta o limite, pausa e reativa
  await dono("PATCH", `/admin/promos/${id}`, { maxUses: 5, active: false });
  assert.match((await client()("GET", "/promo/ZE10")).data.reason, /pausada/);
  await dono("PATCH", `/admin/promos/${id}`, { active: true });
  assert.equal((await client()("POST", "/promo/ZE10", pessoa(3))).status, 201);
  // data final passou
  await dono("PATCH", `/admin/promos/${id}`, { until: "2026-12-13" });
  assert.match((await client()("GET", "/promo/ZE10")).data.reason, /terminou/);
  assert.equal((await dono("PATCH", "/admin/promos/naoexiste", { active: false })).status, 404);
});

test("dois cadastros ao mesmo tempo não passam do limite; trava de cadastros pela mesma rede", async () => {
  const { dono } = await setup();
  await dono("POST", "/admin/promos", { partner: "Academia", code: "ACAD", kind: "pct", value: 20, maxUses: 3 });
  const rs = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => client()("POST", "/promo/ACAD", pessoa(n))));
  assert.equal(rs.filter((r) => r.status === 201).length, 3);
  const p = (await dono("GET", "/admin/promos")).data.promos[0];
  assert.equal(p.uses, 3);
  assert.equal(p.people.length, 3);

  await dono("POST", "/admin/promos", { partner: "Mercado", code: "MERC", kind: "pct", value: 10, maxUses: 100 });
  const mesmaRede = "200.1.1.1";
  for (let n = 10; n < 15; n++) assert.equal((await client(mesmaRede)("POST", "/promo/MERC", pessoa(n))).status, 201);
  assert.equal((await client(mesmaRede)("POST", "/promo/MERC", pessoa(20))).status, 429);
});

test("menor de 12 não se cadastra; 12 a 17 precisa do ok do responsável", async () => {
  const { dono } = await setup();
  await dono("POST", "/admin/promos", { partner: "Escola", code: "ESCOLA", kind: "pct", value: 10, maxUses: 10 });
  assert.equal((await client()("POST", "/promo/ESCOLA", { ...pessoa(1), birthDate: "01/01/2018" })).status, 400);
  assert.equal((await client()("POST", "/promo/ESCOLA", { ...pessoa(1), birthDate: "01/01/2011" })).status, 400);
  assert.equal((await client()("POST", "/promo/ESCOLA", { ...pessoa(1), birthDate: "01/01/2011", guardianOk: true })).status, 201);
  // a vaga não foi gasta pelos cadastros recusados
  assert.equal((await dono("GET", "/admin/promos")).data.promos[0].uses, 1);
});
