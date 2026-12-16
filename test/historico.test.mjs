// Histórico de cortes: fotos + anotação ao finalizar, observações da equipe, autorização de foto (LGPD).
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";
const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");

function client(hoje = "2026-12-12", agora = "08:00") {
  let cookie = "";
  const f = async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-hoje": f.hoje, "x-agora": f.agora }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    const ct = res.headers.get("content-type") || "";
    return { status: res.status, data: ct.includes("json") ? await res.json() : await res.arrayBuffer() };
  };
  f.hoje = hoje; f.agora = agora; return f;
}
const FOTO = "data:image/jpeg;base64," + Buffer.from("fake-jpeg").toString("base64");

test("histórico de cortes", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });
  const mk = async (name, phone, pin) => {
    const b = (await dono("POST", "/admin/team", { name, phone })).data.barber;
    const tok = (await dono("POST", `/admin/team/${b.id}/access`)).data.link.split("/acesso/")[1];
    const c = client(); await c("POST", `/access/${tok}`, { pin }); return [b, c];
  };
  const [jp, joao] = await mk("João Pedro", "21988887777", "5555");
  const [mc, marcos] = await mk("Marcos Silva", "21988886666", "6666");
  const carlos = (await dono("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666" })).data.client;

  // atendimento antigo (antes desta função) entra no histórico
  const old = (await joao("POST", "/agenda/appts", { date: "2026-12-10", start: "10:00", clientId: carlos.id, services: ["corte"], payment: "dinheiro", done: true })).data.appt;
  // foto sem autorização: recusa; com "cliente autorizou": aceita e grava a autorização
  let r = await joao("POST", `/historico/corte/2026-12-10/${old.id}`, { note: "Máquina 1 dos lados", photos: [FOTO] });
  assert.equal(r.status, 400);
  r = await joao("POST", `/historico/corte/2026-12-10/${old.id}`, { note: "Máquina 1 dos lados, tesoura em cima", photos: [FOTO], consent: true });
  assert.equal(r.status, 200); assert.equal(r.data.cut.photos.length, 1);
  // outro barbeiro não registra corte que não fez
  assert.equal((await marcos("POST", `/historico/corte/2026-12-10/${old.id}`, { note: "x" })).status, 403);

  // Marcos vai atender o Carlos hoje: vê o último corte pelo horário dele
  const novo = (await dono("POST", "/agenda/appts", { date: "2026-12-12", start: "15:00", barberId: mc.id, clientId: carlos.id, services: ["corte"], payment: "dinheiro" })).data.appt;
  const ref = `2026-12-12~${novo.id}`;
  assert.equal((await marcos("GET", `/historico/cliente/${carlos.id}`)).status, 403, "barbeiro só abre pelo horário");
  assert.equal((await joao("GET", `/historico/cliente/${carlos.id}?ref=${ref}`)).status, 403, "horário de outro barbeiro");
  r = await marcos("GET", `/historico/cliente/${carlos.id}?ref=${ref}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.lastCut.barberName, "João");
  assert.match(r.data.lastCut.cut.note, /Máquina 1/);
  assert.equal(r.data.consent.yes, true);
  assert.ok(!JSON.stringify(r.data).includes("price"), "sem valores para o barbeiro");
  const fotoId = r.data.lastCut.cut.photos[0];
  assert.equal((await marcos("GET", `/historico/foto/${fotoId}`)).status, 200);

  // observação: cliente reclamou com o Marcos fora do app
  r = await marcos("POST", `/historico/nota/${carlos.id}`, { text: "Achou a nuca alta da última vez", ref });
  assert.equal(r.status, 201);
  const nid = r.data.note.id;
  r = await dono("GET", `/historico/cliente/${carlos.id}`);
  assert.equal(r.data.notes[0].by, "Marcos");
  assert.equal(r.data.visits.length, 1);

  // finalizar entra no índice
  marcos.agora = "15:40";
  await marcos("POST", `/agenda/appts/2026-12-12/${novo.id}/finish`, {});
  r = await dono("GET", `/historico/cliente/${carlos.id}`);
  assert.equal(r.data.visits.length, 2);
  assert.equal(r.data.visits[0].apptId, novo.id);

  // João não apaga a observação do Marcos; o dono apaga
  const novo2 = (await dono("POST", "/agenda/appts", { date: "2026-12-13", start: "10:00", barberId: jp.id, clientId: carlos.id, services: ["corte"], payment: "dinheiro" })).data.appt;
  assert.equal((await joao("DELETE", `/historico/nota/${carlos.id}/${nid}`, { ref: `2026-12-13~${novo2.id}` })).status, 403);
  assert.equal((await dono("DELETE", `/historico/nota/${carlos.id}/${nid}`)).status, 200);

  // cliente tira a autorização: fotos apagadas, anotação fica; equipe não consegue mais pôr foto
  const tok = (await dono("POST", `/admin/clients/${carlos.id}/access`)).data.link.split("/acesso/")[1];
  const cli = client(); await cli("POST", `/access/${tok}`, { pin: "1111", birthDate: "01/02/1990" });
  r = await cli("POST", "/historico/consentimento", { yes: false });
  assert.equal(r.data.removed, 1);
  assert.equal((await marcos("GET", `/historico/foto/${fotoId}`)).status, 404);
  r = await dono("GET", `/historico/cliente/${carlos.id}`);
  assert.equal(r.data.visits[1].cut.photos.length, 0);
  assert.match(r.data.visits[1].cut.note, /Máquina 1/);
  assert.equal((await marcos("POST", `/historico/corte/2026-12-12/${novo.id}`, { photos: [FOTO], consent: true })).status, 403);
  assert.equal((await marcos("POST", `/historico/corte/2026-12-12/${novo.id}`, { note: "Nuca mais baixa" })).status, 200);
  // cliente não acessa histórico da equipe
  assert.equal((await cli("GET", `/historico/cliente/${carlos.id}`)).status, 403);
});
