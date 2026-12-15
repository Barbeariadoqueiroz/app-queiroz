// Dúvidas (perguntas frequentes) do app do cliente e do barbeiro. O dono edita em Ajustes › Dúvidas.
export function defaultFaq() {
  return {
    cliente: [
      { q: "Por que não consigo marcar para esta semana?", a: "Quando a agenda pelo app ainda não abriu, aparece no Início a data de abertura. Antes dela você já entra, cria seu código e vê seu plano, e pode marcar horários a partir dessa data." },
      { q: "Quando vence o meu plano?", a: "Todo dia 8. O mês do plano vai do dia 8 ao dia 7 do mês seguinte. Você paga pelo app, em Início › Pagar plano, e a confirmação chega sozinha." },
      { q: "E se eu atrasar o Pix?", a: "Até o dia 8 está tudo normal. Do dia 9 ao 11 você ainda agenda, com aviso de atraso. A partir do dia 12 o plano fica pausado até pagar: dá para cortar pagando avulso." },
      { q: "Quantos cortes o plano dá?", a: "1 corte por semana pelo plano (domingo a sábado). Se quiser vir mais de uma vez na mesma semana, pode marcar: o 2º sai pelo preço avulso, e o app avisa antes de confirmar." },
      { q: "Como cancelo ou remarco?", a: "Em Horários, toque no horário e escolha Remarcar ou Cancelar. Até 2 horas antes é livre e o corte da semana volta. Depois disso, quem é assinante perde o corte da semana." },
      { q: "Paguei adiantado e cancelei. E o dinheiro?", a: "Se cancelou a tempo, você escolhe: crédito no app para o próximo horário ou o dinheiro de volta. Fora do prazo, o valor não volta." },
      { q: "Como funcionam os pontos?", a: "Você ganha pontos pagando a mensalidade, pagando o Pix até o dia 8, avaliando o atendimento, indicando amigos e no aniversário. Troque na aba Pontos e mostre o código no balcão. Os pontos vencem depois de um tempo, o app avisa antes." },
      { q: "Como presenteio um amigo?", a: "Na aba Indique, toque em Presentear um amigo e mande pelo WhatsApp. Ele ganha desconto no 1º corte e não paga nada a mais por isso. Se ele assinar o plano, você ganha desconto na sua mensalidade." },
      { q: "O que é \"pagar junto com o plano\"?", a: "Se a barbearia liberou para você, dá para pegar bebida ou produto e pagar junto no Pix do plano do dia 8, até o seu limite. Você vê o valor em Início › Minha conta na barbearia." },
      { q: "Meu plano é no cartão. Muda alguma coisa?", a: "A cobrança do cartão continua automática todo dia 8. O que você pegar para pagar junto com o plano é pago à parte, na barbearia." },
      { q: "Como cancelo meu plano?", a: "Na tela inicial, toque em \"Cancelar meu plano\" (embaixo do seu plano). Ele continua valendo até o dia 7 e, a partir do dia 8, os cortes passam a ser avulsos. No cartão, a barbearia cancela a cobrança. Mudou de ideia? Toque em \"Quero continuar no plano\" antes do dia 8." },
      { q: "Como troco meu código de entrar?", a: "Toque no ? no topo, desça até o fim e toque em Trocar meu código. Digite o código atual e o novo (4 números). Esqueceu o código? Na tela de entrar, toque em Esqueci meu código e a barbearia manda um link novo." },
    ],
    barbeiro: [
      { q: "Como vejo quanto vou ganhar?", a: "Na aba Comissão: o que já ganhou no período, os recebimentos e a tabela \"Quanto eu ganho\" por serviço e produto." },
      { q: "Como funciona o corte do plano na comissão?", a: "O valor do plano é dividido por 4 cortes no mês. Se o cliente vier 5 vezes, divide por 5. Cada barbeiro ganha pelos cortes que fez." },
      { q: "Como peço um vale?", a: "Fale com o dono. O vale é um adiantamento e é descontado no próximo acerto. Você vê os seus em Comissão › Meus recebimentos." },
      { q: "Onde vejo o recibo do que recebi?", a: "Comissão › Meus recebimentos. Toque em Recibo no pagamento: aparecem os cortes, os serviços extras e os produtos daquele acerto, com a quantidade e o total. Para achar um pagamento antigo, toque no período e escolha as datas no calendário." },
      { q: "Como funciona a meta de clientes no plano?", a: "Cada cliente novo que você trouxe e que paga o 1º mês do plano conta na sua meta. Bateu a meta no mês do plano (dia 8 ao 7), ganha o bônus. Se o cliente veio indicado por outro cliente, conta para o cliente, não para a meta." },
      { q: "Como cadastro um cliente novo?", a: "Na Agenda, toque em Encaixar ou Fechar um horário. No campo Cliente, digite o nome e, se não achar, toque em + Cliente novo. Coloque nome e celular. Se ele veio indicado por um cliente, coloque o código de quem indicou." },
      { q: "Como registro uma venda?", a: "Na aba Vender, escolha os produtos e para quem é: o cliente na cadeira, outro cliente ou sem cadastro. A comissão do produto entra para você." },
      { q: "O cliente chegou atrasado ou não veio. E agora?", a: "Abra o horário na Agenda e marque Faltou, ou ajuste. Assinante que falta sem cancelar perde o corte da semana." },
      { q: "Como troco meu código de entrar?", a: "Toque no ? no topo, desça até o fim e toque em Trocar meu código. Digite o código atual e o novo (4 números). Esqueceu? Peça ao dono um link de acesso novo." },
    ],
    dono: [
      { q: "Quero cadastrar na equipe alguém que já era cliente. E o celular?", a: "Abra a ficha dele em Clientes e toque em Desativar (o histórico fica guardado). Depois cadastre em Equipe › Barbeiros e horários (ou + Recepção) com o mesmo celular. Cadastro de cliente apagado ou desativado não segura mais o número." },
      { q: "Onde vejo quanto entrou no mês e quanto falta para a meta?", a: "Dinheiro › Resumo do mês. Mostra a meta de planos (% e quanto falta), o total que já entrou e o previsto até o dia 7, os clientes de plano (previsto, pagaram, faltam pagar) e os avulsos (atendidos e marcados), além das vendas de produtos. O botão do olho esconde os valores (fica salvo no aparelho)." },
      { q: "Um cliente tem plano diferente (ex.: 2 cortes por mês). Como faço?", a: "Abra a ficha do cliente › Plano e pagamento. Em Valor diferente coloque o que ele paga e em Cortes do plano escolha Diferente para este cliente, com quantos cortes e se é por mês (dia 8 a 7) ou por semana. Os outros clientes continuam no padrão (1 por semana, o 5º do mês é cortesia). No plano por mês o cliente usa no máximo 1 corte por semana. Passou da quantidade, o corte sai como avulso. Para a comissão, cada corte do plano vale o valor do plano dividido pelos cortes (ex.: R$40 ÷ 2 = R$20)." },
      { q: "O pai paga o plano do filho, mas o filho tem celular e marca sozinho. Como faço?", a: "Cadastre os dois como clientes, cada um com o próprio plano e o próprio acesso. Na ficha do filho, toque em Editar e escolha em Plano pago junto com o nome de quem paga. A partir daí, o Pix de quem paga já soma o plano do outro, e na conferência de cartões aparece só quem paga (lá, confira se a cobrança veio com o valor dos dois). Se o cartão de quem paga for recusado, os dois ficam como não pagos." },
      { q: "Como troco a logo do app (ex.: logo de Natal)?", a: "Ajustes › Logo do app. Escolha a imagem nova (PNG com fundo transparente fica melhor), escolha como ela aparece no tema claro (com o preview do lado) e toque em Salvar. Para voltar, toque em Voltar para a logo padrão. O ícone do app já instalado na tela do celular não muda." },
      { q: "Como deixo o app só para cadastro antes de começar a agenda?", a: "Ajustes › Horário e regras da agenda › \"App abre para o cliente agendar a partir de\". Antes dessa data o cliente entra, cria o código e vê o plano, mas só marca horários a partir dela, e o app não manda avisos automáticos (aniversário, convite para quem sumiu, oferta de bebida). Deixe vazio para abrir já." },
      { q: "Como registro que um cliente pagou o plano (Pix por fora, dinheiro, cartão)?", a: "Clientes › Clientes e mensalidades, abra a ficha do cliente e use \"Registrar pagamento recebido\". Quem paga Pix pelo app não precisa: a confirmação chega sozinha." },
      { q: "Como pago os barbeiros e dou vale?", a: "Dinheiro › Pagar barbeiros e vales. Escolha o barbeiro e toque no período: abre um calendário (passe o mês com ‹ › e toque no 1º e no último dia) ou use os atalhos Esta semana, Semana passada, Este mês, Mês passado e Mês do plano. Cada atendimento aparece com um quadrado para marcar: use Só plano, Só avulso ou Marcar tudo, e o total soma só os marcados (o resto fica em aberto). Marque os vales que quer descontar e toque em Registrar pagamento. Para dar vale, use o botão de vale na mesma tela. Errou? Em Já pagos tem Desfazer pagamento." },
      { q: "Como vejo e mando o recibo de um pagamento?", a: "Dinheiro › Pagar barbeiros e vales › Já pagos › Ver recibo. Ele mostra os cortes e atendimentos, os serviços extras e os produtos vendidos, cada um com quantidade e valor, o resumo (quantos atendimentos do plano e avulsos, comissão, vales) e a linha para assinar. Dá para Enviar ao barbeiro (WhatsApp), Copiar ou Imprimir / PDF. O barbeiro também vê o recibo no app dele." },
      { q: "A recepção ganha comissão de venda?", a: "Sim. Cadastre em Equipe › + Recepção (só vendas). Ela aparece em \"Quem vendeu\" ao registrar venda e entra em Pagar barbeiros e vales, mas não aparece na agenda." },
      { q: "Como registro uma venda de bebida ou produto?", a: "Dinheiro › Registrar venda. Escolha quem vendeu (barbeiro, recepção ou Barbearia, que não gera comissão) e o comprador. Vendeu errado? Em Vendas e estoque toque em Desfazer venda." },
      { q: "O que é CMV e o botão \"Comprei\"?", a: "Dinheiro › Custos de material e margem. CMV é quanto de material (café, lâmina, gola…) sai por cliente. Sempre que comprar material, toque em Comprei no item e coloque quanto pagou e quantos vieram: o custo por cliente e a margem do mês se recalculam sozinhos. O app avisa no Início se o CMV passar do limite ou a margem cair." },
      { q: "Como funciona a meta de planos?", a: "No Início, o quadro Meta de planos mostra quanto os planos ativos somam por mês e quanto falta para o próximo degrau (R$10, 13, 16 e 19 mil). Cada barbeiro tem a meta de clientes novos no plano; o bônus e os degraus se mudam em Ajustes › Comissão e metas." },
      { q: "Como funciona o Presente para amigo?", a: "Clientes › Presente para amigo. O cliente manda o link pelo WhatsApp, o amigo ganha preço especial no 1º corte e quem indicou ganha desconto na mensalidade quando o amigo paga o 1º mês. Os pedidos do link aparecem ali e no Início: toque em Cadastrar." },
      { q: "O que são os \"Descontos a dar\"?", a: "Clientes › Presente para amigo. Cliente de Pix tem o desconto abatido sozinho no próximo Pix. Cliente de cartão não: dê o desconto à mão e toque em Já dei." },
      { q: "Como libero \"pagar junto com o plano\" (fiado)?", a: "Na ficha do cliente, ligue \"Pagar junto com o plano\" e defina o limite. O valor vai junto no Pix do plano do dia 8. Cliente de cartão paga à parte. Em Clientes › Aniversários, a receber e repetidos você vê quem deve." },
      { q: "Apareceu \"Devoluções para fazer\". O que faço?", a: "Um cliente pagou adiantado, cancelou a tempo e pediu o dinheiro de volta. Faça o estorno no app da InfinitePay e depois toque em Já devolvi para avisar o cliente." },
      { q: "Como mudo preços, serviços e o 1º corte de R$20?", a: "Ajustes › Serviços e preços para os serviços. O preço do 1º corte fica em Clientes › Presente para amigo (ou Ajustes › Horário e regras da agenda)." },
      { q: "Como mando um aviso para os clientes ou para a equipe?", a: "Clientes › Avisos e cupons para clientes (todos, assinantes, um cliente ou quem veio no dia). Equipe › Avisos para a equipe para os barbeiros." },
      { q: "Como edito estas dúvidas?", a: "Ajustes › Dúvidas (perguntas frequentes). Tem as do cliente, do barbeiro e estas do dono." },
      { q: "Meu código de dono pode ter 6 números?", a: "Pode ter 4 ou 6, você escolhe. Com 6 fica mais seguro, porque o dono vê tudo (dinheiro, comissão, clientes). Clientes e barbeiros usam 4. Para trocar: Ajustes › Trocar meu código." },
      { q: "Como troco meu código?", a: "Ajustes › Trocar meu código. Digite o código atual e o novo (4 ou 6 números). Ao trocar, os outros aparelhos que estavam com o seu acesso aberto saem e precisam entrar de novo." },
      { q: "Cadastrei um cliente com apelido. Como pego o nome completo?", a: "Quem tem nome de uma palavra só (ex.: Vitu, Kenzo) é obrigado a escrever o nome completo ao entrar no app, antes de usar. Para pedir também de quem tem apelido com duas palavras (ex.: Dg Rafael), abra a ficha e marque Pedir o nome completo no próximo acesso. Quando ele preencher, a ficha muda sozinha e aparece um aviso no seu Início." },
      { q: "Como confiro os cartões todo mês?", a: "A InfinitePay cobra o cartão no dia 8, mas não avisa o app. A partir do dia 9 (você muda o dia em Dinheiro › Conferir cartões) aparece a tarefa no Início, para você e para a recepção, se liberada. Abra o app da InfinitePay (Planos e Assinaturas) e confira um por um: marque o quadrado de quem pagou ou toque em Recusado se o cartão não passou. A tarefa só fica concluída quando todos estiverem conferidos, e fica registrado quem conferiu cada um." },
      { q: "Como cancelo o plano de um cliente?", a: "Na ficha do cliente, toque em \"Cancelar plano no fim do mês\" (2 toques). O plano vale até o dia 7 e no dia 8 vira avulso sozinho, sem perder os cortes que ele já pagou. Se ele paga no cartão, cancele também a assinatura na InfinitePay: o app cria a tarefa para lembrar. O próprio cliente também pode cancelar pelo app; aí chega um aviso para você e para a recepção. Dá para desfazer na ficha até o dia 8." },
      { q: "O que é \"Tarefas a concluir\"?", a: "Dia a dia › Tarefas a concluir. Junta o que precisa ser feito à mão: cancelar assinatura na InfinitePay quando alguém cancela o plano, tarefas que você criar e os outros avisos (cartões, devoluções, pedidos). Toque em Concluí quando fizer: fica registrado quem fez e quando. Você e a recepção veem a mesma lista." },
      { q: "Como dou acesso ao painel para a recepção?", a: "Equipe › Barbeiros e horários › + Recepção (ou toque na recepção que já existe). Ligue Entra no painel, coloque o celular e desmarque o que ele não pode ver ou fazer. Salve e toque em Mandar link de acesso: ele cria um código de 4 números. As vendas dele já saem com o nome dele, e ele nunca mexe nas próprias permissões nem no seu código. As Dúvidas dele ficam em Ajustes › Dúvidas › Recepção." },
      { q: "Esqueci meu código de dono. E agora?", a: "Na tela de entrar, toque em Sou o dono: esqueci meu código. Use um dos códigos de recuperação que você guardou ao criar o acesso (cada um vale uma vez) e crie o código novo (4 ou 6 números). Se ainda estiver logado em algum aparelho, antes vá em Ajustes › Trocar meu código › Gerar novos códigos de recuperação." },
    ],
    // Recepção com painel: cada pergunta com "perm" só aparece se o dono liberou essa área para ele
    recepcao: [
      { q: "O que eu posso ver no painel?", a: "Você vê a Agenda do dia, as Dúvidas e o Trocar meu código, e as outras telas que o dono liberou para a recepção. O que não aparece no menu é porque o dono não liberou. Quem muda isso é só o dono, em Equipe › Barbeiros e horários › Recepção." },
      { q: "Como entro no app?", a: "Com o seu celular e o seu código de 4 números, criado pelo link que o dono mandou no WhatsApp. Esqueceu? Peça ao dono um link novo. Para trocar o código: Ajustes › Trocar meu código." },
      { q: "Como encaixo um cliente na agenda?", a: "Na Agenda do dia, toque em Encaixar ou num horário livre. Escolha o barbeiro, o cliente (ou + Cliente novo) e os serviços. Cliente novo pode vir com o código de quem indicou." },
      { q: "Como registro uma venda?", a: "Dinheiro › Registrar venda. Em Quem vendeu, já vem o seu nome: a comissão da venda fica com você. Escolha o comprador (cliente, sem cadastro ou na cadeira) e como pagou.", perm: "vender" },
      { q: "Como desfaço uma venda errada?", a: "Dinheiro › Vendas e estoque, toque na venda e em Desfazer venda (2 toques). O estoque volta e o valor sai do balanço e da comissão.", perm: "vendas" },
      { q: "Como vejo quem pagou o plano e quem está atrasado?", a: "Clientes › Clientes e mensalidades. Lá aparecem os pagos, os atrasados e quem ainda não pagou. Pagamento recebido fora do app: abra a ficha e toque em Registrar pagamento.", perm: "clientes" },
      { q: "Chegou um pedido pelo link de presente. O que faço?", a: "Clientes › Presente para amigo. Chame no WhatsApp, marque o horário e toque em Cadastrar: o cliente já nasce com a indicação ligada. O 1º corte sai por R$20.", perm: "presente" },
      { q: "Como lanço uma compra de material (café, lâmina, copo)?", a: "Dinheiro › Custos de material e margem. No item, toque em Comprei e coloque o valor pago e a quantidade.", perm: "custos" },
      { q: "Como pago os barbeiros ou dou um vale?", a: "Dinheiro › Pagar barbeiros e vales. Escolha o barbeiro e toque no período para abrir o calendário (ou use os atalhos). Marque os atendimentos que vai pagar (Só plano, Só avulso ou Marcar tudo) e toque em Registrar pagamento. Vale é adiantamento: desconta no próximo acerto. O recibo de cada pagamento fica em Já pagos › Ver recibo.", perm: "pagar" },
      { q: "O que é a tarefa de conferir os cartões?", a: "Todo mês, a partir do dia 9, aparece no Início: 💳 Conferir os cartões na InfinitePay. A InfinitePay cobra o cartão no dia 8, mas não avisa o app. Abra o app da InfinitePay (Planos e Assinaturas) e, em Dinheiro › Conferir cartões, confira cliente por cliente: marque o quadrado de quem pagou ou toque em Recusado. A tarefa só termina quando todos estiverem conferidos.", perm: "cartoes" },
      { q: "O que é \"Tarefas a concluir\"?", a: "Dia a dia › Tarefas a concluir. É a lista do que precisa ser feito à mão, por exemplo cancelar a assinatura na InfinitePay quando um cliente cancela o plano. Quando fizer, toque em Concluí: o dono vê quem fez e quando. Você também pode criar uma tarefa nova." },
      { q: "Um cliente quer cancelar o plano. O que eu faço?", a: "Na ficha do cliente, toque em \"Cancelar plano no fim do mês\". O plano vale até o dia 7 e no dia 8 vira avulso sozinho. Se ele paga no cartão, cancele a assinatura na InfinitePay e marque a tarefa como concluída.", perm: "clientes" },
      { q: "Como mando um aviso para os clientes?", a: "Clientes › Avisos e cupons. Escreva o texto, escolha para quem e mande agora ou agende.", perm: "avisos" },
    ],
  };
}

const clean = (list) => (Array.isArray(list) ? list : []).map((x) => ({ q: String(x?.q || "").trim().slice(0, 160), a: String(x?.a || "").trim().slice(0, 1500), ...(typeof x?.perm === "string" && /^[a-z-]{2,20}$/.test(x.perm) ? { perm: x.perm } : {}) })).filter((x) => x.q && x.a).slice(0, 40);

export async function faqRoutes(req, store, seg, M, { json, body, requireUser, HttpError }) {
  const get = async () => ({ ...defaultFaq(), ...((await store.get("settings/faq")) || {}) });
  if (seg[0] === "faq" && M === "GET") {
    const u = await requireUser(req, store);
    const f = await get();
    if (u.__recep) return json({ items: (f.recepcao || []).filter((x) => !x.perm || u.__perms[x.perm] !== false) });
    return json({ items: u.role === "barbeiro" ? f.barbeiro : u.role === "dono" ? f.dono : f.cliente });
  }
  if (seg[0] === "admin" && seg[1] === "faq") {
    await requireUser(req, store, "dono");
    if (M === "GET") return json(await get());
    if (M === "PUT") {
      const b = await body(req); const cur = await get();
      const next = { cliente: b.cliente !== undefined ? clean(b.cliente) : cur.cliente, barbeiro: b.barbeiro !== undefined ? clean(b.barbeiro) : cur.barbeiro, recepcao: b.recepcao !== undefined ? clean(b.recepcao) : cur.recepcao, dono: b.dono !== undefined ? clean(b.dono) : cur.dono, updatedAt: new Date().toISOString() };
      await store.set("settings/faq", next); return json(next);
    }
    if (M === "POST" && seg[2] === "reset") { await store.del("settings/faq"); return json(await get()); }
    throw new HttpError(405, "Método não permitido.");
  }
  return null;
}
