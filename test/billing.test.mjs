import { test } from "node:test";
import assert from "node:assert/strict";
import { clientStatus, currentCycle, addMonths } from "../lib/billing.mjs";

const pix = { plan: "corte", method: "pix", startCycle: "2026-01" };
const d = (y, m, dd) => ({ y, m, d: dd });

test("ciclo vigente vira no dia 8", () => {
  assert.equal(currentCycle(d(2026, 12, 7)), "2026-11");
  assert.equal(currentCycle(d(2026, 12, 8)), "2026-12");
  assert.equal(currentCycle(d(2027, 1, 3)), "2026-12");
  assert.equal(addMonths("2026-12", 1), "2027-01");
});

test("Pix: em dia, aviso dia 5, vence 8, atrasado 9-11, pausado 12+", () => {
  const paidNov = new Set(["2026-11"]);
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 2)).state, "em_dia");
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 2)).payCycle, "2026-12"); // já pode adiantar
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 5)).state, "a_vencer");
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 8)).state, "vence_hoje");
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 9)).state, "atrasado");
  assert.equal(clientStatus(pix, paidNov, d(2026, 12, 11)).canSchedule, true);
  const p12 = clientStatus(pix, paidNov, d(2026, 12, 12));
  assert.equal(p12.state, "pausado");
  assert.equal(p12.canSchedule, false);
  // não pagou dezembro e já é 3 de janeiro: continua pausado devendo dezembro
  const jan = clientStatus(pix, paidNov, d(2027, 1, 3));
  assert.equal(jan.state, "pausado");
  assert.equal(jan.payCycle, "2026-12");
});

test("Pago adiantado fica em dia até o próximo vencimento", () => {
  const paid = new Set(["2026-11", "2026-12"]);
  const s = clientStatus(pix, paid, d(2026, 12, 6));
  assert.equal(s.state, "em_dia");
  assert.equal(s.payCycle, null);
  assert.equal(clientStatus(pix, paid, d(2026, 12, 20)).nextDue, "2027-01");
});

test("Cartão conta como pago, a não ser que o dono marque recusado", () => {
  const card = { ...pix, method: "cartao" };
  assert.equal(clientStatus(card, new Set(), d(2026, 12, 15)).state, "em_dia");
  assert.equal(clientStatus({ ...card, cardFailed: ["2026-12"] }, new Set(), d(2026, 12, 15)).state, "pausado");
});

test("Cliente novo não deve meses anteriores ao início", () => {
  const novo = { ...pix, startCycle: "2026-12" };
  assert.equal(clientStatus(novo, new Set(), d(2026, 12, 3)).state, "em_dia");
  assert.equal(clientStatus(novo, new Set(), d(2026, 12, 3)).payCycle, "2026-12");
  assert.equal(clientStatus(novo, new Set(), d(2026, 12, 10)).state, "atrasado");
});
