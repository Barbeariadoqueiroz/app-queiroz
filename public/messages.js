// Textos das mensagens, editáveis pelo dono em Painel > Mensagens.
// Usado no servidor (lib/api.mjs) e no app (app.js), para os dois montarem o texto igual.
//
// Códigos: o dono escreve {cliente} e o app troca pelo primeiro nome de quem recebe.

export const CODES = [
  { code: "{cliente}", desc: "primeiro nome do cliente", example: "João" },
  { code: "{nome_completo}", desc: "nome completo", example: "João Silva" },
  { code: "{plano}", desc: "nome do plano", example: "Plano Corte" },
  { code: "{valor}", desc: "valor da mensalidade", example: "R$ 100,00" },
  { code: "{vencimento}", desc: "dia que vence", example: "08/12/2026" },
  { code: "{link}", desc: "link do app", example: "https://barbeariadoqueiroz.com.br/app" },
  { code: "{dias}", desc: "dias sem vir", example: "32" },
  { code: "{barbeiro}", desc: "barbeiro do horário", example: "Marcos" },
  { code: "{data}", desc: "data do horário", example: "sábado, 12/12" },
  { code: "{horario}", desc: "hora do horário", example: "15h" },
  { code: "{servico}", desc: "serviço marcado", example: "Corte" },
  { code: "{barbearia}", desc: "nome da barbearia", example: "Barbearia do Queiroz" },
  { code: "{pontos}", desc: "pontos ganhos", example: "200" },
];

// Grupos e mensagens, na ordem em que aparecem na tela.
// `when` explica quando sai; `soon` = ainda não funciona no app (ex.: oferta de bebida).
export const TEMPLATES = [
  { group: "Mensalidade (Pix)", items: [
    { id: "pix_a_vencer", title: "Lembrete antes do vencimento", when: "Dia 5 a 7, para quem ainda não pagou o mês.",
      codes: ["{cliente}", "{nome_completo}", "{plano}", "{valor}", "{vencimento}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! Lembrete da {barbearia}: a mensalidade do seu plano ({valor}) vence dia 8. Você paga no Pix pelo app, com confirmação na hora: {link}" },
    { id: "pix_vence_hoje", title: "Vence hoje", when: "Dia 8.",
      codes: ["{cliente}", "{nome_completo}", "{plano}", "{valor}", "{vencimento}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! A mensalidade do seu plano na {barbearia} ({valor}) vence hoje. Pague pelo app: {link}" },
    { id: "pix_atrasado", title: "Atrasado", when: "Dias 9 a 11.",
      codes: ["{cliente}", "{nome_completo}", "{plano}", "{valor}", "{vencimento}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! A mensalidade do seu plano ({valor}) está em atraso. Até o dia 11 você agenda normalmente; a partir do dia 12 o plano fica pausado. Pague pelo app: {link}" },
    { id: "pix_pausado", title: "Plano pausado", when: "Dia 12 em diante.",
      codes: ["{cliente}", "{nome_completo}", "{plano}", "{valor}", "{vencimento}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! Seu plano na {barbearia} está pausado por falta de pagamento. Assim que pagar pelo app, ele volta na hora: {link}" },
  ] },
  { group: "Acesso ao app", items: [
    { id: "convite_app", title: "Convite para entrar no app", when: "Quando você envia o acesso a um cliente novo.",
      codes: ["{cliente}", "{nome_completo}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! A {barbearia} agora tem app. Por ele você vê o seu plano e paga a mensalidade no Pix, com confirmação na hora.\n\nEntre por este link e crie um código de 4 números: {link}\nO link vale por 7 dias. Depois é só entrar com o seu celular e o código." },
    { id: "novo_codigo", title: "Trocar o código", when: "Quando o cliente esqueceu o código.",
      codes: ["{cliente}", "{nome_completo}", "{link}", "{barbearia}"],
      text: "Olá, {cliente}! Aqui está o link para criar um novo código de acesso no app da {barbearia}: {link}\nO link vale por 7 dias." },
  ] },
  { group: "Avisos no celular (agenda)", items: [
    { id: "lembrete_horario", title: "Lembrete antes do horário", when: "Notificação no celular, antes do horário marcado.",
      codes: ["{cliente}", "{barbeiro}", "{data}", "{horario}", "{servico}", "{barbearia}"],
      text: "Oi, {cliente}! Seu horário com o {barbeiro} é hoje às {horario}. Esperamos você na {barbearia}!" },
    { id: "agradecimento_primeira", title: "Agradecimento na primeira visita", when: "Notificação quando o barbeiro finaliza o primeiro atendimento do cliente. Vai junto com o pedido de avaliação, numa mensagem só.",
      codes: ["{cliente}", "{nome_completo}", "{barbeiro}", "{servico}", "{barbearia}"],
      text: "Muito obrigado pela preferência, {cliente}! Foi um prazer receber você na {barbearia}. Conte para a gente como foi com o {barbeiro}. Sua opinião é muito importante." },
    { id: "pedido_avaliacao", title: "Pedido de avaliação", when: "Notificação quando o barbeiro finaliza o atendimento (da 2ª visita em diante).",
      codes: ["{cliente}", "{nome_completo}", "{barbeiro}", "{servico}", "{barbearia}"],
      text: "Oi, {cliente}! Como foi seu atendimento com o {barbeiro}? Sua opinião é importante. Nos avalie agora." },
    { id: "aniversario", title: "Feliz aniversário", when: "Notificação no dia do aniversário, às 10h, junto com os pontos de presente.",
      codes: ["{cliente}", "{nome_completo}", "{pontos}", "{barbearia}"],
      text: "Feliz aniversário, {cliente}! A {barbearia} deu {pontos} pontos de presente para você. Aproveite!" },
    { id: "oferta_bebida", title: "Oferta de bebida durante o atendimento", when: "Notificação alguns minutos depois que o barbeiro toca Iniciar atendimento. Abre o catálogo de bebidas. No máximo uma vez por visita. Sai na primeira checagem depois do prazo (pode atrasar uns minutos).",
      codes: ["{cliente}", "{barbeiro}", "{barbearia}"],
      text: "E aí, {cliente}, que tal uma bebida gelada enquanto o {barbeiro} finaliza? Toque aqui, escolha e a gente leva até você." },
    { id: "convite_avisos", title: "Janela \"Quer receber avisos?\" no app", when: "Aparece sozinha quando o cliente abre o app e ainda não ligou os avisos (frequência logo abaixo, em Prazos).",
      codes: ["{cliente}", "{pontos}", "{barbearia}"],
      text: "Ative o aviso e ganhe {pontos} pontos, {cliente}! Você recebe bônus, cupons de desconto e novidades da {barbearia} em primeira mão, além do lembrete antes do seu horário." },
    { id: "ausencia_avulso", title: "Convite para quem sumiu (avulso)", when: "Cliente sem plano que passou do prazo sem vir. Sai 1x por dia, às 10h, só se ele não tiver horário marcado.",
      codes: ["{cliente}", "{nome_completo}", "{dias}", "{link}", "{barbearia}"],
      text: "Sentimos sua falta, {cliente}! Já faz {dias} dias desde o seu último corte. Que tal dar um trato no visual? Agende pelo app: {link}" },
    { id: "ausencia_assinante", title: "Convite para quem sumiu (assinante)", when: "Assinante que passou do prazo sem usar o plano. Sai 1x por dia, às 10h, só se ele não tiver horário marcado.",
      codes: ["{cliente}", "{nome_completo}", "{dias}", "{plano}", "{link}", "{barbearia}"],
      text: "Oi, {cliente}! Seu {plano} está ativo e faz {dias} dias que você não vem. Aproveita, que já está pago! Agende pelo app: {link}" },
  ] },
];

export const SETTINGS = [
  { id: "lembreteMinutos", label: "Avisar quanto tempo antes do horário", unit: "minutos", min: 15, max: 1440, value: 60 },
  { id: "bebidaMinutos", label: "Oferecer bebida depois do início do atendimento", unit: "minutos (0 = não oferecer)", min: 0, max: 60, value: 5 },
  { id: "perguntarAvisosDias", label: "Perguntar ao cliente se quer ligar os avisos", unit: "a cada X dias até ele ligar (0 = não perguntar)", min: 0, max: 30, value: 1 },
  { id: "ausenciaDiasAvulso", label: "Convite para avulso depois de", unit: "dias sem vir", min: 7, max: 365, value: 30 },
  { id: "ausenciaDiasAssinante", label: "Convite para assinante depois de", unit: "dias sem vir", min: 3, max: 90, value: 10 },
  { id: "ausenciaRepetirDias", label: "Se continuar sem vir, mandar de novo depois de", unit: "dias (0 = não repetir)", min: 0, max: 365, value: 0 },
];

const ALL = TEMPLATES.flatMap((g) => g.items);
export const MAX_TEXT = 700;

export function defaults() {
  return {
    texts: Object.fromEntries(ALL.map((t) => [t.id, t.text])),
    settings: Object.fromEntries(SETTINGS.map((s) => [s.id, s.value])),
  };
}

/** Junta o que o dono salvou com os padrões (mensagem nova ganha o texto padrão). */
export function merge(saved) {
  const d = defaults();
  const texts = { ...d.texts };
  const settings = { ...d.settings };
  for (const t of ALL) if (typeof saved?.texts?.[t.id] === "string" && saved.texts[t.id].trim()) texts[t.id] = saved.texts[t.id];
  for (const s of SETTINGS) if (Number.isInteger(saved?.settings?.[s.id])) settings[s.id] = saved.settings[s.id];
  return { texts, settings };
}

/** Valida o que veio da tela. Devolve { texts, settings } limpos ou lança Error com a mensagem para o dono. */
export function validate(input) {
  const out = { texts: {}, settings: {} };
  for (const t of ALL) {
    const v = input?.texts?.[t.id];
    if (v === undefined) continue;
    const s = String(v).replace(/\r\n/g, "\n").trim();
    if (!s) throw new Error(`A mensagem “${t.title}” está vazia.`);
    if (s.length > MAX_TEXT) throw new Error(`A mensagem “${t.title}” passou de ${MAX_TEXT} letras.`);
    const unknown = (s.match(/\{[^{}\s]*\}/g) || []).filter((c) => !t.codes.includes(c));
    if (unknown.length) throw new Error(`Na mensagem “${t.title}”, o código ${unknown[0]} não existe aqui. Use: ${t.codes.join(" ")}`);
    out.texts[t.id] = s;
  }
  for (const s of SETTINGS) {
    const v = input?.settings?.[s.id];
    if (v === undefined || v === "") continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < s.min || n > s.max) throw new Error(`“${s.label}”: use um número entre ${s.min} e ${s.max}.`);
    out.settings[s.id] = n;
  }
  return out;
}

/** Troca os códigos pelos valores. Código sem valor fica vazio, para nunca chegar "{cliente}" ao cliente. */
export function fill(text, vars) {
  return String(text).replace(/\{([a-z_]+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ""));
}

export const exampleVars = () => Object.fromEntries(CODES.map((c) => [c.code.slice(1, -1), c.example]));
