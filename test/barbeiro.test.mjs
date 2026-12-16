// Comissão (avulso, plano ÷4 e ÷5, produto), vendas com fiado, transferência, trocar serviço, metas, vales e acerto.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

function client(hoje = "2026-12-09", agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  f.hoje = hoje; f.agora = agora; return f;
}

test("barbeiro: comissão, vendas, transferência, trocar serviço, acerto", async () => {
  _useMemoryStore();
  const dono = client("2027-01-07", "20:00");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const jp = (await dono("POST", "/admin/team", { name: "João Pedro", phone: "21988887777" })).data.barber;
  const tok = (await dono("POST", `/admin/team/${jp.id}/access`)).data.link.split("/acesso/")[1];
  const bar = client("2027-01-07", "20:00"); await bar("POST", `/access/${tok}`, { pin: "5555" });
  const carlos = (await dono("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666", plan: "corte", startCycle: "2026-12" })).data.client;
  const ana = (await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21911112222", plan: "corte", startCycle: "2026-12" })).data.client;
  await dono("POST", `/admin/clients/${carlos.id}/payments`, { cycle: "2026-12" });
  await dono("POST", `/admin/clients/${ana.id}/payments`, { cycle: "2026-12" });
  // Carlos veio 5 vezes no mês do plano (8/12 a 7/1) com o João: ÷5 = R$20 -> comissão R$10 cada
  for (const d of ["2026-12-09", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"]) {
    const r = await bar("POST", "/agenda/appts", { date: d, start: "10:00", clientId: carlos.id, services: ["corte"], payment: "plano", done: true });
    assert.equal(r.status, 201);
  }
  // Ana veio 2 vezes: ÷4 = R$25 -> R$12,50 cada (uma com o João, uma com o Filipe)
  await bar("POST", "/agenda/appts", { date: "2026-12-10", start: "11:00", clientId: ana.id, services: ["corte"], payment: "plano", done: true });
  await dono("POST", "/agenda/appts", { date: "2026-12-17", start: "11:00", clientId: ana.id, services: ["corte"], payment: "plano", done: true });
  // avulso R$ 40 -> R$ 20
  await bar("POST", "/agenda/appts", { date: "2026-12-11", start: "15:00", clientName: "Fulano", services: ["corte"], payment: "dinheiro", done: true });
  // produto: pomada R$25 com comissão fixa R$5
  await dono("PUT", "/admin/products", { products: [{ id: "pomada", name: "Pomada", kind: "produto", price: 2500, cost: 799, extraCost: 130, commission: { type: "fixo", value: 500 }, stock: 3 }, { id: "cerveja", name: "Cerveja", kind: "bebida", price: 1200, cost: 500, alcohol: true, commission: { type: "pct", value: 0 }, stock: null }] });
  bar.hoje = "2026-12-20";
  let r = await bar("POST", "/staff/sales", { items: [{ id: "pomada", qty: 2 }], buyerId: carlos.id, pay: "agora", method: "pix" });
  assert.equal(r.status, 201); assert.equal(r.data.sale.total, 5000);
  assert.equal((await bar("POST", "/staff/sales", { items: [{ id: "pomada", qty: 2 }], pay: "agora" })).status, 400, "estoque acabou (sobrou 1)");
  // fiado: só com o dono liberando
  assert.equal((await bar("POST", "/staff/sales", { items: [{ id: "cerveja", qty: 1 }], buyerId: carlos.id, pay: "fiado" })).status, 400);
  await dono("PUT", `/admin/fiado/${carlos.id}`, { enabled: true, limit: 3000 });
  assert.equal((await bar("POST", "/staff/sales", { items: [{ id: "cerveja", qty: 2 }], buyerId: carlos.id, pay: "fiado" })).status, 201);
  assert.equal((await bar("POST", "/staff/sales", { items: [{ id: "cerveja", qty: 1 }], buyerId: carlos.id, pay: "fiado" })).status, 400, "passa do limite de R$30");
  assert.equal((await bar("GET", `/staff/fiado/${carlos.id}`)).data.balance, 2400);
  // comissão do João no mês do plano
  bar.hoje = "2027-01-07";
  r = await bar("GET", "/staff/commission");
  assert.equal(r.data.totals.plano, 5 * 1000 + 1250);
  assert.equal(r.data.totals.avulso, 2000);
  assert.equal(r.data.totals.produto, 1000);
  assert.equal(r.data.goal.done, 7); assert.equal(r.data.goal.missing, 73); assert.equal(r.data.goal.avg, undefined, "barbeiro não vê a nota");
  // o dono vê a do Filipe separada: Ana ÷4
  r = await dono("GET", `/staff/commission?barber=${(await dono("GET", "/me")).data.user.id}`);
  assert.equal(r.data.totals.plano, 1250);
  // acerto: simula, paga com vale descontado, e avisa se pagar o mesmo período de novo
  await dono("POST", "/admin/vales", { barberId: jp.id, amount: 5000, note: "adiantamento" });
  r = await dono("GET", `/admin/payouts/preview?barber=${jp.id}&from=2026-12-08&to=2027-01-07`);
  assert.equal(r.data.totals.chosen, 6250 + 2000 + 1000); assert.equal(r.data.vales.length, 1); assert.equal(r.data.overlap.length, 0);
  r = await dono("POST", "/admin/payouts", { barberId: jp.id, from: "2026-12-08", to: "2027-01-07", valeIds: [r.data.vales[0].id], bonus: 1500, method: "pix" });
  assert.equal(r.data.payout.total, 9250 + 1500 - 5000);
  r = await dono("GET", `/admin/payouts/preview?barber=${jp.id}&from=2026-12-20&to=2026-12-31`);
  assert.equal(r.data.overlap.length, 1, "aviso de período já pago"); assert.equal(r.data.vales.length, 0);
  r = await bar("GET", "/staff/payouts");
  assert.equal(r.data.payouts[0].total, 5750);
  // transferência: João pede para o Filipe, Filipe aceita
  bar.hoje = dono.hoje = "2027-01-08"; bar.agora = dono.agora = "08:00";
  const ap = (await bar("POST", "/agenda/appts", { date: "2027-01-09", start: "09:00", clientName: "Beto", services: ["corte"], payment: "dinheiro" })).data.appt;
  r = await bar("POST", `/staff/transfer/2027-01-09/${ap.id}`, { to: (await dono("GET", "/me")).data.user.id });
  assert.equal(r.data.appt.transfer.status, "pendente");
  r = await dono("GET", "/staff/transfers"); assert.equal(r.data.transfers.length, 1);
  r = await dono("POST", `/staff/transfer-answer/2027-01-09/${ap.id}`, { accept: true });
  assert.equal(r.data.appt.barberName, "Filipe");
  // trocar serviço: corte -> corte + barba (cabe), preço sobe
  r = await dono("POST", `/staff/change-services/2027-01-09/${ap.id}`, { services: ["corte", "barba"] });
  assert.equal(r.data.appt.price, 6500); assert.equal(r.data.appt.end, "10:15");
  // PIX ATRASADO aparece para a equipe: Carlos não pagou janeiro (dia 9 a 11)
  // (semana nova: o corte de 04/01 já gastou o plano da semana de 03 a 09/01)
  dono.hoje = "2027-01-10";
  await dono("POST", "/agenda/appts", { date: "2027-01-11", start: "15:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  r = await dono("GET", "/agenda/day?date=2027-01-11");
  assert.equal(r.data.appts.find((a) => a.clientId === carlos.id).planFlag, "atrasado");
});
