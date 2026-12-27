// Recepção com painel: membro "só vendas" (salesOnly) com login próprio e as telas do dono.
// O dono liga/desliga cada área. Padrão: tudo ligado. A recepção nunca mexe nas próprias permissões,
// no cadastro do dono nem nos códigos de recuperação.
export const RECEP_PERMS = [
  ["lucro", "Ver lucro, margem e meta de faturamento no Início"],
  ["pagar", "Pagar barbeiros e vales"],
  ["vender", "Registrar venda"],
  ["atendimentos", "Atendimentos (assinantes, avulsos, sem cadastro)"],
  ["vendas", "Vendas e estoque (geladeira)"],
  ["custos", "Custos de material e margem"],
  ["pedidos", "Pedidos da loja"],
  ["cartoes", "Conferir cartões (InfinitePay) todo mês"],
  ["comissao", "Comissão por barbeiro"],
  ["clientes", "Clientes e mensalidades"],
  ["apagar", "Apagar cliente ou pagamento"],
  ["avisos", "Avisos e cupons"],
  ["pessoas", "Aniversários, a receber e repetidos"],
  ["avaliacoes", "Avaliações"],
  ["pontos", "Pontos e resgates"],
  ["presente", "Presente para amigo"],
  ["desafio", "Desafio do mês"],
  ["equipe", "Barbeiros e horários"],
  ["permissoes", "Permissões do barbeiro"],
  ["avisos-equipe", "Avisos para a equipe"],
  ["servicos", "Serviços e preços"],
  ["produtos", "Produtos e estoque"],
  ["metas", "Comissão e metas"],
  ["horario", "Horário e regras da agenda"],
  ["mensagens", "Mensagens"],
  ["duvidas", "Editar as Dúvidas"],
  ["termos", "Termos e privacidade"],
  ["migrar", "Levar clientes e pontos da fase de teste"],
];
const KEYS = RECEP_PERMS.map(([k]) => k);

export const isRecepPanel = (u) => !!(u && u.role === "barbeiro" && u.salesOnly && u.panel && u.active !== false);
export function recepPerms(u) {
  const p = u?.panelPerms || {};
  return Object.fromEntries(KEYS.map((k) => [k, p[k] !== false]));
}
export function cleanRecepPerms(b) {
  const out = {};
  for (const k of KEYS) if (b && b[k] === false) out[k] = false;
  return out;
}
/** Usuário da recepção visto pelo servidor como dono (com as permissões). saveUser desfaz isso. */
export function asOwnerView(u) {
  return { ...u, role: "dono", __recep: true, __role: u.role, __perms: recepPerms(u) };
}
export function stripView(u) {
  if (!u || !u.__recep) return u;
  const { __recep, __role, __perms, ...rest } = u;
  return { ...rest, role: __role };
}

/** Qual permissão a rota de dono exige da recepção: null = livre, "never" = nunca, ou lista (basta uma). */
export function recepNeed(seg, M) {
  const w = M !== "GET";
  if (seg[0] === "staff" && seg[1] === "sales" && M === "POST") return ["vender"];
  if (seg[0] !== "admin") return null;
  const s = seg[1];
  if (s === "recovery-codes" || s === "backup" || (s === "team" && seg[2] === "me")) return "never";
  if (s === "payouts" || s === "vales") return ["pagar"];
  if (s === "custos") return ["custos"];
  if (s === "resumo") return null;
  if (s === "plano-dias") return M === "GET" ? null : "never";
  if (s === "cartoes") return seg[2] === "settings" ? "never" : ["cartoes"];
  if (s === "sales") return ["vendas"];
  if (s === "fiado") return w ? ["clientes", "pessoas"] : null;
  if (s === "closedby" || s === "referred-by") return ["clientes"];
  if (s === "metas-planos" || s === "faturamento") return ["lucro"];
  if (s === "money-settings" || s === "rate") return w ? ["metas"] : null;
  if (s === "commission") return ["comissao", "pagar"];
  if (s === "atendimentos") return ["atendimentos"];
  if (s === "orders") return ["pedidos"];
  if (s === "ratings") return ["avaliacoes"];
  if (s === "products" || s === "prodcats") return w ? ["produtos"] : null;
  if (s === "points-settings") return w ? ["pontos"] : null;
  if (s === "challenge") return w ? (seg[2] === "credit" ? ["presente", "desafio", "cartoes"] : ["presente", "desafio"]) : null;
  if (s === "leads") return w ? ["presente", "clientes"] : null;
  if (s === "campaigns") return ["avisos", "avisos-equipe"];
  if (s === "migrar") return ["migrar"];
  if (s === "terms") return w ? ["termos"] : null;
  if (s === "faq") return w ? ["duvidas"] : null;
  if (s === "team") return w ? ["equipe"] : null;
  if (s === "agenda-settings") return w ? ["horario", "servicos", "presente", "permissoes"] : null;
  if (s === "media") return seg[2] === "logo" && w ? "never" : w ? ["servicos", "produtos"] : null;
  if (s === "messages") return w ? ["mensagens"] : null;
  if (s === "clients" && M === "DELETE") return ["apagar"];
  return null;
}
export function recepAllowed(me, seg, M) {
  if (!me?.__recep) return true;
  const need = recepNeed(seg, M);
  if (!need) return true;
  if (need === "never") return false;
  return need.some((k) => me.__perms[k]);
}
