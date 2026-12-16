// Encaixe/registro pela equipe com "Plano": mesma regra do app do cliente (só o que o plano cobre, 1 por semana, plano em dia).
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

function client(hoje, agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  f.hoje = hoje; f.agora = agora; return f;
}

test("encaixe pelo plano: só cobre o que o plano cobre, 1 por semana, e conta para o cliente", async () => {
  _useMemoryStore();
  const dono = client("2026-12-14");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const carlos = (await dono("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666", plan: "corte", startCycle: "2026-12" })).data.client;
  await dono("POST", `/admin/clients/${carlos.id}/payments`, { cycle: "2026-12" });
  // Combo + limpeza para plano Corte: não sai de graça (combo inteiro avulso, limpeza com preço de assinante)
  let r = await dono("GET", `/agenda/quote?date=2026-12-15&clientId=${carlos.id}&services=combo,limpeza`);
  assert.ok(r.data.total > 0);
  r = await dono("POST", "/agenda/appts", { date: "2026-12-15", start: "10:00", clientId: carlos.id, services: ["combo", "limpeza"], payment: "plano" });
  assert.equal(r.status, 201); assert.ok(r.data.appt.price > 0); assert.notEqual(r.data.appt.payment, "plano");
  // Corte + barba: corte pelo plano, barba cobrada
  r = await dono("POST", "/agenda/appts", { date: "2026-12-16", start: "10:00", clientId: carlos.id, services: ["corte", "barba"], payment: "plano" });
  assert.equal(r.status, 201); assert.equal(r.data.appt.usesPlan, true); assert.ok(r.data.appt.price > 0);
  // 2º corte na mesma semana: avulso
  r = await dono("POST", "/agenda/appts", { date: "2026-12-17", start: "10:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  assert.equal(r.data.appt.price, 4000); assert.equal(r.data.appt.payment, "dinheiro"); assert.match(r.data.note, /já usou/);
  // e o cliente não consegue mais um corte grátis pelo app nessa semana
  const tok = (await dono("POST", `/admin/clients/${carlos.id}/access`)).data.link.split("/acesso/")[1];
  const cl = client("2026-12-14"); await cl("POST", `/access/${tok}`, { pin: "1234", birthDate: "10/05/1990", acceptTerms: true });
  r = await cl("GET", "/agenda/my/quote?date=2026-12-18&services=corte");
  assert.equal(r.data.usesPlan, false); assert.equal(r.data.total, 4000);
  // semana nova: plano volta a cobrir
  r = await dono("POST", "/agenda/appts", { date: "2026-12-21", start: "10:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  assert.equal(r.data.appt.price, 0); assert.equal(r.data.appt.payment, "plano");
  // plano pausado (dia 12+ sem pagar janeiro): avulso
  dono.hoje = "2027-01-12";
  r = await dono("POST", "/agenda/appts", { date: "2027-01-13", start: "10:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  assert.equal(r.data.appt.price, 4000); assert.notEqual(r.data.appt.payment, "plano");
});

test("feriado: barbearia fechada o dia inteiro, cliente não marca e o dono vê quem já estava marcado", async () => {
  _useMemoryStore();
  const dono = client("2026-12-20");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const ana = (await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21911112222" })).data.client;
  await dono("POST", "/agenda/appts", { date: "2026-12-24", start: "10:00", clientId: ana.id, services: ["corte"], payment: "dinheiro" });
  let r = await dono("PUT", "/admin/agenda-settings", { closedDays: { "2026-12-24": "Véspera", "2026-12-25": "Natal" } });
  assert.equal(r.status, 200); assert.equal(r.data.onClosed.length, 1); assert.equal(r.data.onClosed[0].clientName, "Ana Lima");
  r = await dono("GET", "/agenda/slots?date=2026-12-25&services=corte");
  assert.ok(r.data.barbers.every((b) => !b.slots.length));
  const tok = (await dono("POST", `/admin/clients/${ana.id}/access`)).data.link.split("/acesso/")[1];
  const cl = client("2026-12-20"); await cl("POST", `/access/${tok}`, { pin: "1234", birthDate: "10/05/1990", acceptTerms: true });
  r = await cl("POST", "/agenda/my/book", { date: "2026-12-25", start: "10:00", services: ["corte"], payment: "dinheiro" });
  assert.equal(r.status, 400); assert.match(r.data.error, /fechada/);
  // salvar de novo não repete o aviso
  r = await dono("PUT", "/admin/agenda-settings", { closedDays: { "2026-12-24": "Véspera", "2026-12-25": "Natal" } });
  assert.equal(r.data.onClosed.length, 0);
});
