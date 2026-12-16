import { test } from "node:test"; import assert from "node:assert/strict";
import { quote, planMonthRange, planPeriod, defaultAgendaSettings } from "../lib/agenda.mjs";

test("mês do plano (8 a 7)", () => {
  assert.deepEqual(planMonthRange("2027-01-07"), ["2026-12-08", "2027-01-07"]);
  assert.deepEqual(planMonthRange("2027-01-08"), ["2027-01-08", "2027-02-07"]);
  assert.deepEqual(planPeriod("2027-01-13", null), ["2027-01-10", "2027-01-16"]);
});

test("cortes do plano diferentes por cliente (2 por mês)", () => {
  const settings = defaultAgendaSettings();
  const svc = settings.services.find((s) => (s.plans || []).includes("corte"));
  const used = (n) => Array.from({ length: n }, (_, i) => ({ id: "a" + i, usesPlan: true, status: "atendido" }));
  const limit = { n: 2, per: "mes" };
  assert.equal(quote({ settings, plan: "corte", planOk: true, serviceIds: [svc.id], weekAppts: used(1), limit }).usesPlan, true);
  const q2 = quote({ settings, plan: "corte", planOk: true, serviceIds: [svc.id], weekAppts: used(2), limit });
  assert.equal(q2.usesPlan, false); assert.match(q2.note, /2 cortes do seu plano neste mês/);
  // por mês: no máximo 1 por semana
  const wk = quote({ settings, plan: "corte", planOk: true, serviceIds: [svc.id], weekAppts: [{ id: "x", usesPlan: true, status: "atendido", date: "2027-01-11" }], limit, date: "2027-01-13" });
  assert.equal(wk.usesPlan, false); assert.match(wk.note, /máximo 1 por semana/);
  assert.equal(quote({ settings, plan: "corte", planOk: true, serviceIds: [svc.id], weekAppts: [{ id: "x", usesPlan: true, status: "atendido", date: "2027-01-11" }], limit, date: "2027-01-20" }).usesPlan, true);
  // padrão continua 1 por semana
  assert.equal(quote({ settings, plan: "corte", planOk: true, serviceIds: [svc.id], weekAppts: used(1) }).usesPlan, false);
});
