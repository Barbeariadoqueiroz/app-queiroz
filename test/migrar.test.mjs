import test from "node:test";
import assert from "node:assert/strict";
import { _useMemoryStore } from "../lib/store.mjs";
import { migrate, previewClients } from "../lib/migrar.mjs";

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
  assert.deepEqual(r, { trazidos: 2, pontos: 130, criados: 1, pulados: 1 });
  assert.deepEqual(log, [["r1", 100], ["n4207", 30]]);
  assert.equal((await prod.get("users/r1")).birthDate, "1990-01-02");
  const r2 = await migrate(prod, prev, deps(log));
  assert.equal(r2.trazidos, 0, "não traz duas vezes");
});
