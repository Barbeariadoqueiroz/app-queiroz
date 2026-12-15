import test from "node:test";
import assert from "node:assert/strict";
import { _useMemoryStore } from "../lib/store.mjs";
import { migrate, previewClients, migrateConfig } from "../lib/migrar.mjs";

const pb = async (st, uid) => ((await st.get(`pts/${uid}`))?.entries || []).reduce((a, e) => a + e.pts, 0);
const deps = (log) => ({
  pointsBalance: pb, date: "2026-12-20", t: {},
  addPoints: async (st, uid, pts, what) => { log.push([uid, pts]); const d = (await st.get(`pts/${uid}`)) || { entries: [] }; d.entries.push({ pts, what }); await st.set(`pts/${uid}`, d); },
  createClient: async (st, { name, phone }) => { const u = { id: "n" + phone.slice(-4), role: "cliente", name, phone }; await st.set(`users/${u.id}`, u); await st.set(`phones/${phone}`, { id: u.id }); return u; },
  saveUser: async (st, u) => st.set(`users/${u.id}`, u),
});

test("traz pontos da prévia: acha pelo celular, cria quem falta, pula teste e não repete", async () => {
  const prev = _useMemoryStore(); const prod = _useMemoryStore();
  await prev.set("users/p1", { id: "p1", role: "cliente", name: "Pedro Coutinho", phone: "5521900008942", birthDate: "1990-01-02" });
  await prev.set("users/p2", { id: "p2", role: "cliente", name: "Jorge Teste", phone: "5521900000002", noMigrate: true });
  await prev.set("users/p3", { id: "p3", role: "cliente", name: "Thiago Bezerra", phone: "5521900004207" });
  await prev.set("pts/p1", { entries: [{ pts: 150 }, { pts: -50 }] });
  await prev.set("pts/p2", { entries: [{ pts: 999 }] });
  await prev.set("pts/p3", { entries: [{ pts: 30 }] });
  await prod.set("users/r1", { id: "r1", role: "cliente", name: "Pedro Coutinho", phone: "5521900008942" });
  await prod.set("phones/5521900008942", { id: "r1" });
  const list = await previewClients(prev, pb, "2026-12-20");
  assert.deepEqual(list.map((c) => [c.name, c.points, c.skip]), [["Jorge Teste", 999, true], ["Pedro Coutinho", 100, false], ["Thiago Bezerra", 30, false]]);
  const log = [];
  const r = await migrate(prod, prev, deps(log));
  assert.deepEqual(r, { trazidos: 2, pontos: 130, criados: 1, pulados: 1, visitas: 0, fotos: 0, notas: 0 });
  assert.deepEqual(log, [["r1", 100], ["n4207", 30]]);
  assert.equal((await prod.get("users/r1")).birthDate, "1990-01-02");
  const r2 = await migrate(prod, prev, deps(log));
  assert.equal(r2.trazidos, 0, "não traz duas vezes");
});

test("leva o histórico de cortes: atendimentos sem valores, fotos só com autorização, observações", async () => {
  const prev = _useMemoryStore(); const prod = _useMemoryStore();
  const { visitIndex } = await import("../lib/historico.mjs");
  await prev.set("users/p1", { id: "p1", role: "cliente", name: "Carlos Souza", phone: "5521977776666", photoConsent: { yes: true, via: "cliente" } });
  await prev.set("users/p2", { id: "p2", role: "cliente", name: "Ana Lima", phone: "5521911112222" });
  await prev.set("days/2026-12-10", { appts: {
    a1: { id: "a1", date: "2026-12-10", clientId: "p1", clientName: "Carlos Souza", status: "atendido", barberName: "João", serviceNames: "Corte", price: 4000 },
    a2: { id: "a2", date: "2026-12-10", clientId: "p2", clientName: "Ana Lima", status: "atendido", barberName: "Marcos", serviceNames: "Corte" },
    a3: { id: "a3", date: "2026-12-10", clientId: "p1", status: "cancelado" } }, blocks: {} });
  await prev.set("cuts/p1/2026-12-10~a1", { note: "Máquina 1", photos: ["f1"], by: "João" });
  await prev.set("cutphotos/f1", { data: "data:image/jpeg;base64,AA==", clientId: "p1" });
  await prev.set("cuts/p2/2026-12-10~a2", { note: "Tesoura", photos: ["f2"], by: "Marcos" }); // sem autorização: foto não vai
  await prev.set("cutphotos/f2", { data: "data:image/jpeg;base64,AA==", clientId: "p2" });
  await prev.set("cnotes/p1~", { items: [{ id: "n1", text: "Nuca alta", by: "Marcos", byId: "b2", at: "2026-12-11T10:00:00Z" }] });
  const r = await migrate(prod, prev, deps([]));
  assert.equal(r.visitas, 2); assert.equal(r.fotos, 1); assert.equal(r.notas, 1);
  const to = "n6666";
  const idx = await visitIndex(prod, to);
  assert.deepEqual(idx, [{ date: "2026-12-10", apptId: "a1", legacy: true }]);
  const cut = await prod.get(`cuts/${to}/2026-12-10~a1`);
  assert.equal(cut.note, "Máquina 1"); assert.deepEqual(cut.photos, ["f1"]); assert.equal(cut.price, undefined);
  assert.ok(await prod.get("cutphotos/f1")); assert.equal(await prod.get("cutphotos/f2"), null);
  assert.equal((await prod.get(`cnotes/${to}~`)).items[0].text, "Nuca alta");
  assert.equal((await prod.get(`users/${to}`)).photoConsent.yes, true);
});

test("traz plano, configurações e equipe da prévia (equipe sem código)", async () => {
  const prev = _useMemoryStore(); const prod = _useMemoryStore();
  await prev.set("users/p1", { id: "p1", role: "cliente", name: "Lucas Brito", phone: "5521989246547", plan: "completo", method: "pix", price: 11000, dependents: [{ id: "d1", name: "Pai", plan: "corte" }] });
  await prev.set("users/b1", { id: "b1", role: "barbeiro", name: "João Pedro", phone: "5521988887777", pinHash: "x", pinSalt: "y", tokenVersion: 3 });
  await prev.set("phones/5521988887777", { id: "b1" }); await prev.set("team/b1", { id: "b1" });
  await prev.set("settings/agenda", { services: [{ id: "corte", price: 4000 }] });
  await prev.set("settings/preview-secrets", { s: "não leva" });
  await prev.set("media/svc-corte", { data: "abc" });
  const r = await migrate(prod, prev, deps([]));
  assert.equal(r.planos, 1);
  const u = await prod.get(`users/${(await prod.get("phones/5521989246547")).id}`);
  assert.equal(u.plan, "completo"); assert.equal(u.price, 11000); assert.equal(u.dependents.length, 1);
  const c = await migrateConfig(prod, prev);
  assert.equal(c.equipe, 1); assert.ok(c.config >= 1); assert.equal(c.fotos, 1);
  const b = await prod.get("users/b1"); assert.equal(b.pinHash, undefined); assert.equal(b.tokenVersion, 0);
  assert.ok(await prod.get("team/b1")); assert.equal(await prod.get("settings/preview-secrets"), null);
  assert.equal((await migrateConfig(prod, prev)).equipeJaTinha, 1);
});
