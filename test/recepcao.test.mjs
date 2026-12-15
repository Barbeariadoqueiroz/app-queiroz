// Recepção com painel: login próprio, telas do dono com permissões, vendas no nome dele.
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

test("recepção com painel: entra, vê o que foi liberado, vende no próprio nome e não mexe nas permissões", async () => {
  _useMemoryStore();
  const dono = client("2026-12-15", "10:00");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("PUT", "/admin/products", { products: [{ id: "pomada", name: "Pomada", kind: "produto", price: 2500, cost: 799, extraCost: 0, commission: { type: "fixo", value: 500 }, stock: 5 }] });
  let r = await dono("POST", "/admin/team", { name: "Rafael Recepção", phone: "21955550000", salesOnly: true, panel: true, panelPerms: { pagar: false, lucro: false } });
  assert.equal(r.status, 201); const rec = r.data.barber;
  assert.equal(rec.panel, true); assert.equal(rec.panelPerms.pagar, false); assert.equal(rec.panelPerms.clientes, true);
  const tok = (await dono("POST", `/admin/team/${rec.id}/access`)).data.link.split("/acesso/")[1];
  const rc = client("2026-12-15", "10:00");
  assert.equal((await rc("POST", `/access/${tok}`, { pin: "123456" })).status, 400, "recepção usa 4 números");
  assert.equal((await rc("POST", `/access/${tok}`, { pin: "4321" })).status, 200);
  r = await rc("GET", "/me");
  assert.equal(r.data.user.role, "dono"); assert.equal(r.data.user.recep, true); assert.equal(r.data.user.needsNewPin, false);
  assert.equal(r.data.user.recepPerms.pagar, false);
  // liberado
  assert.equal((await rc("GET", "/admin/overview")).status, 200);
  assert.equal((await rc("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666", plan: "corte" })).status, 201);
  // bloqueado
  assert.equal((await rc("GET", "/admin/payouts/preview?barber=" + rec.id)).status, 403);
  assert.equal((await rc("GET", "/admin/metas-planos")).status, 403);
  assert.equal((await rc("POST", "/admin/recovery-codes")).status, 403);
  assert.equal((await rc("PUT", `/admin/team/${rec.id}`, { name: "Rafael", panelPerms: { pagar: true } })).status, 403, "não mexe nas próprias permissões");
  assert.equal((await rc("POST", "/admin/team/me", { barber: true })).status, 403);
  // venda no nome dele (padrão da tela) com comissão
  r = await rc("POST", "/staff/sales", { items: [{ id: "pomada", qty: 1 }], sellerId: rec.id, pay: "agora", method: "pix" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const sales = (await dono("GET", "/admin/sales?from=2026-12-15&to=2026-12-15")).data;
  assert.ok(JSON.stringify(sales).includes(rec.id), "venda registrada para a recepção");
  // gravou com o papel real
  r = await dono("GET", "/admin/team");
  const back = r.data.team.find((x) => x.id === rec.id); assert.equal(back.role, "barbeiro"); assert.equal(back.panel, true);
  // trocar o próprio código: 4 números
  assert.equal((await rc("POST", "/me/pin", { current: "4321", pin: "1234" })).status, 200);
  // Dúvidas da recepção: sem as de áreas bloqueadas
  const faq = (await rc("GET", "/faq")).data.items;
  assert.ok(faq.some((x) => /Registrar venda/.test(x.a))); assert.ok(!faq.some((x) => /Pagar barbeiros e vales/.test(x.a)));
  // conferência dos cartões
  const card = (await dono("POST", "/admin/clients", { name: "Douglas Cartão", phone: "21966665964", plan: "corte", method: "cartao", startCycle: "2026-12" })).data.client;
  r = await rc("GET", "/admin/cartoes"); assert.equal(r.status, 200); assert.equal(r.data.due, true); assert.ok(r.data.clients.some((c) => c.id === card.id));
  assert.equal((await rc("POST", `/admin/cartoes/${card.id}/status`, { failed: true })).status, 200);
  assert.equal((await rc("GET", "/admin/cartoes")).data.clients.find((c) => c.id === card.id).failed, true);
  assert.equal((await rc("PUT", "/admin/cartoes/settings", { day: 10 })).status, 403, "só o dono muda o dia");
  r = await rc("POST", "/admin/cartoes/done", {}); assert.equal(r.data.done.byName, "Rafael Recepção");
  assert.equal((await dono("GET", "/admin/cartoes")).data.done.byName, "Rafael Recepção");
  // dono desliga o painel: sai na hora
  await dono("PUT", `/admin/team/${rec.id}`, { panel: false });
  assert.equal((await rc("GET", "/me")).status, 401);
});

test("nome curto: cliente é obrigado a informar o nome completo; dono pode pedir", async () => {
  _useMemoryStore();
  const dono = client("2026-12-15", "10:00");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  const mk = async (name, phone, extra = {}) => {
    const c0 = (await dono("POST", "/admin/clients", { name, phone, plan: "corte", ...extra })).data.client;
    const tok = (await dono("POST", `/admin/clients/${c0.id}/access`)).data.link.split("/acesso/")[1];
    const c = client("2026-12-15", "10:00"); await c("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/01/1990" }); c.id = c0.id; return c;
  };
  const vitu = await mk("Vitu", "21955551111");
  let r = await vitu("GET", "/me"); assert.equal(r.data.needsFullName, true);
  assert.equal((await vitu("POST", "/me/fullname", { name: "Victor" })).status, 400);
  assert.equal((await vitu("POST", "/me/fullname", { name: "Victor de Souza" })).status, 200);
  r = await vitu("GET", "/me"); assert.ok(!r.data.needsFullName); assert.equal(r.data.user.name, "Victor de Souza");
  const ov = (await dono("GET", "/admin/overview")).data;
  assert.ok(ov.notices.some((n) => /Vitu completou o nome/.test(n.text)));
  // dono marca nome incompleto em quem tem 2 palavras
  const dg = await mk("Dg Rafael", "21955552222");
  assert.ok(!(await dg("GET", "/me")).data.needsFullName);
  await dono("PUT", `/admin/clients/${dg.id}`, { nameIncomplete: true });
  assert.equal((await dg("GET", "/me")).data.needsFullName, true);
  await dg("POST", "/me/fullname", { name: "Diego Rafael Lima" });
  assert.ok(!(await dg("GET", "/me")).data.needsFullName);
});
