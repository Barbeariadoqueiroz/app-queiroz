// Avisos no celular: lembrete antes do horário, aniversário com pontos, convite para quem sumiu, aviso ao finalizar.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.INFINITEPAY_HANDLE = "filipequeiroz01";
process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi, runAvisos, _avisosDeps } = await import("../lib/api.mjs");
const { sendPush, saveSubscription, vapidKeys } = await import("../lib/push.mjs");

function client(hoje = "2026-12-09", agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  f.hoje = hoje; f.agora = agora; return f;
}
const SUB = (n) => ({ endpoint: `https://push.exemplo/${n}`, keys: { p256dh: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", auth: "8eDyX_uCN0XRhSbY5hs7Hg" } });

test("avisos: lembrete, aniversário, convite e finalizar", async () => {
  const store = _useMemoryStore();
  const dono = client("2026-12-09", "08:00");
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  await dono("POST", "/admin/team/me", { barber: true });
  const carlos = (await dono("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666", plan: "corte", startCycle: "2026-12" })).data.client;
  const ana = (await dono("POST", "/admin/clients", { name: "Ana Lima", phone: "21911112222" })).data.client;
  await saveSubscription(store, carlos.id, SUB(1));
  await saveSubscription(store, ana.id, SUB(2));
  const sent = [];
  const deps = { ..._avisosDeps("https://app.teste"), sendPush: (st, uid, msg) => sendPush(st, uid, msg, async (sub, payload) => { sent.push({ uid, ...JSON.parse(payload) }); }) };

  // chaves VAPID criadas sozinhas e sempre as mesmas
  const k1 = await vapidKeys(store), k2 = await vapidKeys(store);
  assert.equal(k1.publicKey, k2.publicKey);

  // horário do Carlos hoje às 10:00
  let r = await dono("POST", "/agenda/appts", { date: "2026-12-09", start: "10:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  // 8:30 ainda não (faltam 90 min, padrão 60)
  let o = await runAvisos(store, { date: "2026-12-09", min: 8 * 60 + 30 }, deps);
  assert.equal(o.lembretes, 0);
  o = await runAvisos(store, { date: "2026-12-09", min: 9 * 60 + 5 }, deps);
  assert.equal(o.lembretes, 1);
  assert.match(sent.at(-1).body, /hoje às 10h/);
  o = await runAvisos(store, { date: "2026-12-09", min: 9 * 60 + 20 }, deps);
  assert.equal(o.lembretes, 0, "não repete");

  // aniversário da Ana hoje: pontos + aviso, 1x só
  const ua = await store.get(`users/${ana.id}`); ua.birthDate = "1990-12-09"; ua.lastVisit = "2026-10-01"; await store.set(`users/${ana.id}`, ua);
  sent.length = 0;
  o = await runAvisos(store, { date: "2026-12-09", min: 10 * 60 + 1 }, deps);
  assert.equal(o.aniversarios, 1);
  assert.ok(sent.some((m) => /Feliz aniversário, Ana! .* 200 pontos/.test(m.body)));
  // Ana (avulso) sem vir há 69 dias e sem horário marcado: convite
  assert.equal(o.convites, 1);
  assert.ok(sent.some((m) => /69 dias/.test(m.body) && /https:\/\/app.teste\/app/.test(m.body)));
  // Carlos tem horário hoje: não é convidado; diária não roda 2x no mesmo dia
  o = await runAvisos(store, { date: "2026-12-09", min: 11 * 60 }, deps);
  assert.equal(o.aniversarios + o.convites, 0);
  const pts = await store.get(`pts/${ana.id}`);
  assert.ok(JSON.stringify(pts).includes("aniversário"));

  // finalizar o atendimento: 1ª visita = agradecimento; inscrição vencida (410) é apagada
  const day = await store.get("days/2026-12-09"); const appt = Object.values(day.appts)[0];
  const st = client("2026-12-09", "10:00"); st.agora = "10:00";
  // reaproveita o login do dono
  r = await dono("POST", `/agenda/appts/2026-12-09/${appt.id}/start`); 
  r = await dono("POST", `/agenda/appts/2026-12-09/${appt.id}/finish`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const uc = await store.get(`users/${carlos.id}`);
  assert.equal(uc.visits, 1); assert.equal(uc.lastVisit, "2026-12-09");
  await sendPush(store, carlos.id, { body: "x" }, async () => { throw Object.assign(new Error("gone"), { statusCode: 410 }); });
  assert.equal((await store.list(`push/${carlos.id}/`)).length, 0);

  // rota de inscrição exige login e valida
  const anon = client();
  assert.equal((await anon("GET", "/push/key")).status, 401);
  assert.equal((await dono("POST", "/push/subscribe", { subscription: { endpoint: "http://x" } })).status, 400);
  assert.ok((await dono("GET", "/push/key")).data.publicKey.length > 40);
});
