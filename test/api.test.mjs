// Fluxo completo com banco em memória e InfinitePay simulada.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

const BASE = "https://teste.local";
const ipCalls = [];
let ipPaid = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://api.checkout.infinitepay.io")) {
    const b = JSON.parse(init.body);
    ipCalls.push({ url: u, body: b });
    if (u.endsWith("/links")) return new Response(JSON.stringify({ url: `https://checkout.infinitepay.io/filipequeiroz01?lenc=${b.order_nsu}` }), { status: 200 });
    if (u.endsWith("/payment_check")) return new Response(JSON.stringify({ success: true, paid: ipPaid, amount: 10000, paid_amount: 10000, capture_method: "pix" }), { status: 200 });
  }
  return realFetch(url, init);
};

function client() {
  let cookie = "";
  return async (method, path, body, hoje = "2026-12-04") => {
    const res = await handleApi(new Request(BASE + "/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": hoje },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}

test("fluxo dono + cliente + pagamento Pix", async () => {
  _useMemoryStore();
  const dono = client();

  // dono cria acesso com o link de configuração
  assert.equal((await dono("GET", "/access/setup-123")).data.setup, true);
  let r = await dono("POST", "/access/setup-123", { name: "Filipe", phone: "(21) 96436-8195", pin: "123456" });
  assert.equal(r.status, 200);
  const recovery = r.data.recoveryCodes;
  assert.equal(recovery.length, 6);
  assert.equal((await dono("GET", "/access/setup-123")).data.valid, false, "link de setup só funciona uma vez");

  // importa assinantes
  r = await dono("POST", "/admin/import", { text: "Nome;Celular;Plano;Forma\nJoão Silva;21 99999-1111;Corte;Pix\nPedro;(21) 98888-2222;Completo;Cartão\nRuim;123;Corte;Pix\nJoão Repetido;21999991111;Corte;Pix" });
  assert.equal(r.data.created, 2);
  assert.equal(r.data.results.filter((x) => !x.ok).length, 1);
  assert.equal(r.data.updated, 1, "celular já cadastrado com plano na linha: atualiza o plano, não duplica");

  r = await dono("GET", "/admin/overview");
  const joao = r.data.clients.find((c) => c.name === "João Silva");
  assert.equal(joao.status.state, "em_dia"); // começa no ciclo atual (nov), 4/12
  assert.equal(r.data.summary.total, 2);
  assert.equal(r.data.summary.previsto, 22000);

  // gera o link de acesso do cliente
  r = await dono("POST", `/admin/clients/${joao.id}/access`);
  const token = r.data.link.split("/acesso/")[1];
  assert.match(r.data.whatsapp, /^https:\/\/wa\.me\/5521999991111\?text=/);

  const cli = client();
  assert.equal((await cli("GET", `/access/${token}`)).data.name, "João");
  assert.equal((await cli("POST", `/access/${token}`, { pin: "12" })).status, 400);
  assert.equal((await cli("GET", `/access/${token}`)).data.needsBirthDate, true);
  assert.equal((await cli("POST", `/access/${token}`, { pin: "4321" })).status, 400, "nascimento obrigatório");
  assert.equal((await cli("POST", `/access/${token}`, { pin: "4321", birthDate: "31/02/1990" })).status, 400);
  assert.equal((await cli("POST", `/access/${token}`, { pin: "4321", birthDate: "15/03/1990" })).status, 200);
  assert.equal((await cli("GET", `/access/${token}`)).data.valid, false, "link de acesso é de uso único");

  // cliente não acessa painel
  assert.equal((await cli("GET", "/admin/overview")).status, 403);

  // novembro pago manualmente (já estava pago fora do app)
  // -> é o ciclo de início, então já conta como pago? não: início = ciclo atual, precisa pagar
  r = await cli("GET", "/me");
  assert.equal(r.data.user.name, "João Silva");
  assert.equal(r.data.user.birthLabel, "15/03/1990");

  // pré-cadastro só com nome e celular
  r = await dono("POST", "/admin/clients", { name: "Seu Antônio Ribeiro", phone: "21955556666" });
  assert.equal(r.status, 201);
  assert.equal(r.data.client.plan, "nenhum");
  assert.equal(r.data.client.planName, "Sem plano");
  assert.equal(r.data.client.method, "pix");
  assert.equal(r.data.client.needsBirthDate, true);

  // Dia 9: dezembro em aberto
  await dono("POST", `/admin/clients/${joao.id}/payments`, { cycle: "2026-11", method: "pix" });
  r = await cli("GET", "/me", null, "2026-12-09");
  assert.equal(r.data.status.state, "atrasado");
  assert.equal(r.data.status.payCycle, "2026-12");

  // paga pelo app
  r = await cli("POST", "/pay", null, "2026-12-09");
  assert.equal(r.status, 200);
  const link = ipCalls.find((c) => c.url.endsWith("/links")).body;
  assert.equal(link.handle, "filipequeiroz01");
  assert.equal(link.items[0].price, 10000);
  assert.equal(link.webhook_url, `${BASE}/api/webhook/infinitepay`);
  // segundo toque reaproveita o mesmo link
  const r2 = await cli("POST", "/pay", null, "2026-12-09");
  assert.equal(r2.data.url, r.data.url);
  assert.equal(r2.data.reused, true);

  // webhook falso para um pedido inexistente é ignorado
  const anon = client();
  r = await anon("POST", "/webhook/infinitepay", { order_nsu: "inventado", transaction_nsu: "t", invoice_slug: "s" });
  assert.equal(r.data.recorded, false);

  // webhook não confirmado pela InfinitePay não dá baixa
  ipPaid = false;
  r = await anon("POST", "/webhook/infinitepay", { order_nsu: link.order_nsu, transaction_nsu: "tx-1", invoice_slug: "slug-1" });
  assert.equal(r.data.recorded, false);
  assert.equal((await cli("GET", "/me", null, "2026-12-09")).data.status.state, "atrasado");

  // webhook verdadeiro
  ipPaid = true;
  r = await anon("POST", "/webhook/infinitepay", { order_nsu: link.order_nsu, transaction_nsu: "tx-1", invoice_slug: "slug-1", receipt_url: "https://x/comprovante" });
  assert.equal(r.data.recorded, true);
  // repetido não duplica
  await anon("POST", "/webhook/infinitepay", { order_nsu: link.order_nsu, transaction_nsu: "tx-1", invoice_slug: "slug-1" });
  r = await cli("GET", "/me", null, "2026-12-09");
  assert.equal(r.data.status.state, "em_dia");
  assert.equal(r.data.payments.length, 2);

  // nada mais a pagar
  assert.equal((await cli("POST", "/pay", null, "2026-12-09")).status, 400);

  // login com celular + código
  const cli2 = client();
  assert.equal((await cli2("POST", "/login", { phone: "21999991111", pin: "0000" })).status, 401);
  assert.equal((await cli2("POST", "/login", { phone: "21999991111", pin: "4321" })).status, 200);
  assert.equal((await cli2("GET", "/me")).status, 200);

  // trava após 5 erros
  const bad = client();
  for (let i = 0; i < 5; i++) await bad("POST", "/login", { phone: "21988882222", pin: "9999" });
  assert.equal((await bad("POST", "/login", { phone: "21988882222", pin: "9999" })).status, 429);

  // painel: resumo e recebido no ciclo
  r = await dono("GET", "/admin/overview", null, "2026-12-09");
  assert.equal(r.data.summary.recebidoApp, 10000);
  assert.equal(r.data.summary.em_dia, 2);
  assert.equal(r.data.messages.settings.ausenciaDiasAvulso, 30);

  // mensagens editáveis com códigos
  assert.equal((await cli("GET", "/admin/messages")).status, 403);
  r = await dono("PUT", "/admin/messages", { texts: { convite_app: "Bom dia, {cliente}! Entra aqui: {link}" }, settings: { ausenciaDiasAvulso: "45" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.settings.ausenciaDiasAvulso, 45);
  assert.equal(r.data.settings.ausenciaDiasAssinante, 10);
  assert.match(r.data.texts.pix_atrasado, /\{cliente\}/, "as outras continuam no padrão");
  assert.equal((await dono("PUT", "/admin/messages", { texts: { convite_app: "Oi {clienteee}" } })).status, 400, "código inexistente");
  assert.equal((await dono("PUT", "/admin/messages", { texts: { convite_app: "Oi {dias}" } })).status, 400, "código que não vale nessa mensagem");
  assert.equal((await dono("PUT", "/admin/messages", { texts: { convite_app: "   " } })).status, 400);
  assert.equal((await dono("PUT", "/admin/messages", { settings: { ausenciaDiasAvulso: 2 } })).status, 400);
  const antonio = (await dono("GET", "/admin/overview")).data.clients.find((c) => c.name.startsWith("Seu Antônio"));
  r = await dono("POST", `/admin/clients/${antonio.id}/access`);
  assert.match(r.data.message, /^Bom dia, Seu! Entra aqui: https:\/\/teste\.local\/acesso\//);
});

test("esqueci meu código: cliente pede, dono reenvia; dono recupera com código de recuperação", async () => {
  _useMemoryStore();
  const dono = client();
  const r0 = await dono("POST", "/access/setup-123", { name: "Filipe", phone: "21964368195", pin: "123456" });
  const codes = r0.data.recoveryCodes;
  await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21977776666" });
  const anon = client();
  assert.equal((await anon("POST", "/forgot", { phone: "21977776666" })).data.ok, true);
  assert.equal((await anon("POST", "/forgot", { phone: "21900000000" })).data.ok, true, "mesma resposta para quem não tem cadastro");
  assert.equal((await anon("POST", "/forgot", { phone: "21964368195" })).data.ok, true, "dono não entra na fila");
  let ov = (await dono("GET", "/admin/overview")).data;
  assert.equal(ov.resetRequests.length, 1);
  assert.equal(ov.resetRequests[0].name, "Ana Lima");
  assert.equal(ov.recoveryLeft, 6);
  await dono("POST", `/admin/clients/${ov.resetRequests[0].id}/access`);
  assert.equal((await dono("GET", "/admin/overview")).data.resetRequests.length, 0, "mandar link limpa o pedido");

  // dono esqueceu
  const d2 = client();
  assert.equal((await d2("POST", "/forgot/owner", { phone: "21964368195", code: "AAAA-BBBB", pin: "555555" })).status, 401);
  let r = await d2("POST", "/forgot/owner", { phone: "21964368195", code: codes[0].toLowerCase(), pin: "555555" });
  assert.equal(r.status, 200);
  assert.equal(r.data.recoveryLeft, 5);
  assert.equal((await d2("GET", "/admin/overview")).status, 200);
  assert.equal((await dono("GET", "/admin/overview")).status, 401, "aparelho antigo é desconectado");
  assert.equal((await d2("POST", "/forgot/owner", { phone: "21964368195", code: codes[0], pin: "666666" })).status, 401, "código de uso único");
  assert.equal((await client()("POST", "/login", { phone: "21964368195", pin: "555555" })).status, 200);
  r = await d2("POST", "/admin/recovery-codes");
  assert.equal(r.data.recoveryCodes.length, 6);
  assert.equal((await d2("POST", "/forgot/owner", { phone: "21964368195", code: codes[1], pin: "777777" })).status, 401, "códigos antigos param de valer");
});

test("fill troca códigos e nunca deixa chave para o cliente", async () => {
  const { fill } = await import("../public/messages.js");
  assert.equal(fill("Oi {cliente}, {dias} dias {x}", { cliente: "Ana", dias: 12 }), "Oi Ana, 12 dias ");
});
