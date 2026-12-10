import test from "node:test";
import assert from "node:assert/strict";
import { catOf, DEFAULT_CATS, getCats } from "../lib/categorias.mjs";

test("produto antigo sem categoria cai em Bebidas ou Produtos pelo tipo", () => {
  assert.equal(catOf({ kind: "bebida" }, DEFAULT_CATS).id, "bebidas");
  assert.equal(catOf({ kind: "produto" }, DEFAULT_CATS).id, "produtos");
});

test("categoria escolhida vale mais que o tipo", () => {
  const cats = [...DEFAULT_CATS, { id: "cerv", name: "Cervejas", drink: true }];
  assert.equal(catOf({ cat: "cerv", kind: "produto" }, cats).id, "cerv");
  assert.equal(catOf({ cat: "sumiu", kind: "bebida" }, cats).id, "bebidas");
});

test("sem categorias salvas usa as padrão", async () => {
  const store = { get: async () => null };
  assert.deepEqual((await getCats(store)).map((c) => c.id), ["bebidas", "produtos"]);
});
