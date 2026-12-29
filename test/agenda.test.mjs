// Agenda: equipe, horários, encaixe, conflito de horário, bloqueios e permissões.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.OWNER_SETUP_TOKEN = "setup-123";
process.env.ALLOW_FAKE_DATE = "1";
process.env.QUEIROZ_MEMORY_STORE = "1";

const { _useMemoryStore } = await import("../lib/store.mjs");
const { handleApi } = await import("../lib/api.mjs");
const { freeSlots, defaultAgendaSettings, toHHMM } = await import("../lib/agenda.mjs");

function client(hoje = "2026-12-09", agora = "08:00") {
  let cookie = "";
  return async (method, path, body) => {
    const res = await handleApi(new Request("https://t.local/api" + path, {
      method, headers: { "content-type": "application/json", cookie, "x-hoje": hoje, "x-agora": agora }, body: body ? JSON.stringify(body) : undefined,
    }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}

test("horários livres respeitam expediente, intervalo e ocupados", () => {
  const settings = defaultAgendaSettings();
  const barber = { id: "b1", hours: { 3: { start: "09:00", end: "12:00", breakStart: "10:00", breakEnd: "10:30" } } };
  const day = { appts: { a: { id: "a", barberId: "b1", start: "11:00", dur: 45, status: "marcado" }, c: { id: "c", barberId: "b1", start: "09:00", dur: 45, status: "cancelado" } }, blocks: {} };
  const s = freeSlots({ day, barber, settings, date: "2026-12-09", dur: 45 }).map(toHHMM); // quarta
  assert.deepEqual(s, ["09:00", "09:15"]); // 10:30 + 45 bate no das 11:00
  assert.deepEqual(freeSlots({ day, barber, settings, date: "2026-12-13", dur: 45 }), [], "domingo fechado");
  const s2 = freeSlots({ day, barber, settings, date: "2026-12-09", dur: 45, nowDate: "2026-12-09", nowMin: 9 * 60 + 10 }).map(toHHMM);
  assert.deepEqual(s2, ["09:15"]);
});

test("sem intervalo: salva vazio e o horário do almoço abre para agendar", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Dono Teste", phone: "21999990000", pin: "123456" });
  let r = await dono("POST", "/admin/team", { name: "Barbeiro Teste", phone: "21988880000" });
  const b = r.data.barber;
  assert.equal(b.hours[3].breakStart, "13:00");
  const hours = Object.fromEntries(Object.entries(b.hours).map(([d, h]) => [d, h && { ...h, breakStart: null, breakEnd: null }]));
  r = await dono("PUT", `/admin/team/${b.id}`, { hours });
  assert.equal(r.status, 200);
  const saved = (await dono("GET", "/admin/team")).data.team.find((x) => x.id === b.id);
  assert.equal(saved.hours[3].breakStart, null);
  const livres = (barber) => freeSlots({ day: { appts: {}, blocks: {} }, barber, settings: defaultAgendaSettings(), date: "2026-12-09", dur: 30 }).map(toHHMM);
  assert.ok(!livres(b).includes("13:00"));
  assert.ok(livres(saved).includes("13:00"));
});

test("fluxo da agenda: dono, barbeiro, encaixe, conflito, bloqueio", async () => {
  _useMemoryStore();
  const dono = client();
  await dono("POST", "/access/setup-123", { name: "Filipe Queiroz", phone: "21964368195", pin: "123456" });

  // dono também atende
  let r = await dono("POST", "/admin/team/me", { barber: true });
  assert.equal(r.data.ownerBarber, true);
  r = await dono("POST", "/admin/team", { name: "João Pedro", phone: "21988887777" });
  assert.equal(r.status, 201);
  const jp = r.data.barber;
  assert.equal((await dono("POST", "/admin/team", { name: "Outro", phone: "21988887777" })).status, 409);
  r = await dono("GET", "/admin/team");
  assert.equal(r.data.team.length, 2);

  // folga de segunda do João Pedro
  const hours = { ...jp.hours, 1: null };
  r = await dono("PUT", `/admin/team/${jp.id}`, { hours });
  assert.equal(r.data.barber.hours[1], null);
  assert.equal((await dono("PUT", `/admin/team/${jp.id}`, { hours: { ...hours, 2: { start: "10:00", end: "09:00" } } })).status, 400);

  // acesso do barbeiro
  r = await dono("POST", `/admin/team/${jp.id}/access`);
  const token = r.data.link.split("/acesso/")[1];
  const bar = client();
  assert.equal((await bar("GET", `/access/${token}`)).data.needsBirthDate, false);
  r = await bar("POST", `/access/${token}`, { pin: "5555" });
  assert.equal(r.status, 200); assert.equal(r.data.role, "barbeiro");
  assert.equal((await bar("GET", "/admin/overview")).status, 403, "barbeiro não abre o painel");

  // cliente cadastrado + cliente sem celular pelo barbeiro
  r = await dono("POST", "/admin/clients", { name: "Carlos Souza", phone: "21977776666", plan: "corte" });
  const carlos = r.data.client;
  r = await bar("POST", "/agenda/clients", { name: "Seu Antônio" });
  assert.equal(r.status, 201); assert.equal(r.data.client.phoneLabel, "sem celular");
  r = await bar("GET", "/agenda/clients?q=carl");
  assert.equal(r.data.clients[0].phoneLabel, "final 6666", "barbeiro não vê o celular inteiro");
  r = await dono("GET", "/agenda/clients?q=carl");
  assert.equal(r.data.clients[0].phoneLabel, "(21) 97777-6666");

  // horários livres na quarta 9/12 às 08:00
  r = await bar("GET", `/agenda/slots?date=2026-12-09&services=corte&barber=${jp.id}`);
  assert.equal(r.data.barbers[0].slots[0], "09:00");

  // barbeiro encaixa Carlos 09:00 no plano
  r = await bar("POST", "/agenda/appts", { date: "2026-12-09", start: "09:00", clientId: carlos.id, services: ["corte"], payment: "plano" });
  assert.equal(r.status, 201);
  const ap = r.data.appt;
  assert.equal(ap.end, "09:45"); assert.equal(ap.barberId, jp.id); assert.equal(ap.price, 0);
  // conflito: mesmo horário, outro aparelho
  r = await dono("POST", "/agenda/appts", { date: "2026-12-09", start: "09:30", barberId: jp.id, clientName: "Fulano", services: ["barba"], payment: "dinheiro" });
  assert.equal(r.status, 409);
  // dois pedidos ao mesmo tempo no mesmo horário: só um entra
  const both = await Promise.all([
    dono("POST", "/agenda/appts", { date: "2026-12-09", start: "10:00", barberId: jp.id, clientName: "A", services: ["corte"], payment: "dinheiro" }),
    bar("POST", "/agenda/appts", { date: "2026-12-09", start: "10:15", clientName: "B", services: ["corte"], payment: "pix" }),
  ]);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 409]);
  // sem plano não pode pagar com plano
  r = await bar("POST", "/agenda/appts", { date: "2026-12-09", start: "15:00", clientName: "Avulso", services: ["corte"], payment: "plano" });
  assert.equal(r.status, 400);

  // horário some da lista
  r = await bar("GET", `/agenda/slots?date=2026-12-09&services=corte&barber=${jp.id}`);
  assert.ok(!r.data.barbers[0].slots.includes("09:00"));
  assert.ok(!r.data.barbers[0].slots.includes("13:00"), "almoço padrão 13–14");

  // dono vê agenda inteira; barbeiro vê o dele completo e o do colega só como ocupado
  await dono("POST", "/agenda/appts", { date: "2026-12-09", start: "09:00", clientName: "Cliente do Filipe", services: ["corte"], payment: "dinheiro" });
  r = await bar("GET", "/agenda/day?date=2026-12-09");
  const other = r.data.appts.find((a) => a.barberId !== jp.id);
  assert.equal(other.busy, true); assert.equal(other.clientName, undefined);
  r = await dono("GET", "/agenda/day?date=2026-12-09");
  assert.ok(r.data.appts.every((a) => a.clientName));

  // iniciar / finalizar / desfazer
  const fiveAgo = client("2026-12-09", "09:05");
  assert.equal((await bar("POST", `/agenda/appts/2026-12-09/${ap.id}/start`)).data.appt.status, "em_atendimento");
  r = await bar("POST", `/agenda/appts/2026-12-09/${ap.id}/finish`);
  assert.equal(r.data.appt.status, "atendido");
  assert.equal((await bar("POST", `/agenda/appts/2026-12-09/${ap.id}/cancel`)).status, 400, "atendido não cancela");
  void fiveAgo;

  // bloqueio com aviso de conflito e repetição semanal
  r = await bar("POST", "/agenda/blocks", { date: "2026-12-09", start: "09:30", end: "11:00", reason: "Faculdade", repeatWeeks: 2 });
  assert.equal(r.data.blocks.length, 2);
  assert.ok(r.data.clashes.some((c) => c.start === "10:00" || c.start === "10:15"));
  r = await bar("GET", `/agenda/slots?date=2026-12-16&services=corte&barber=${jp.id}`);
  assert.ok(!r.data.barbers[0].slots.includes("10:00"));
  const blk = r && (await bar("GET", "/agenda/day?date=2026-12-16")).data.blocks[0];
  assert.equal((await bar("DELETE", `/agenda/blocks/2026-12-16/${blk.id}`)).data.ok, true);

  // atendimento já feito (registrar depois) pode ser no passado
  const late = client("2026-12-09", "18:00");
  void late;
  r = await bar("POST", "/agenda/appts", { date: "2026-12-08", start: "16:00", clientName: "Seu Antônio", services: ["corte"], payment: "dinheiro", done: true });
  assert.equal(r.status, 201); assert.equal(r.data.appt.status, "atendido");
  r = await bar("POST", "/agenda/appts", { date: "2026-12-08", start: "16:00", clientName: "X", services: ["corte"], payment: "dinheiro" });
  assert.equal(r.status, 400, "marcar no passado não pode");

  // barbeiro ajusta o próprio horário; dono recebe aviso
  r = await bar("PUT", "/agenda/my-hours", { hours: { ...hours, 6: { start: "08:00", end: "14:00" } } });
  assert.equal(r.data.hours[6].start, "08:00");
  r = await dono("GET", "/admin/overview");
  assert.equal(r.data.notices[0].kind, "horario");
  await dono("PUT", "/admin/agenda-settings", { barberEditsHours: false });
  assert.equal((await bar("PUT", "/agenda/my-hours", { hours })).status, 403);

  // serviços editáveis
  r = await dono("GET", "/admin/agenda-settings");
  const services = r.data.services.map((s) => (s.id === "corte" ? { ...s, dur: 40, price: 4500 } : s));
  r = await dono("PUT", "/admin/agenda-settings", { services });
  assert.equal(r.data.services[0].price, 4500);
  assert.equal((await dono("PUT", "/admin/agenda-settings", { services: [{ name: "", dur: 10, price: 1 }] })).status, 400);

  // barbeiro desativado perde o acesso
  await dono("PUT", `/admin/team/${jp.id}`, { active: false });
  assert.equal((await bar("GET", "/me")).status, 401);
});
