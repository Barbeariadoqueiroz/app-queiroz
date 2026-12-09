// Painel do dono: enviar aviso avulso (agora ou agendado), com produto, link, Google, agendar ou cupom; e pedidos da loja.
import { thumb } from "/fotos.js?v=1";
let U;
export function initDonoAvisos(ui) { U = ui; return { ownerCampaigns, ownerOrders }; }

const cents = (v) => Math.round(Number(String(v || "").replace(/\./g, "").replace(",", ".")) * 100) || 0;
const dt = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const ACT = { nada: "Só o texto", agendar: "Abrir a tela de agendar", produto: "Mostrar um produto (cliente pede)", loja: "Abrir a loja", google: "Avaliar no Google", link: "Abrir um link" };

/** Selo do desconto: quanto do lucro o cupom come. Produto: usa custo e comissão; serviço: só o % do preço. */
function couponHealth(cp, products) {
  if (!cp.value) return null;
  if (cp.appliesTo.startsWith("prod:")) {
    const p = products.find((x) => x.id === cp.appliesTo.slice(5)); if (!p) return null;
    const off = cp.kind === "pct" ? Math.round((p.price * cp.value) / 100) : Math.min(cp.value, p.price);
    const comm = p.commission?.type === "pct" ? Math.round(((p.price - off) * p.commission.value) / 100) : p.commission?.value || 0;
    const left = p.price - off - (p.cost || 0) - (p.extraCost || 0) - comm;
    const pct = p.price ? Math.round((left / p.price) * 100) : 0;
    return { level: pct >= 30 ? "ok" : pct >= 15 ? "warn" : "bad", text: `Com o cupom, sobra ${U.brl(left)} por unidade de ${p.name} (${pct}% do preço).` };
  }
  const pct = cp.kind === "pct" ? cp.value : null;
  if (pct === null) return { level: "warn", text: "Desconto em reais: confira se cabe no preço do que ele vai usar." };
  return { level: pct <= 10 ? "ok" : pct <= 20 ? "warn" : "bad", text: `${pct}% de desconto sai do que a barbearia recebe.` };
}

async function ownerCampaigns(el) {
  const [r, links, prods, ag] = await Promise.all([U.api("GET", "/admin/campaigns"), U.api("GET", "/admin/links"), U.api("GET", "/admin/products"), U.api("GET", "/admin/agenda-settings")]);
  const products = prods.products.filter((p) => p.active);
  const services = ag.services.filter((s) => s.active);
  const f = { title: "", text: "", audience: "todos", type: "nada", productId: products[0]?.id || "", url: "", coupon: false, ckind: "pct", cvalue: "10", cdays: "7", capplies: "tudo", when: "agora", sendAt: "" };
  const draw = () => {
    const cp = f.coupon ? { kind: f.ckind, value: f.ckind === "pct" ? Number(f.cvalue) || 0 : cents(f.cvalue), appliesTo: f.capplies } : null;
    const h = cp ? couponHealth(cp, products) : null;
    const tomorrow = new Date(Date.now() - 3 * 3600e3 + 864e5).toISOString().slice(0, 10);
    el.innerHTML = `<h2 class="page-h">Avisos e cupons</h2>
      <p class="note" style="margin-top:0">Chega como notificação no celular de quem ligou os avisos. Hoje: <b>${r.counts.todos}</b> clientes com avisos ligados (${r.counts.assinantes} assinantes, ${r.counts.avulsos} sem plano). ${r.counts.semAvisos} ainda não ligaram.</p>
      <div class="card"><div class="label">Novo aviso</div><div class="form" style="margin-top:8px">
        <label>Título <span class="hint">aparece em negrito na notificação</span><input id="ct" maxlength="60" value="${U.esc(f.title)}" placeholder="ex.: Chegaram produtos novos!"></label>
        <label>Texto<textarea id="cx" maxlength="300" rows="3" placeholder="ex.: Pomadas e óleos novos na barbearia. Toque e garanta o seu.">${U.esc(f.text)}</textarea></label>
        <label>Para quem<select id="ca">${Object.entries(r.audiences).map(([k, v]) => `<option value="${k}" ${f.audience === k ? "selected" : ""}>${v} (${r.counts[k]})</option>`).join("")}</select></label>
        <label>Quando o cliente tocar<select id="cy">${Object.entries(ACT).map(([k, v]) => `<option value="${k}" ${f.type === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        ${f.type === "produto" ? (products.length ? `<label>Produto<select id="cpid">${products.map((p) => `<option value="${p.id}" ${f.productId === p.id ? "selected" : ""}>${U.esc(p.name)} · ${U.brl(p.price)}</option>`).join("")}</select></label>` : `<div class="alert">Cadastre produtos em Ajustes › Produtos e estoque.</div>`) : ""}
        ${f.type === "link" ? `<label>Link<input id="cu" inputmode="url" placeholder="https://…" value="${U.esc(f.url)}"></label>` : ""}
        ${f.type === "google" && !links.google ? `<div class="alert">Salve o link de avaliação do Google no quadro abaixo antes de enviar.</div>` : ""}
        <label class="check"><input type="checkbox" id="cc" ${f.coupon ? "checked" : ""}> Dar um cupom de desconto</label>
        ${f.coupon ? `<div class="card" style="margin:0;background:var(--bg)">
          <div class="two"><label>Tipo<select id="ck"><option value="pct" ${f.ckind === "pct" ? "selected" : ""}>% de desconto</option><option value="valor" ${f.ckind === "valor" ? "selected" : ""}>R$ de desconto</option></select></label>
            <label>${f.ckind === "pct" ? "Quantos %" : "Quantos reais"}<input id="cv" inputmode="decimal" value="${U.esc(f.cvalue)}"></label></div>
          <div class="two"><label>Vale em<select id="cw"><option value="tudo" ${f.capplies === "tudo" ? "selected" : ""}>Tudo</option><option value="servicos" ${f.capplies === "servicos" ? "selected" : ""}>Qualquer serviço</option><option value="produtos" ${f.capplies === "produtos" ? "selected" : ""}>Qualquer produto</option>
            ${services.map((s) => `<option value="svc:${s.id}" ${f.capplies === `svc:${s.id}` ? "selected" : ""}>Serviço: ${U.esc(s.name)}</option>`).join("")}${products.map((p) => `<option value="prod:${p.id}" ${f.capplies === `prod:${p.id}` ? "selected" : ""}>Produto: ${U.esc(p.name)}</option>`).join("")}</select></label>
            <label>Vale por (dias)<input id="cd" type="number" min="1" max="90" value="${U.esc(f.cdays)}"></label></div>
          <p class="hint" style="margin:0">Cada cliente usa uma vez. Ele toca em "Toque aqui e ganhe" e o desconto aparece sozinho ao agendar ou pedir na loja. Não vale para o que já está pago pelo plano.</p>
          ${h ? `<p style="margin:8px 0 0"><span class="chip ${h.level === "ok" ? "ok" : h.level}">${h.level === "ok" ? "Saudável" : h.level === "warn" ? "Atenção" : "Não saudável"}</span> <small>${U.esc(h.text)}</small></p>` : ""}
        </div>` : ""}
        <div class="two"><label>Enviar<select id="cwhen"><option value="agora" ${f.when === "agora" ? "selected" : ""}>Agora</option><option value="agendar" ${f.when === "agendar" ? "selected" : ""}>Agendar dia e hora</option></select></label>
          ${f.when === "agendar" ? `<label>Dia e hora (Brasília)<input id="cs" type="datetime-local" value="${U.esc(f.sendAt || `${tomorrow}T19:00`)}"></label>` : ""}</div>
        ${f.when === "agendar" ? `<p class="hint" style="margin:0">Sai na hora marcada, com até 15 minutos de diferença.</p>` : ""}
        <button class="btn" id="send">${f.when === "agendar" ? "Agendar aviso" : `Enviar agora para ${r.counts[f.audience]} cliente${r.counts[f.audience] === 1 ? "" : "s"}`}</button>
      </div></div>
      <div class="card"><div class="label">Avaliação no Google</div><div class="form" style="margin-top:8px">
        <label>Link para avaliar a barbearia no Google<input id="gl" inputmode="url" placeholder="https://g.page/r/…/review" value="${U.esc(links.google)}"></label>
        <p class="hint" style="margin:0">No Google Meu Negócio (perfil da empresa), toque em "Pedir avaliações" e copie o link.</p>
        <label class="check"><input type="checkbox" id="g5" ${links.googleAfter5 ? "checked" : ""}> Depois de uma avaliação 5 estrelas no app, convidar o cliente a avaliar no Google</label>
        <button class="btn small ghost" id="gsave">Salvar link</button>
      </div></div>
      <div class="card"><div class="label">Avisos enviados e agendados</div>
        ${r.campaigns.map((c) => `<div class="row" style="align-items:flex-start"><span><b>${U.esc(c.title)}</b><br><small>${c.status === "agendado" ? `🕒 agendado para ${dt(c.sendAt)}` : c.status === "cancelado" ? "cancelado" : `enviado ${dt(c.sentAt || c.at)} · chegou para ${c.sent} de ${c.people}`}${c.coupon ? ` · 🎟️ ${U.esc(c.coupon.label)}` : ""}${c.action?.type && c.action.type !== "nada" ? ` · ${U.esc(ACT[c.action.type])}` : ""}</small></span>
          <span style="text-align:right">${c.status === "agendado" ? `<button class="btn small ghost" data-cancel="${c.id}">Cancelar</button>` : c.status === "enviado" ? `<small>${c.opened || 0} abriram${c.coupon ? `<br>${c.activated || 0} pegaram o cupom` : ""}</small>` : ""}</span></div>`).join("") || `<p class="note">Nenhum aviso ainda.</p>`}
      </div>`;
    const read = () => {
      const v = (id) => el.querySelector(id);
      f.title = v("#ct").value; f.text = v("#cx").value; f.audience = v("#ca").value; f.type = v("#cy").value;
      if (v("#cpid")) f.productId = v("#cpid").value; if (v("#cu")) f.url = v("#cu").value;
      f.coupon = v("#cc").checked;
      if (v("#ck")) { f.ckind = v("#ck").value; f.cvalue = v("#cv").value; f.capplies = v("#cw").value; f.cdays = v("#cd").value; }
      f.when = v("#cwhen").value; if (v("#cs")) f.sendAt = v("#cs").value;
    };
    el.querySelectorAll("#ca, #cy, #cc, #ck, #cw, #cwhen, #cpid").forEach((x) => (x.onchange = () => { read(); draw(); }));
    const cv = el.querySelector("#cv"); if (cv) cv.onchange = () => { read(); draw(); };
    el.querySelector("#send").onclick = async (e) => {
      read(); const btn = e.currentTarget; btn.disabled = true;
      try {
        const x = await U.api("POST", "/admin/campaigns", { title: f.title, text: f.text, audience: f.audience, action: { type: f.type, productId: f.productId, url: f.url },
          coupon: f.coupon ? { kind: f.ckind, value: f.ckind === "pct" ? Number(f.cvalue) : cents(f.cvalue), validDays: Number(f.cdays), appliesTo: f.capplies } : null,
          sendAt: f.when === "agendar" ? (f.sendAt || el.querySelector("#cs").value) : null });
        U.toast(x.campaign.status === "agendado" ? `Aviso agendado para ${dt(x.campaign.sendAt)}.` : `Aviso enviado: chegou para ${x.campaign.sent} cliente${x.campaign.sent === 1 ? "" : "s"}.`);
        ownerCampaigns(el);
      } catch (err) { btn.disabled = false; U.toast(err.message); }
    };
    el.querySelector("#gsave").onclick = async () => {
      try { Object.assign(links, await U.api("PUT", "/admin/links", { google: el.querySelector("#gl").value, googleAfter5: el.querySelector("#g5").checked })); U.toast("Link salvo."); read(); draw(); } catch (err) { U.toast(err.message); }
    };
    el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
      if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Confirmar"; return; }
      try { await U.api("DELETE", `/admin/campaigns/${b.dataset.cancel}`); U.toast("Aviso cancelado."); ownerCampaigns(el); } catch (err) { U.toast(err.message); }
    }));
  };
  draw();
}

async function ownerOrders(el) {
  const r = await U.api("GET", "/admin/orders");
  const open = r.orders.filter((o) => o.status === "novo" || o.status === "separado");
  const done = r.orders.filter((o) => o.status === "entregue" || o.status === "cancelado").slice(0, 30);
  const row = (o) => `<div class="card" style="margin-bottom:10px"><div class="plan-head"><b>${U.esc(o.name)}</b><span class="chip ${o.status === "novo" ? "warn" : o.status === "separado" ? "ok" : ""}">${{ novo: "Novo", separado: "Separado", entregue: "Entregue", cancelado: "Cancelado" }[o.status]}</span></div>
    <div class="note" style="margin:2px 0 8px">${dt(o.at)}${o.note ? ` · “${U.esc(o.note)}”` : ""}</div>
    ${o.items.map((i) => `<div class="row"><span>${i.qty}× ${U.esc(i.name)}</span><span>${U.brl(i.price * i.qty)}</span></div>`).join("")}
    ${o.couponOff ? `<div class="row"><span>🎟️ ${U.esc(o.couponLabel || "Cupom")}</span><span>− ${U.brl(o.couponOff)}</span></div>` : ""}
    <div class="row total"><span>Cobrar na entrega</span><span>${U.brl(o.total)}</span></div>
    ${o.status === "novo" || o.status === "separado" ? `<div class="toolbar" style="margin:8px 0 0">
      ${o.status === "novo" ? `<button class="btn small ghost" data-st="separado" data-id="${o.id}">Separei (avisar cliente)</button>` : ""}
      <select data-m="${o.id}" style="max-width:130px"><option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="cartao">Cartão</option></select>
      <button class="btn small" data-st="entregue" data-id="${o.id}">Entreguei e recebi</button>
      <button class="btn small ghost" data-st="cancelado" data-id="${o.id}">Cancelar</button>
      ${o.phone ? `<a class="btn small ghost" target="_blank" rel="noopener" href="${U.wa(o.phone, `Oi, ${o.name.split(" ")[0]}! Sobre o seu pedido no app: `)}">WhatsApp</a>` : ""}</div>` : ""}</div>`;
  el.innerHTML = `<h2 class="page-h">Pedidos da loja</h2>
    <p class="note" style="margin-top:0">Pedidos feitos pelos clientes no app, para pegar na barbearia. Ao tocar "Entreguei e recebi", o estoque baixa e a venda entra em Vendas.</p>
    ${open.map(row).join("") || `<div class="empty">Nenhum pedido aberto.</div>`}
    ${done.length ? `<details><summary class="hint" style="cursor:pointer">Pedidos fechados (${done.length})</summary>${done.map(row).join("")}</details>` : ""}`;
  el.querySelectorAll("[data-st]").forEach((b) => (b.onclick = async () => {
    if ((b.dataset.st === "cancelado" || b.dataset.st === "entregue") && b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Toque de novo"; return; }
    b.disabled = true;
    try { await U.api("POST", `/admin/orders/${b.dataset.id}`, { status: b.dataset.st, method: el.querySelector(`[data-m="${b.dataset.id}"]`)?.value }); U.toast("Atualizado."); ownerOrders(el); }
    catch (e) { b.disabled = false; U.toast(e.message); }
  }));
  void thumb;
}
