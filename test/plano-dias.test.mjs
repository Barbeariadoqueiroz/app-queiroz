import { test } from "node:test"; import assert from "node:assert/strict";
import { quote, defaultAgendaSettings } from "../lib/agenda.mjs";
import { PLANS, applyPlanDays } from "../lib/billing.mjs";

test("plano de dias: vale só nos dias escolhidos e cobre o mesmo que o plano base", () => {
  applyPlanDays({ enabled: true, days: [1, 2, 3], corte: 8500, completo: 10500 });
  assert.equal(PLANS.corte_dias.price, 8500); assert.equal(PLANS.completo_dias.name, "Plano Completo (seg a qua)");
  const settings = defaultAgendaSettings();
  const ter = quote({ settings, plan: "corte_dias", planOk: true, serviceIds: ["corte"], date: "2026-12-15" });
  assert.equal(ter.usesPlan, true); assert.equal(ter.total, 0);
  const sex = quote({ settings, plan: "corte_dias", planOk: true, serviceIds: ["corte"], date: "2026-12-18" });
  assert.equal(sex.usesPlan, false); assert.equal(sex.total, 4000); assert.match(sex.note, /seg a qua/);
  const barba = quote({ settings, plan: "corte_dias", planOk: true, serviceIds: ["barba"], date: "2026-12-15" });
  assert.equal(barba.usesPlan, false, "corte não cobre barba");
  assert.equal(quote({ settings, plan: "completo_dias", planOk: true, serviceIds: ["barba"], date: "2026-12-16" }).usesPlan, true);
  applyPlanDays(null);
  assert.equal(PLANS.corte_dias.offered, false);
});
