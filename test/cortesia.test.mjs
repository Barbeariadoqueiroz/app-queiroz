import { test } from "node:test"; import assert from "node:assert/strict";
import { clientStatus, priceFor, commissionPriceFor, PLANS } from "../lib/billing.mjs";

test("cortesia da casa: sempre em dia, sem cobrança, comissão pelo valor do plano", () => {
  const u = { plan: "corte", method: "pix", price: 100, courtesy: true, startCycle: "2026-11" };
  const st = clientStatus(u, new Set(), { y: 2026, m: 12, d: 20 });
  assert.equal(st.payCycle, null);
  assert.ok(["em_dia", "a_vencer"].includes(st.state));
  assert.equal(clientStatus(u, new Set(), { y: 2026, m: 12, d: 6 }).payCycle, null);
  assert.equal(priceFor(u), 100);
  assert.equal(commissionPriceFor(u), PLANS.corte.price);
  assert.equal(commissionPriceFor({ ...u, courtesy: false }), 100);
});
