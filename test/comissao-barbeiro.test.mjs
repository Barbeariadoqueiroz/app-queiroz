import test from "node:test";
import assert from "node:assert/strict";
import { rateFor } from "../lib/barber-api.mjs";

test("comissão por barbeiro e só daqui para frente", () => {
  const ms = { rate: 45, barberRates: { jp: 40 }, rateHistory: [
    { from: "2000-01-01", rate: 50, barberRates: {} },
    { from: "2027-01-10", rate: 45, barberRates: { jp: 40 } },
  ] };
  assert.equal(rateFor(ms, "jp", "2027-01-09"), 50); // antes da mudança: % antiga
  assert.equal(rateFor(ms, "jp", "2027-01-10"), 40); // própria dele
  assert.equal(rateFor(ms, "marcos", "2027-02-01"), 45); // geral nova
  assert.equal(rateFor({ rate: 50 }, "x", "2026-12-01"), 50); // sem histórico
});
