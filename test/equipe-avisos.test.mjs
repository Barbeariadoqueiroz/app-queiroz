import test from "node:test";
import assert from "node:assert/strict";
import { _useMemoryStore } from "../lib/store.mjs";
import { notifyGoal } from "../lib/equipe-avisos.mjs";

test("meta perto: avisa 1 vez por faixa e por mês", async () => {
  const store = _useMemoryStore();
  const g = { enabled: true, cycle: "2026-12", next: { n: 80, bonus: 10000 }, missing: 5, reached: null, done: 75, qualityOk: true };
  await notifyGoal(store, "b1", g);
  await notifyGoal(store, "b1", g);
  assert.deepEqual(await store.list("goalnote/b1/"), ["goalnote/b1/2026-12/80-5"]);
  await notifyGoal(store, "b1", { ...g, missing: 4, done: 76 }); // 4 não avisa
  assert.equal((await store.list("goalnote/b1/")).length, 1);
  await notifyGoal(store, "b1", { ...g, next: { n: 100, bonus: 20000 }, missing: 20, reached: { n: 80, bonus: 10000 }, done: 80 });
  assert.ok((await store.list("goalnote/b1/")).includes("goalnote/b1/2026-12/80-bateu"));
});
