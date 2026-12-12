import test from "node:test";
import assert from "node:assert/strict";
import { cleanServices, cleanSteps, stepsOf, handsOn, conflictFor, freeSlots, sumServices } from "../lib/agenda.mjs";

const luzes = { id: "luzes", name: "Luzes", dur: 0, price: 15000, steps: [{ t: "mao", min: 40 }, { t: "pausa", min: 30 }, { t: "mao", min: 20 }, { t: "pausa", min: 30 }, { t: "mao", min: 20 }] };

test("serviço com etapas: duração é a soma e só mão na massa ocupa", () => {
  const [s] = cleanServices([luzes], []);
  assert.equal(s.dur, 140);
  assert.deepEqual(handsOn(s.steps, s.dur), [[0, 40], [70, 90], [120, 140]]);
});

test("etapas precisam começar e terminar com mão na massa", () => {
  assert.throws(() => cleanSteps([{ t: "pausa", min: 30 }, { t: "mao", min: 20 }]));
  assert.throws(() => cleanSteps([{ t: "mao", min: 2 }]));
});

test("corte cabe na pausa da química, mas não por cima da mão na massa", () => {
  const [s] = cleanServices([luzes], []);
  const day = { appts: { q: { id: "q", barberId: "b", start: "09:00", dur: s.dur, steps: s.steps, status: "marcado" } }, blocks: {} };
  // pausa 09:40–10:10 (30 min): corte de 30 cabe às 09:40, de 45 não
  assert.equal(conflictFor(day, "b", 9 * 60 + 40, 10 * 60 + 10), null);
  assert.ok(conflictFor(day, "b", 9 * 60 + 40, 10 * 60 + 25));
  assert.ok(conflictFor(day, "b", 9 * 60 + 30, 10 * 60));
  const settings = { slotMin: 10, shop: { 4: { start: "09:00", end: "19:00" } } };
  const barber = { id: "b", hours: { 4: { start: "09:00", end: "19:00" } } };
  const slots = freeSlots({ day, barber, settings, date: "2026-12-10", dur: 30 });
  assert.ok(slots.includes(9 * 60 + 40) && !slots.includes(9 * 60 + 50) && slots.includes(10 * 60 + 30));
});

test("combo de serviços junta as etapas", () => {
  const settings = { services: cleanServices([{ id: "corte", name: "Corte", dur: 45, price: 4000 }, luzes], []) };
  const sv = sumServices(settings, ["corte", "luzes"]);
  assert.equal(sv.dur, 185);
  assert.deepEqual(sv.steps.map((x) => x.min), [85, 30, 20, 30, 20]);
  assert.equal(stepsOf([{ dur: 30 }]), null);
});
