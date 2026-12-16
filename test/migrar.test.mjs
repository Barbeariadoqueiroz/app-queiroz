import test from "node:test";
import assert from "node:assert/strict";
import { _useMemoryStore } from "../lib/store.mjs";
import { migrate, previewClients, migrateConfig, migrateAppts } from "../lib/migrar.mjs";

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

test("leva o resto da ficha, liga quem paga junto, não dá pontos em dobro e traz os horários marcados", async () => {
  const prev = _useMemoryStore(); const prod = _useMemoryStore();
  await prev.set("meta/owner", { id: "donoP" }); await prod.set("meta/owner", { id: "donoR" });
  await prod.set("users/donoR", { id: "donoR", role: "dono", name: "Filipe" }); await prod.set("team/donoR", { id: "donoR" });
  await prev.set("users/jp", { id: "jp", role: "barbeiro", name: "João Pedro", phone: "5521988887777", refCode: "JOAO1" });
  await prev.set("team/jp", { id: "jp" });
  await prev.set("users/pai", { id: "pai", role: "cliente", name: "Pai Silva", phone: "5521911110001", plan: "corte", price: 9000, planCuts: { n: 2, per: "mes" },
    credit: 2000, planCredit: 1000, planCreditItems: [{ amount: 1000 }], fiado: { enabled: true, limit: 5000, balance: 1200, items: [{ total: 1200 }] }, refCode: "PAI123", closedBy: "jp", createdBy: "donoP" });
  await prev.set("users/filho", { id: "filho", role: "cliente", name: "Filho Silva", phone: "5521911110002", plan: "corte", payerId: "pai", referredBy: "pai" });
  await prev.set("pts/pai", { entries: [{ pts: 200 }] });
  await prev.set("days/2026-12-10", { appts: { old1: { id: "old1", date: "2026-12-10", start: "10:00", end: "10:45", status: "marcado", clientId: "pai", barberId: "jp" } } });
  await prev.set("days/2027-01-02", { appts: {
    a1: { id: "a1", date: "2027-01-02", start: "10:00", end: "10:45", dur: 45, status: "marcado", clientId: "pai", clientName: "Pai Silva", barberId: "jp", barberName: "João", payment: "pix", paid: true, paidAmount: 4000, price: 4000 },
    a2: { id: "a2", date: "2027-01-02", start: "11:00", end: "11:45", dur: 45, status: "marcado", clientId: null, clientName: "Fulano", barberId: "donoP", barberName: "Filipe", payment: "dinheiro", price: 4000 },
    a3: { id: "a3", date: "2027-01-02", start: "12:00", end: "12:45", dur: 45, status: "cancelado", clientId: "pai", barberId: "jp" } } });
  await migrateConfig(prod, prev);
  assert.deepEqual(await prod.get("refcode/JOAO1"), { uid: "jp" }, "código do barbeiro continua valendo");
  const log = [];
  // 1º lote só o filho (o pai ainda não veio), depois o pai
  await migrate(prod, prev, deps(log), ["filho"]);
  // simula queda no meio do pai: pontos já lançados, mas sem a marca de "já trazido"
  const r = await migrate(prod, prev, deps(log), ["pai"]);
  await prod.del("migrated/pai");
  await migrate(prod, prev, deps(log), ["pai"]);
  assert.equal(log.filter(([, p]) => p === 200).length, 1, "pontos só uma vez");
  const pai = await prod.get("users/n0001"), filho = await prod.get("users/n0002");
  assert.equal(pai.price, 9000); assert.deepEqual(pai.planCuts, { n: 2, per: "mes" });
  assert.equal(pai.credit, 2000); assert.equal(pai.planCredit, 1000); assert.equal(pai.fiado.balance, 1200);
  assert.equal(pai.refCode, "PAI123"); assert.deepEqual(await prod.get("refcode/PAI123"), { uid: "n0001" });
  assert.equal(pai.closedBy, "jp"); assert.equal(pai.createdBy, "donoR");
  assert.ok(r.trazidos >= 0); assert.equal(filho.payerId, undefined, "quem paga ainda não tinha vindo no 1º lote");
  // 3º passo: horários de hoje em diante
  const h = await migrateAppts(prod, prev, "2026-12-28");
  assert.equal(h.horarios, 2); assert.equal(h.semCliente, 0);
  const day = await prod.get("days/2027-01-02");
  assert.equal(day.appts.a1.clientId, "n0001"); assert.equal(day.appts.a1.paid, false); assert.equal(day.appts.a1.payment, "dinheiro");
  assert.equal(day.appts.a2.barberId, "donoR"); assert.equal(day.appts.a3, undefined); assert.equal(day.appts.old1, undefined);
  assert.ok(await prod.get("client-appts/n0001/2027-01-02/a1"));
  const filho2 = await prod.get("users/n0002");
  assert.equal(filho2.payerId, "n0001"); assert.equal(filho2.referredBy, "n0001", "o 3º passo liga quem paga e quem indicou");
  assert.equal((await migrateAppts(prod, prev, "2026-12-28")).horarios, 0, "não duplica");
});
