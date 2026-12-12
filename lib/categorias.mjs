// Categorias de produtos (o dono cria quantas quiser). "drink" = é da geladeira (bebida):
// entra na oferta de bebida durante o atendimento e no filtro Geladeira do balanço.
export const DEFAULT_CATS = [
  { id: "bebidas", name: "Bebidas", drink: true },
  { id: "produtos", name: "Produtos", drink: false },
];
/** Produtos desta categoria aparecem no agendamento do cliente ("Quer levar algum produto?"). Bebida nunca. */
export const offersInBooking = (c) => !!c && !c.drink && c.offer !== false;
export async function getCats(store) {
  const l = (await store.get("settings/prodcats"))?.list;
  return Array.isArray(l) && l.length ? l : DEFAULT_CATS.map((c) => ({ ...c }));
}
/** Categoria do produto (produtos antigos sem categoria caem em Bebidas/Produtos pelo tipo). */
export function catOf(p, cats) {
  return cats.find((c) => c.id === p.cat) || cats.find((c) => c.drink === (p.kind === "bebida")) || cats[0];
}
