// Telas do dono: avaliações, pontos e resgates, desafio do mês, termos, e extras da ficha do cliente.
let U;
export function initDonoExtras(ui) { U = ui; return { ownerRatings, ownerPoints, ownerChallenge, ownerGift, ownerFaq, ownerTerms, clientExtras, ownerMigrate, ownerLogo }; }

const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);
const d2 = (iso) => (iso || "").slice(0, 10).split("-").reverse().join("/");

async function ownerRatings(el) {
  const r = await U.api("GET", "/admin/ratings");
  el.innerHTML = `<h2 class="page-h">Avaliações</h2>
    <p class="note" style="margin-top:0">Só você vê. O barbeiro nunca vê a nota.</p>
    <div class="tiles">${r.barbers.map((b) => `<div class="tile" style="cursor:default"><b>${b.avg.toFixed(1).replace(".", ",")}</b><span>${U.esc(b.name)} · ${b.n} ${b.n === 1 ? "avaliação" : "avaliações"}</span></div>`).join("") || `<div class="empty">Nenhuma avaliação ainda.</div>`}</div>
    <div class="stack">${r.ratings.map((x) => `<div class="card rating ${x.stars <= 2 ? "low" : ""} ${x.seen ? "" : "unseen"}">
      <div class="plan-head"><div><b class="st">${stars(x.stars)}</b><div class="note" style="margin:2px 0 0">${U.esc(x.clientName)} · ${U.esc(x.barberName)} · ${U.esc(x.serviceNames)} · ${d2(x.date)}</div></div>
        ${x.stars <= 2 && !x.seen ? `<button class="btn small" data-seen="${U.esc(x.key)}">Vi</button>` : ""}</div>
      ${x.tags.length ? `<div class="chips-pick" style="margin-top:6px">${x.tags.map((t) => `<span class="chip off">${U.esc(t)}</span>`).join("")}</div>` : ""}
      ${x.text ? `<p style="margin:8px 0 0">“${U.esc(x.text)}”</p>` : ""}
      ${x.photos.length ? `<div class="photos" style="margin-top:8px">${x.photos.map((p) => `<a class="ph" href="/api/admin/photos/${p}" target="_blank" rel="noopener"><img src="/api/admin/photos/${p}" alt="Foto do cliente" loading="lazy"></a>`).join("")}</div>` : ""}
    </div>`).join("")}</div>`;
  el.querySelectorAll("[data-seen]").forEach((b) => (b.onclick = async () => { await U.api("POST", `/admin/ratings/${encodeURIComponent(b.dataset.seen)}/seen`); ownerRatings(el); }));
}

async function ownerPoints(el) {
  const [ps, rd] = await Promise.all([U.api("GET", "/admin/points-settings"), U.api("GET", "/admin/redeem")]);
  let rewards = ps.rewards.map((r) => ({ ...r }));
  const svc = await U.api("GET", "/admin/agenda-settings").catch(() => ({ services: [] }));
  const corte = svc.services.find((s) => s.id === "corte")?.price || 4000;
  const valePt = corte / 1000; // 1 ponto vale ~ corte/1000 centavos, só para mostrar "vale R$ X"
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Pontos e resgates</h2>
      ${rd.redeem.length ? `<div class="alert red"><b>Resgates para entregar (${rd.redeem.length})</b>${rd.redeem.map((r) => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0"><span style="flex:1;min-width:160px">${U.esc(r.name)} · ${U.esc(r.reward)} · código <b>${U.esc(r.code)}</b></span>
        <button class="btn small" data-rd="${U.esc(r.key)}|done">Entreguei</button><button class="btn small ghost" data-rd="${U.esc(r.key)}|reject">Recusar</button></div>`).join("")}</div>` : ""}
      <div class="card form" id="pf">
        <label class="check"><input type="checkbox" name="enabled" ${ps.enabled ? "checked" : ""}> Programa de pontos ligado</label>
        <div class="three">
          <label>Pontos por R$ 1 (avulso)<input name="perReal" type="number" min="0" max="20" value="${ps.perReal}"></label>
          <label>Mensalidade Corte<input name="planCorte" type="number" min="0" value="${ps.plan.corte}"></label>
          <label>Mensalidade Completo<input name="planCompleto" type="number" min="0" value="${ps.plan.completo}"></label>
          <label>Pix até o dia 8<input name="pixOnTime" type="number" min="0" value="${ps.pixOnTime}"></label>
          <label>Avaliar<input name="rate" type="number" min="0" value="${ps.rate}"></label>
          <label>Indicação que assinou<input name="referral" type="number" min="0" value="${ps.referral}"></label>
          <label>Indicação que só cortou<input name="referralAvulso" type="number" min="0" value="${ps.referralAvulso ?? 50}"></label>
          <label>Aniversário<input name="birthday" type="number" min="0" value="${ps.birthday}"></label>
          <label>Ligar os avisos (1 vez)<input name="pushOn" type="number" min="0" value="${ps.pushOn ?? 50}"></label>
          <label>Validade<select name="validityMonths">${[3, 6, 9, 12, 18, 24].map((m) => `<option value="${m}" ${ps.validityMonths === m ? "selected" : ""}>${m} meses</option>`).join("")}</select></label>
        </div>
        <p class="note" style="margin:0">Referência: com o corte a ${U.brl(corte)} por 1.000 pontos, cada ponto vale cerca de ${U.brl(valePt)} para o cliente.</p>
      </div>
      <h3 style="margin:18px 0 8px">Recompensas</h3>
      <div class="card">${rewards.map((r, i) => `<div class="rw-row" data-i="${i}"><input data-f="name" value="${U.esc(r.name)}" aria-label="Nome"><input data-f="pts" type="number" min="1" value="${r.pts}" aria-label="Pontos" style="max-width:110px"><small>≈ ${U.brl(r.pts * valePt)}</small><label class="check"><input type="checkbox" data-f="active" ${r.active !== false ? "checked" : ""}> ativa</label></div>`).join("")}
        <button class="btn small ghost" id="addrw" style="margin-top:8px">+ Recompensa</button></div>
      <button class="btn block" id="save">Salvar pontos</button>`;
    el.querySelectorAll("[data-rd]").forEach((b) => (b.onclick = async () => { const [k, a] = b.dataset.rd.split("|"); try { await U.api("POST", `/admin/redeem/${encodeURIComponent(k)}/${a}`); U.toast(a === "done" ? "Entregue." : "Recusado, pontos devolvidos."); rd.redeem = rd.redeem.filter((x) => x.key !== k); draw(); } catch (e) { U.toast(e.message); } }));
    const read = () => { rewards = [...el.querySelectorAll(".rw-row")].map((row) => ({ ...rewards[+row.dataset.i], name: row.querySelector("[data-f=name]").value, pts: +row.querySelector("[data-f=pts]").value, active: row.querySelector("[data-f=active]").checked })); };
    el.querySelector("#addrw").onclick = () => { read(); rewards.push({ name: "", pts: 500, active: true }); draw(); };
    el.querySelector("#save").onclick = async () => {
      read(); const f = el.querySelector("#pf"); const v = (n) => f.querySelector(`[name=${n}]`);
      try {
        const r = await U.api("PUT", "/admin/points-settings", { enabled: v("enabled").checked, perReal: v("perReal").value, pixOnTime: v("pixOnTime").value, rate: v("rate").value, referral: v("referral").value, referralAvulso: v("referralAvulso").value, birthday: v("birthday").value, pushOn: v("pushOn").value, validityMonths: v("validityMonths").value, plan: { corte: v("planCorte").value, completo: v("planCompleto").value }, rewards });
        Object.assign(ps, r); rewards = r.rewards.map((x) => ({ ...x })); U.toast("Pontos salvos."); draw();
      } catch (e) { U.toast(e.message); }
    };
  };
  draw();
}

// Presente para amigo (indicação): permanente, separado do Desafio do mês
async function ownerGift(el) {
  const [r, ld, ag, ps] = await Promise.all([U.api("GET", "/admin/challenge"), U.api("GET", "/admin/leads").then((x) => x.leads).catch(() => []), U.api("GET", "/admin/agenda-settings").catch(() => null), U.api("GET", "/admin/points-settings").catch(() => null)]);
  const s = r.settings; const rd = s.refDiscount || { on: false, type: "fixo", value: 0 };
  const fc = ag?.firstCut || { on: true, price: 2000 };
  const money = (v) => (v / 100).toFixed(2).replace(".", ",");
  const num = (v) => Number(String(v).replace(/\./g, "").replace(",", ".")) || 0;
  el.innerHTML = `<h2 class="page-h">Presente para amigo</h2>
    <p class="note" style="margin-top:0">O cliente manda um link pelo WhatsApp. O amigo ganha desconto no 1º corte e quem indicou ganha desconto no plano se o amigo assinar. Fica sempre ligado, com ou sem Desafio do mês.</p>
    ${ld.length ? `<div class="card"><div class="label">Pedidos pelo link (${ld.length})</div>
      <ul class="history">${ld.map((l) => `<li><div><b>${U.esc(l.name)}</b><small>${l.kind === "corte" ? "Quer o 1º corte" : "Quer assinar"} · ${U.esc(l.phoneLabel)} · indicado por ${U.esc(l.referrerName)} · ${d2(l.at.slice(0, 10))}</small></div>
        <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><a class="btn small ghost" target="_blank" rel="noopener" href="${U.wa(l.phone, `Olá, ${l.name.split(" ")[0]}! Aqui é da Barbearia do Queiroz. Vi que o ${l.referrerName.split(" ")[0]} te indicou.`)}">WhatsApp</a>
        <button class="btn small" data-lok="${l.phone}">Cadastrar</button><button class="btn small ghost" data-lno="${l.phone}">Descartar</button></span></li>`).join("")}</ul>
      <p class="note" style="margin:0">“Cadastrar” cria o cliente já com a indicação ligada. Quem quer assinar: escolha o plano na ficha. Quem quer cortar: marque o horário na Agenda. Se ele assinar depois, quem indicou ganha o desconto quando ele pagar o 1º mês.</p></div>` : ""}
    <div class="card form" id="gf"><div class="label">Regras do presente</div>
      <label class="check"><input type="checkbox" id="fcon" ${fc.on ? "checked" : ""}> Amigo ganha preço especial no 1º corte</label>
      <label>Preço do 1º corte (R$)<input id="fcp" inputmode="decimal" value="${money(fc.price ?? 2000)}"></label>
      <label class="check"><input type="checkbox" id="rdon" ${rd.on ? "checked" : ""}> Quem indicou ganha desconto na mensalidade quando o amigo paga o 1º mês do plano</label>
      <div class="three" style="grid-template-columns:1fr 1fr"><label>Tipo<select id="rdtype"><option value="fixo" ${rd.type !== "pct" ? "selected" : ""}>Valor (R$)</option><option value="pct" ${rd.type === "pct" ? "selected" : ""}>% do plano</option></select></label>
      <label>Quanto<input id="rdval" inputmode="decimal" value="${rd.type === "pct" ? rd.value : money(rd.value)}"></label></div>
      ${ps ? `<label>Pontos para quem indicou, se o amigo só cortar<input id="pav" type="number" min="0" value="${ps.referralAvulso ?? 50}"></label>` : ""}
      <p class="note" style="margin:0">Pix: o desconto sai sozinho no próximo Pix do plano (fica no mínimo R$1 a pagar). Cartão: aparece abaixo em “Descontos a dar”. O 1º corte vale para cliente sem plano, novo, que nunca foi atendido.</p>
      <label>Texto na aba Indique do cliente <span class="hint">{desconto} = % off do 1º corte, {premio} = desconto de quem indica</span><textarea id="giftText" style="min-height:110px">${U.esc(s.giftText || "")}</textarea></label>
      <label>Mensagem do WhatsApp <span class="hint">{preco} = 1º corte, {preco_cheio} = preço normal, {link} = link, {codigo} = código do cliente</span><textarea id="shareText" style="min-height:120px">${U.esc(s.shareText || "")}</textarea></label>
      <button class="btn" id="gsave" type="button">Salvar</button></div>
    <div class="card"><div class="label">Descontos a dar (${(r.credits || []).length})</div>
      ${(r.credits || []).length ? `<ul class="history">${r.credits.map((c) => `<li><div><b>${U.esc(c.name)}</b><small>${c.card ? "Cartão: dar à mão (ex.: estornar parte ou abater no avulso)" : "Pix: sai sozinho no próximo Pix do plano"}</small></div>
        <span style="display:flex;gap:6px;align-items:center"><b>${U.brl(c.amount)}</b><button class="btn small ghost" data-cr="${c.uid}">Já dei</button></span></li>`).join("")}</ul>` : `<p class="note" style="margin:0">Ninguém com desconto para usar agora.</p>`}</div>
    ${r.referrals.length ? `<div class="card"><div class="label">Indicações que viraram plano este mês (${r.referrals.length})</div><ul class="history">${r.referrals.map((x) => `<li><span>${U.esc(x.name)} <small>${d2(x.date)} · ${x.status === "ok" ? "contou" : "recusada"}</small></span>
        <button class="btn small ghost" data-ref="${x.referred}|${x.status === "ok" ? 0 : 1}">${x.status === "ok" ? "Recusar (suspeita)" : "Aprovar"}</button></li>`).join("")}</ul>
      <p class="note" style="margin:0">Recusar tira os pontos, o desconto e a posição no ranking.</p></div>` : ""}`;
  el.querySelectorAll("[data-ref]").forEach((b) => (b.onclick = async () => { const [id, ok] = b.dataset.ref.split("|"); try { await U.api("POST", `/admin/challenge/referral/${r.month}/${id}`, { ok: ok === "1" }); ownerGift(el); } catch (e) { U.toast(e.message); } }));
  el.querySelectorAll("[data-lok]").forEach((b) => (b.onclick = async () => {
    try { const x = await U.api("POST", `/admin/leads/${b.dataset.lok}/ok`, {}); U.toast(x.note || "Cliente cadastrado com a indicação."); await ownerGift(el); U.openClient(x.clientId); } catch (e) { U.toast(e.message); }
  }));
  el.querySelectorAll("[data-lno]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Confirmar"; return; }
    try { await U.api("POST", `/admin/leads/${b.dataset.lno}/no`, {}); ownerGift(el); } catch (e) { U.toast(e.message); }
  }));
  el.querySelectorAll("[data-cr]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Confirmar"; return; }
    try { await U.api("POST", `/admin/challenge/credit/${b.dataset.cr}`, {}); U.toast("Desconto marcado como dado."); ownerGift(el); } catch (e) { U.toast(e.message); }
  }));
  el.querySelector("#gsave").onclick = async () => {
    const q = (id) => el.querySelector(id); const type = q("#rdtype").value; const raw = num(q("#rdval").value);
    try {
      await U.api("PUT", "/admin/challenge", { refDiscount: { on: q("#rdon").checked, type, value: type === "pct" ? Math.round(raw) : Math.round(raw * 100) }, giftText: q("#giftText").value, shareText: q("#shareText").value });
      await U.api("PUT", "/admin/agenda-settings", { firstCut: { on: q("#fcon").checked, price: Math.round(num(q("#fcp").value) * 100) } });
      if (q("#pav")) await U.api("PUT", "/admin/points-settings", { referralAvulso: q("#pav").value });
      U.toast("Salvo."); ownerGift(el);
    } catch (e) { U.toast(e.message); }
  };
}

async function ownerChallenge(el) {
  const r = await U.api("GET", "/admin/challenge");
  const s = r.settings;
  el.innerHTML = `<h2 class="page-h">Desafio do mês</h2>
    <p class="note" style="margin-top:0">Competição do mês: quem mais indicar amigos que assinaram ganha os prêmios. Conta as mesmas indicações do Presente para amigo. Desligar o desafio não desliga o presente.</p>
    <div class="card"><div class="label">Ranking de ${r.month.slice(5)}/${r.month.slice(0, 4)}</div>
      <ol class="rank">${r.ranking.length ? r.ranking.map((x) => `<li><span>${x.pos}º ${U.esc(x.name)}</span><b>${x.n}</b></li>`).join("") : "<li>Ninguém indicou ainda.</li>"}</ol>
      <p class="note">Indicação entra quando o amigo paga o 1º mês do plano. Recusar uma indicação suspeita: Clientes › Presente para amigo.</p></div>
    <div class="card form" id="cf">
      <label class="check"><input type="checkbox" name="enabled" ${s.enabled ? "checked" : ""}> Desafio ligado (aparece no app do cliente)</label>
      <label>Título<input name="title" value="${U.esc(s.title)}"></label>
      <label>Regras<textarea name="rules" style="min-height:80px">${U.esc(s.rules)}</textarea></label>
      <label>Prêmios <span class="hint">uma linha por prêmio</span><textarea name="prizes" style="min-height:110px">${U.esc(s.prizes)}</textarea></label>
      <button class="btn" id="save" type="button">Salvar desafio</button></div>`;
  el.querySelector("#save").onclick = async () => {
    const f = el.querySelector("#cf");
    try { await U.api("PUT", "/admin/challenge", { enabled: f.querySelector("[name=enabled]").checked, title: f.querySelector("[name=title]").value, rules: f.querySelector("[name=rules]").value, prizes: f.querySelector("[name=prizes]").value }); U.toast("Salvo."); } catch (e) { U.toast(e.message); }
  };
}

// Ajustes › Dúvidas: perguntas e respostas do app do cliente e do barbeiro
let FAQ_TAB = "cliente";
async function ownerFaq(el) {
  const f = await U.api("GET", "/admin/faq");
  const list = f[FAQ_TAB].map((x) => ({ ...x }));
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Dúvidas (perguntas frequentes)</h2>
      <p class="note" style="margin-top:0">Aparecem no botão “?” do topo do app. No fim tem o botão “Falar no WhatsApp”.</p>
      <div class="chips-pick" style="margin-bottom:10px">${[["cliente", "App do cliente"], ["barbeiro", "App do barbeiro"], ["recepcao", "Recepção"], ["dono", "Seu app (dono)"]].map(([k, l]) => `<button type="button" class="chip ${FAQ_TAB === k ? "" : "off"}" data-ft="${k}">${l}</button>`).join("")}</div>
      ${list.map((x, i) => `<div class="card form" data-i="${i}">
        <label>Pergunta<input data-q value="${U.esc(x.q)}"></label>
        <label>Resposta<textarea data-a style="min-height:90px">${U.esc(x.a)}</textarea></label>
        ${x.perm ? `<p class="note" style="margin:0">Só aparece se a área “${U.esc(x.perm)}” estiver liberada para a recepção.</p>` : ""}
        <div style="display:flex;gap:6px"><button type="button" class="btn small ghost" data-up ${i ? "" : "disabled"}>↑ Subir</button><button type="button" class="btn small ghost" data-down ${i < list.length - 1 ? "" : "disabled"}>↓ Descer</button><button type="button" class="btn small ghost" data-del style="margin-left:auto">Apagar</button></div></div>`).join("")}
      <button type="button" class="btn block ghost" id="fadd">+ Nova pergunta</button>
      <button type="button" class="btn block" id="fsave" style="margin-top:8px">Salvar</button>
      <button type="button" class="link" id="freset" style="margin-top:8px">Voltar às perguntas padrão</button>`;
    const read = () => el.querySelectorAll("[data-i]").forEach((c) => { const i = +c.dataset.i; list[i].q = c.querySelector("[data-q]").value; list[i].a = c.querySelector("[data-a]").value; });
    el.querySelectorAll("[data-ft]").forEach((b) => (b.onclick = () => { FAQ_TAB = b.dataset.ft; ownerFaq(el); }));
    el.querySelectorAll("[data-i]").forEach((c) => {
      const i = +c.dataset.i;
      c.querySelector("[data-up]").onclick = () => { read(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); };
      c.querySelector("[data-down]").onclick = () => { read(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(); };
      c.querySelector("[data-del]").onclick = (e) => { if (e.target.dataset.c !== "1") { e.target.dataset.c = "1"; e.target.textContent = "Confirmar"; return; } read(); list.splice(i, 1); draw(); };
    });
    el.querySelector("#fadd").onclick = () => { read(); list.push({ q: "", a: "" }); draw(); el.querySelector(`[data-i="${list.length - 1}"] [data-q]`).focus(); };
    el.querySelector("#fsave").onclick = async () => { read(); try { await U.api("PUT", "/admin/faq", { [FAQ_TAB]: list.filter((x) => x.q.trim() && x.a.trim()) }); U.toast("Salvo."); ownerFaq(el); } catch (e) { U.toast(e.message); } };
    const rs = el.querySelector("#freset");
    rs.onclick = async () => { if (rs.dataset.c !== "1") { rs.dataset.c = "1"; rs.textContent = "Confirmar: apaga as suas mudanças (todas as abas)"; return; } try { await U.api("POST", "/admin/faq/reset", {}); U.toast("Perguntas padrão de volta."); ownerFaq(el); } catch (e) { U.toast(e.message); } };
  };
  draw();
}

async function ownerTerms(el) {
  const t = await U.api("GET", "/admin/terms");
  el.innerHTML = `<h2 class="page-h">Termos e privacidade</h2>
    <div class="alert ${t.version ? "" : "red"}">${t.version ? `Versão publicada: <b>${t.version}</b>. Todo cliente aceita no primeiro acesso.` : "Ainda não publicado: por enquanto ninguém precisa aceitar. Cole os textos revisados e toque em “Publicar versão nova”."}</div>
    <div class="form card"><label>Termos de Uso e regras do clube<textarea id="tt" style="min-height:220px">${U.esc(t.terms)}</textarea></label>
    <label>Política de Privacidade<textarea id="tp" style="min-height:220px">${U.esc(t.privacy)}</textarea></label></div>
    <div class="toolbar"><button class="btn ghost" id="save">Salvar sem pedir aceite de novo</button><button class="btn" id="pub">Publicar versão nova</button></div>
    <p class="note">“Publicar versão nova” faz todos os clientes lerem e aceitarem de novo na próxima vez que abrirem o app. Use quando mudar uma regra importante.</p>`;
  const send = async (publish) => {
    try { const r = await U.api("PUT", "/admin/terms", { terms: el.querySelector("#tt").value, privacy: el.querySelector("#tp").value, publish }); U.toast(publish ? `Versão ${r.version} publicada.` : "Salvo."); ownerTerms(el); } catch (e) { U.toast(e.message); }
  };
  el.querySelector("#save").onclick = () => send(false);
  const pub = el.querySelector("#pub");
  pub.onclick = () => { if (pub.dataset.c !== "1") { pub.dataset.c = "1"; pub.textContent = "Confirmar: todos aceitam de novo"; return; } send(true); };
}

/** Parte extra da ficha do cliente: dependentes, indicação e pontos. */
function clientExtras(c, box, refresh) {
  const plans = U.plans();
  const deps = c.dependents || [];
  box.innerHTML = `<div class="section-title"><h3>Dependentes</h3></div>
    <div class="card">${deps.length ? `<ul class="history">${deps.map((d) => `<li><div><b>${U.esc(d.name)}</b><small>${U.esc(d.birthLabel || "")} · ${U.esc(d.planName)}${d.plan !== "nenhum" ? ` · ${U.brl(d.price)}` : ""}</small></div>
      <span style="display:flex;gap:6px;align-items:center">${U.chip(d.status.state)}<button class="btn small ghost" data-dep="${d.id}">Editar</button></span></li>`).join("")}</ul>` : `<p class="note" style="margin:0 0 8px">Filho ou outra pessoa que usa o celular deste cliente. Cada um tem plano, corte da semana e histórico próprios.</p>`}
      <button class="btn small ghost" id="adddep">+ Adicionar dependente</button><div id="depform"></div></div>
    <div class="section-title"><h3>Indicação e pontos</h3></div>
    <div class="card form">
      <div class="label">Indicado por <span class="hint">um só: cliente (ganha desconto e ranking) ou barbeiro (conta na meta dele)</span></div>
      <div class="chips-pick" id="ibk">${[["cli", "Um cliente"], ["bar", "Um barbeiro"], ["none", "Ninguém"]].map(([k, l]) => `<button type="button" class="chip off" data-ib="${k}">${l}</button>`).join("")}</div>
      <div id="ibcli" hidden><div style="display:flex;gap:8px"><input id="refc" placeholder="Código de quem indicou (ex.: CARLOS123)" style="text-transform:uppercase"><button type="button" class="btn small ghost" id="refs">Salvar</button></div></div>
      <div id="ibbar" hidden><select id="clby"><option value="">Carregando…</option></select></div>
      <p class="note" style="margin:0" id="ibnow"></p>
      ${c.refCode ? `<p class="note" style="margin:0">Código deste cliente para indicar amigos: <b>${U.esc(c.refCode)}</b>.</p>` : ""}
      <div id="ptsbox" class="note">Carregando pontos…</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="ptq" type="number" placeholder="Pontos (ex.: 200 ou -100)" style="max-width:190px"><input id="ptw" placeholder="Motivo (ex.: aniversário)" style="flex:1;min-width:140px"><button type="button" class="btn small" id="ptgo">Dar pontos</button></div>
    </div>`;
  const depForm = (d) => {
    const f = box.querySelector("#depform");
    f.innerHTML = `<form class="form" style="margin-top:12px" id="df">
      <label>Nome completo<input name="name" value="${U.esc(d?.name || "")}" required></label>
      <label>Nascimento<input name="birth" type="text" inputmode="numeric" placeholder="dd/mm/aaaa" maxlength="10" autocomplete="off" value="${U.esc(d?.birthLabel || "")}" required></label>
      <div class="two"><label>Plano<select name="plan"><option value="nenhum">Sem plano</option>${plans.map((p) => `<option value="${p.id}" ${d?.plan === p.id ? "selected" : ""}>${U.esc(p.name.replace("Plano ", ""))} · ${U.brl(p.price)}</option>`).join("")}</select></label>
      <label>Valor diferente<input name="price" inputmode="decimal" placeholder="vazio = preço do plano" value="${d?.customPrice ? (d.customPrice / 100).toFixed(2).replace(".", ",") : ""}"></label></div>
      <p class="note" style="margin:0">A mensalidade do dependente vence no mesmo dia 8 e o titular paga junto, num Pix só.</p>
      ${d ? `<label class="check"><input type="checkbox" name="active" checked> Ativo</label>` : ""}
      <button class="btn small" type="submit">${d ? "Salvar" : "Adicionar"}</button></form>`;
    const df = f.querySelector("#df");
    df.birth.oninput = () => { const x = df.birth.value.replace(/\D/g, "").slice(0, 8); df.birth.value = x.length > 4 ? `${x.slice(0, 2)}/${x.slice(2, 4)}/${x.slice(4)}` : x.length > 2 ? `${x.slice(0, 2)}/${x.slice(2)}` : x; };
    df.onsubmit = async (e) => {
      e.preventDefault();
      const b = { name: df.name.value, birthDate: df.birth.value, plan: df.plan.value, price: df.price.value || null };
      if (d) b.active = df.active.checked;
      try { await U.api(d ? "PUT" : "POST", `/admin/dependents/${c.id}${d ? `/${d.id}` : ""}`, b); U.toast("Salvo."); refresh(); } catch (err) { U.toast(err.message); }
    };
  };
  box.querySelector("#adddep").onclick = () => depForm(null);
  // indicado por: um só (cliente OU barbeiro OU ninguém)
  let team = [];
  const curBarber = () => (c.referredBy || c.closedBy === "none" ? "" : c.closedBy || c.createdBy || "");
  const ibKind = () => (c.referredBy ? "cli" : curBarber() ? "bar" : "none");
  let ibSel = ibKind();
  const drawIb = () => {
    box.querySelectorAll("[data-ib]").forEach((b) => b.classList.toggle("off", b.dataset.ib !== ibSel));
    box.querySelector("#ibcli").hidden = ibSel !== "cli"; box.querySelector("#ibbar").hidden = ibSel !== "bar";
    const bn = team.find((x) => x.id === curBarber());
    box.querySelector("#ibnow").innerHTML = c.referredBy ? `Agora: indicado pelo cliente <b>${U.esc(c.referredByName || "")}</b>${c.referralCounted ? " (já contou)" : " (conta quando pagar o 1º mês)"}. Não conta na meta de barbeiro.`
      : curBarber() ? `Agora: conta na meta de <b>${U.esc(bn ? bn.name.split(" ")[0] : "barbeiro")}</b>${!c.closedBy ? " (quem cadastrou)" : ""}.` : "Agora: ninguém. Não conta em meta nem em indicação.";
  };
  box.querySelectorAll("[data-ib]").forEach((b) => (b.onclick = async () => {
    ibSel = b.dataset.ib; drawIb();
    if (ibSel === "none") {
      try { if (c.referredBy) await U.api("POST", `/admin/referred-by/${c.id}`, { code: "" }); await U.api("PUT", `/admin/closedby/${c.id}`, { barberId: null }); c.referredBy = null; c.closedBy = "none"; drawIb(); U.toast("Salvo: ninguém."); } catch (e) { U.toast(e.message); }
    }
  }));
  U.api("GET", "/admin/team").then((t) => {
    team = t.team; const sel = box.querySelector("#clby"); if (!sel) return;
    const cur = curBarber();
    sel.innerHTML = `<option value="">Escolha o barbeiro</option>${t.team.filter((x) => x.active !== false).map((x) => `<option value="${x.id}" ${x.id === cur ? "selected" : ""}>${U.esc(x.name.split(" ")[0])}${x.salesOnly ? " (recepção)" : ""}</option>`).join("")}`;
    sel.onchange = async () => { if (!sel.value) return; try { await U.api("PUT", `/admin/closedby/${c.id}`, { barberId: sel.value }); c.closedBy = sel.value; c.referredBy = null; drawIb(); U.toast("Salvo."); } catch (e) { U.toast(e.message); } };
    drawIb();
  }).catch(() => {});
  drawIb();
  box.querySelectorAll("[data-dep]").forEach((b) => (b.onclick = () => depForm(deps.find((x) => x.id === b.dataset.dep))));
  box.querySelector("#refs").onclick = async () => { try { const r = await U.api("POST", `/admin/referred-by/${c.id}`, { code: box.querySelector("#refc").value }); U.toast(r.referrerName ? `Indicado por ${r.referrerName}.` : "Indicação removida."); refresh(); } catch (e) { U.toast(e.message); } };
  const loadPts = () => U.api("GET", `/admin/points/${c.id}`).then((p) => { box.querySelector("#ptsbox").innerHTML = `Saldo: <b>${p.balance.toLocaleString("pt-BR")} pontos</b>${p.entries.length ? ` · último: ${U.esc(p.entries[0].what)} (${p.entries[0].pts > 0 ? "+" : ""}${p.entries[0].pts})` : ""}`; }).catch(() => {});
  loadPts();
  box.querySelector("#ptgo").onclick = async () => { try { await U.api("POST", `/admin/points/${c.id}`, { pts: box.querySelector("#ptq").value, what: box.querySelector("#ptw").value }); U.toast("Pontos lançados."); box.querySelector("#ptq").value = ""; loadPts(); } catch (e) { U.toast(e.message); } };
}

// ---------- Levar cadastros e pontos da fase de teste para o app oficial ----------
async function ownerMigrate(el) {
  const draw = async () => {
    const r = await U.api("GET", "/admin/migrar");
    const keep = r.clients.filter((c) => !c.skip), withPts = keep.filter((c) => c.points > 0);
    const total = keep.reduce((a, c) => a + (c.points > 0 ? c.points : 0), 0);
    el.innerHTML = `<h2 class="page-h">Levar clientes, pontos e histórico para o app oficial</h2>
      ${r.preview ? `<p class="note" style="margin-top:0">Você está na <b>prévia</b>. Quando o app novo subir, o oficial vai trazer daqui os cadastros, os pontos e o histórico de cortes (atendimentos, fotos, anotações e observações) dos clientes marcados como <b>Levar</b>. Desmarque os clientes de teste (ex.: Jorge): eles ficam só aqui.</p>`
        : `<p class="note" style="margin-top:0">Traz da fase de teste (prévia) os cadastros e os pontos de quem foi marcado como "Levar", com plano, valor, cortes do plano, quem paga junto, "pagar junto com o plano", crédito, desconto de indicação e o mesmo código de indicação. O cliente é achado pelo celular; quem não existe aqui é cadastrado. Os pontos entram como um lançamento só, "Pontos da fase de teste do app". O histórico de cortes vem junto (atendimentos sem valores, anotações, observações e fotos de quem autorizou). Cada cliente só é trazido uma vez.</p>`}
      <div class="tiles"><div class="tile" style="cursor:default"><b>${keep.length}</b><span>Vão ser levados</span></div><div class="tile" style="cursor:default"><b>${total.toLocaleString("pt-BR")}</b><span>Pontos (${withPts.length} com saldo)</span></div><div class="tile" style="cursor:default"><b>${r.clients.length - keep.length}</b><span>De teste (ficam)</span></div></div>
      ${r.preview ? "" : `<div class="card"><div class="label">1º passo: configurações e equipe</div><p class="note" style="margin:4px 0 8px">Traz da prévia os serviços, preços e durações, horários, produtos e categorias, custos, comissão e metas, mensagens, termos, dúvidas, pontos, presente e as fotos. Também traz os barbeiros e a recepção (sem código: mande o link de acesso para cada um em Equipe).</p><button class="btn block ghost" id="cfg">Trazer configurações e equipe</button></div>`}
      ${!r.preview && keep.some((c) => !c.done) ? `<div class="label" style="margin:12px 0 6px">2º passo: clientes</div><button class="btn block" id="go">Trazer agora</button>` : ""}
      ${r.preview ? "" : `<div class="card" style="margin-top:12px"><div class="label">3º passo: horários já marcados</div><p class="note" style="margin:4px 0 8px">Depois dos clientes: traz os horários marcados na prévia de hoje em diante. Pagamento feito na prévia era de teste, então chega como "cobrar na barbearia". Se você atende, ligue antes "Eu também atendo" em Equipe. Pode tocar de novo sem duplicar.</p><button class="btn ghost block" id="hor">Trazer horários marcados</button><div id="horr"></div></div>`}
      ${r.preview ? "" : `<div class="card" style="margin-top:12px"><div class="label">4º passo: fechar a prévia</div><p class="note" style="margin:4px 0 8px">Depois de trazer tudo: a prévia para de aceitar agendamento e pagamento, e quem abrir o app antigo vê "O app mudou de endereço" com o botão para o app novo. Você ainda consegue entrar na prévia para consultar.</p><button class="btn ghost block" id="fpv">Carregando…</button></div>`}
      <div class="list">${r.clients.map((c) => `<div class="row" style="padding:10px 14px;align-items:center"><span><b>${U.esc(c.name)}</b><br><small>${c.phone ? `•••• ${c.phone.slice(-4)}` : "sem celular (não dá para levar)"} · ${c.points.toLocaleString("pt-BR")} pontos${c.done ? " · ✓ já trazido" : ""}</small></span>
        ${r.preview ? `<label class="check" style="margin:0"><input type="checkbox" data-m="${c.id}" ${c.skip ? "" : "checked"}> Levar</label>` : `<small>${c.skip ? "teste" : c.done ? "" : "vai"}</small>`}</div>`).join("") || `<div class="empty">Nenhum cliente na fase de teste.</div>`}</div>`;
    el.querySelectorAll("[data-m]").forEach((x) => (x.onchange = async () => { try { await U.api("POST", "/admin/migrar/marcar", { id: x.dataset.m, levar: x.checked }); draw(); } catch (e) { U.toast(e.message); } }));
    const cfg = el.querySelector("#cfg");
    if (cfg) cfg.onclick = async () => {
      if (cfg.dataset.c !== "1") { cfg.dataset.c = "1"; cfg.textContent = "Toque de novo: substitui as configurações daqui pelas da prévia"; return; }
      cfg.disabled = true; cfg.textContent = "Trazendo…";
      try { const x = await U.api("POST", "/admin/migrar/config", {}); U.toast(`Pronto: ${x.config} configurações, ${x.fotos} fotos e ${x.equipe} pessoas da equipe.`); cfg.textContent = "✓ Configurações e equipe trazidas"; }
      catch (e) { cfg.disabled = false; cfg.textContent = "Tentar de novo"; U.toast(e.message); }
    };
    const hor = el.querySelector("#hor");
    if (hor) hor.onclick = async () => {
      hor.disabled = true; hor.textContent = "Trazendo…";
      try {
        const x = await U.api("POST", "/admin/migrar/horarios", {});
        hor.textContent = "✓ Horários trazidos";
        el.querySelector("#horr").innerHTML = `<p class="note">${x.horarios} horários trazidos${x.jaTinha ? `, ${x.jaTinha} já estavam aqui` : ""}.${x.semCliente ? ` ${x.semCliente} ficaram de fora porque o cliente ainda não foi trazido (faça o 2º passo e toque de novo).` : ""}${x.semBarbeiro ? ` ${x.semBarbeiro} ficaram de fora porque o barbeiro ainda não está na agenda daqui (ligue "Eu também atendo" ou traga a equipe e toque de novo).` : ""}</p>${(x.conflitos || []).length ? `<div class="alert red">Horário em cima de outro: ${x.conflitos.map((c) => `${c.date.split("-").reverse().join("/")} ${U.esc(c.start)} ${U.esc(c.clientName)} (com ${U.esc(c.com)})`).join("; ")}. Remarque na agenda.</div>` : ""}`;
      } catch (e) { hor.disabled = false; hor.textContent = "Tentar de novo"; U.toast(e.message); }
    };
    const fpv = el.querySelector("#fpv");
    if (fpv) {
      let closed = false;
      const lbl = () => (fpv.textContent = closed ? "✓ Prévia fechada · tocar para reabrir" : "Fechar a prévia");
      U.api("GET", "/admin/migrar/previa").then((x) => { closed = x.closed; lbl(); }).catch(() => lbl());
      fpv.onclick = async () => {
        if (fpv.dataset.c !== "1") { fpv.dataset.c = "1"; fpv.textContent = closed ? "Toque de novo para reabrir a prévia" : "Toque de novo para fechar a prévia"; return; }
        fpv.dataset.c = ""; fpv.disabled = true;
        try { const x = await U.api("POST", "/admin/migrar/fechar-previa", { reabrir: closed }); closed = x.closed; U.toast(closed ? "Prévia fechada." : "Prévia aberta de novo."); }
        catch (e) { U.toast(e.message); }
        fpv.disabled = false; lbl();
      };
    }
    const go = el.querySelector("#go");
    if (go) go.onclick = async () => {
      if (go.dataset.c !== "1") { go.dataset.c = "1"; go.textContent = "Toque de novo para confirmar"; return; }
      go.disabled = true;
      // em lotes pequenos, para cada pedido terminar rápido (fotos e histórico pesam)
      const ids = keep.filter((c) => !c.done && c.phone).map((c) => c.id);
      const t = { trazidos: 0, pontos: 0, criados: 0, visitas: 0, fotos: 0, notas: 0 };
      try {
        for (let i = 0; i < ids.length; i += 6) {
          go.textContent = `Trazendo… ${Math.min(i + 6, ids.length)} de ${ids.length}`;
          const x = await U.api("POST", "/admin/migrar/trazer", { ids: ids.slice(i, i + 6) });
          for (const k of Object.keys(t)) t[k] += x[k] || 0;
        }
        U.toast(`Pronto: ${t.trazidos} clientes (${t.criados} novos), ${t.pontos.toLocaleString("pt-BR")} pontos, ${t.visitas} atendimentos, ${t.fotos} fotos e ${t.notas} observações.`); draw();
      } catch (e) { go.disabled = false; go.textContent = "Continuar de onde parou"; U.toast(e.message); }
    };
  };
  await draw();
}

// Logo do app: o dono troca quando quiser (ex.: versão de Natal) e volta para a padrão com um toque.
const LOGO_MODES = [["dark", "Fundo escuro atrás da logo (bom para logo branca com detalhe colorido, ex.: gorro vermelho)"], ["invert", "Inverter as cores (só para logo toda branca, como a padrão)"], ["same", "Mostrar igual (para logo colorida que aparece bem no fundo claro)"]];
async function ownerLogo(el, done) {
  const cfg = await U.api("GET", "/config");
  const cur = cfg.logo?.v ? `/api/media/logo?v=${cfg.logo.v}` : "/img/logo.png";
  let data = null, mode = cfg.logo?.mode || "dark";
  const box = "width:110px;height:116px;object-fit:contain;border-radius:10px;padding:3px";
  el.innerHTML = `<h2 class="page-h">Logo do app</h2>
    <p class="note" style="margin-top:0">Aparece no topo e na tela de entrar dos apps do cliente, do barbeiro e no painel. Dá para trocar em datas especiais (ex.: logo com gorro de Natal) e voltar para a padrão depois.</p>
    <div class="card" style="text-align:center">
      <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
        <div style="background:#111;padding:14px;border-radius:12px"><img id="pd" src="${cur}" alt="" style="${box}"></div>
        <div style="background:#f6f5f2;padding:14px;border-radius:12px;border:1px solid var(--line)"><img id="pl" src="${cur}" alt="" style="${box}"></div>
      </div>
      <p class="note">À esquerda, o tema escuro. À direita, o tema claro.</p>
    </div>
    <div class="card form">
      <label>Escolher imagem nova <span class="hint">PNG com fundo transparente fica melhor. Quadrada ou em pé.</span><input type="file" id="lf" accept="image/png,image/jpeg,image/webp"></label>
      <div class="label" style="margin-top:6px">No tema claro</div>
      ${LOGO_MODES.map(([k, t]) => `<label class="check"><input type="radio" name="lm" value="${k}" ${mode === k ? "checked" : ""}> ${t}</label>`).join("")}
      <button class="btn block" id="lsave" disabled>Salvar logo</button>
      ${cfg.logo?.v ? `<button class="btn ghost block" id="lreset" style="margin-top:8px">Voltar para a logo padrão</button>` : ""}
    </div>
    <p class="note">O ícone do app já instalado na tela do celular não muda: ele é guardado pelo celular na hora de instalar.</p>`;
  const pd = el.querySelector("#pd"), pl = el.querySelector("#pl"), save = el.querySelector("#lsave");
  const paint = () => { pl.style.filter = mode === "invert" ? "invert(1)" : ""; pl.style.background = mode === "dark" ? "#111" : ""; };
  paint();
  el.querySelectorAll("[name=lm]").forEach((r) => (r.onchange = () => { mode = r.value; paint(); if (cfg.logo?.v || data) save.disabled = false; }));
  el.querySelector("#lf").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("Não deu para abrir essa imagem.")); i.src = URL.createObjectURL(f); });
      const k = Math.min(1, 512 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      data = c.toDataURL("image/png");
      if (data.length > 690000) data = c.toDataURL("image/webp", 0.9);
      pd.src = pl.src = data; save.disabled = false; paint();
    } catch (err) { U.toast(err.message); }
  };
  save.onclick = async () => {
    save.disabled = true;
    try {
      let payload = data;
      if (!payload) { // só mudou o jeito de mostrar: reenvia a imagem atual
        const b = await (await fetch(cur)).blob();
        payload = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
      }
      await U.api("PUT", "/admin/media/logo", { data: payload, mode });
      U.toast("Logo salva."); done();
    } catch (err) { U.toast(err.message); save.disabled = false; }
  };
  const rs = el.querySelector("#lreset");
  if (rs) rs.onclick = async () => {
    if (!rs.dataset.ok) { rs.dataset.ok = 1; rs.textContent = "Toque de novo para voltar à padrão"; return; }
    try { await U.api("DELETE", "/admin/media/logo"); U.toast("Logo padrão de volta."); done(); } catch (err) { U.toast(err.message); }
  };
}
