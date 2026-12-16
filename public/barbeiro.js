import { periodButton, bindPeriod } from "/periodo.js?v=1";
import { reciboHTML, countOf, countTxt } from "/recibo.js?v=3";
import { thumb, sortProducts, sortBar, bindSortBar, catBar, byCat, bindCatBar } from "/fotos.js?v=3";
// App do barbeiro: vender bebida/produto e comissão (com metas e recebimentos).
let U;
export function initBarbeiro(ui) { U = ui; return { sellPage, sellSheet, commissionPage, earnTable }; }

const d2 = (date) => date.slice(8) + "/" + date.slice(5, 7);
const PAY = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };

/** Tela de venda. buyerPre: comprador já escolhido (cliente na cadeira). */
async function sellPage(el, me, buyerPre = null, onDone = null, preCart = null, preSeller = null) {
  const { products, categories } = await U.api("GET", "/staff/products");
  const owner = U.me().role === "dono";
  const perms = owner ? {} : ((await U.api("GET", "/agenda/info").catch(() => ({}))).perms || {});
  // dono escolhe quem vendeu: um barbeiro (comissão para ele) ou a barbearia (sem comissão)
  const team = owner ? (await U.api("GET", "/admin/team").catch(() => ({ team: [] }))).team.filter((t) => t.active !== false && (t.role === "barbeiro" || t.barber !== false)) : [];
  const st = { seller: owner ? (preSeller || (U.me().recep ? U.me().id : "casa")) : null, cart: { ...(preCart || {}) }, buyer: buyerPre, mode: buyerPre ? "cliente" : null, pay: buyerPre?.payPlan ? "fiado" : "agora", method: "pix", fiado: null, cat: "todas" };
  // cliente na cadeira agora (se houver)
  if (!buyerPre) {
    try {
      const day = await U.api("GET", "/agenda/day");
      const chair = day.appts.find((a) => a.barberId === me.user.id && a.status === "em_atendimento");
      if (chair) { st.chair = { id: chair.clientId, name: chair.clientName, apptId: chair.id }; st.buyer = st.chair; st.mode = "cadeira"; }
    } catch {}
  }
  const loadFiado = async () => { st.fiado = st.buyer?.id ? await U.api("GET", `/staff/fiado/${st.buyer.id}`).catch(() => null) : null; };
  await loadFiado();
  const total = () => Object.entries(st.cart).reduce((a, [id, q]) => a + q * (products.find((p) => p.id === id)?.price || 0), 0);
  const showEarn = () => !owner || st.seller !== "casa";
  const sellerName = () => (team.find((t) => t.id === st.seller)?.name || "").split(" ")[0];
  const earnTot = () => Object.entries(st.cart).reduce((a, [id, q]) => a + q * (products.find((p) => p.id === id)?.earn || 0), 0);
  const draw = () => {
    const tot = total();
    const chosePlan = !!(buyerPre?.payPlan && st.buyer?.apptId === buyerPre.apptId);
    const canFiado = chosePlan || (st.fiado && st.fiado.enabled && st.fiado.balance + tot <= st.fiado.limit);
    if (st.pay === "fiado" && !canFiado) st.pay = "agora";
    el.innerHTML = `<h2 style="margin:4px 0 12px">Registrar venda</h2>
      ${products.length ? "" : `<div class="alert">Nenhum produto cadastrado. O dono cadastra em Ajustes › Produtos e estoque.</div>`}
      ${owner ? `<div class="step"><div class="step-h">Quem vendeu?</div><div class="chips-pick">
        <button type="button" class="chip ${st.seller === "casa" ? "" : "off"}" data-s="casa">Barbearia (sem comissão)</button>
        ${team.map((t) => `<button type="button" class="chip ${st.seller === t.id ? "" : "off"}" data-s="${t.id}">${U.esc(t.name.split(" ")[0])}</button>`).join("")}</div></div>` : ""}
      <div class="step"><div class="step-h">Para quem?</div><div class="chips-pick">
        ${st.chair ? `<button type="button" class="chip ${st.mode === "cadeira" ? "" : "off"}" data-m="cadeira">${U.esc(st.chair.name.split(" ")[0])} (na cadeira)</button>` : ""}
        ${buyerPre ? `<button type="button" class="chip" data-m="cliente">${U.esc(buyerPre.name)}</button>` : `<button type="button" class="chip ${st.mode === "cliente" ? "" : "off"}" data-m="cliente">Outro cliente</button>`}
        <button type="button" class="chip ${st.mode === "nome" ? "" : "off"}" data-m="nome">Sem cadastro (só o nome)</button>
        <button type="button" class="chip ${st.mode === "balcao" ? "" : "off"}" data-m="balcao">Não é cliente</button></div>
        ${st.mode === "nome" ? `<input id="bn" placeholder="Nome de quem consumiu" autocomplete="off" style="margin-top:8px;width:100%;border:1px solid var(--field-line);border-radius:10px;padding:11px 12px;background:var(--surface)" value="${U.esc(st.walkName || "")}"><p class="note" style="margin:6px 0 0">Fica na lista de vendas com o nome. Sem cadastro não junta pontos nem paga junto com o plano.</p>` : ""}
        ${st.buyer && !st.buyer.id && st.mode !== "nome" ? `<p class="note" style="margin:6px 0 0">Cliente sem cadastro: não junta pontos nem paga junto com o plano.</p>` : ""}
        ${st.mode === "cliente" && !buyerPre ? `<input id="bq" placeholder="Nome ou final do celular" style="margin-top:8px;width:100%;border:1px solid var(--field-line);border-radius:10px;padding:11px 12px;background:var(--surface)" value="${U.esc(st.q || "")}"><div id="bres" class="pick-list"></div>
          ${st.buyer ? `<div class="picked" style="margin-top:6px"><div><b>${U.esc(st.buyer.name)}</b></div></div>` : ""}` : ""}</div>
      <div class="step"><div class="step-h">O quê?</div>${catBar(categories, products, st.cat)}${products.length > 1 ? sortBar() : ""}<div class="svc-grid">${sortProducts(byCat(products, st.cat)).map((p) => {
        const q = st.cart[p.id] || 0; const out = p.stock !== null && p.stock <= 0;
        return `<div class="prod-row ${q ? "on" : ""}">${thumb("prod", p)}<span><b>${U.esc(p.name)}</b><small>${U.brl(p.price)}${p.stock !== null ? ` · ${p.stock} no estoque` : ""}${p.alcohol ? " · +18" : ""}</small>${p.earn && showEarn() ? `<small style="color:var(--green-ink, var(--green));font-weight:700">${owner ? `${U.esc(sellerName())} ganha` : "Você ganha"} ${U.brl(p.earn)}${q > 1 ? ` · ${q}× = ${U.brl(p.earn * q)}` : ""}</small>` : ""}</span>
          <span class="qty">${out ? `<small>sem estoque</small>` : `<button type="button" data-dec="${p.id}" ${q ? "" : "disabled"}>−</button><b>${q}</b><button type="button" data-inc="${p.id}" ${p.stock !== null && q >= p.stock ? "disabled" : ""}>+</button>`}</span></div>`;
      }).join("")}</div></div>
      ${tot ? `<div class="card"><div class="row total" style="border:0"><span>Total</span><span>${U.brl(tot)}</span></div>
        ${earnTot() && showEarn() ? `<div class="row" style="border:0;padding-top:0"><span>${owner ? `Comissão de ${U.esc(sellerName())}` : "Sua comissão nesta venda"}</span><b style="color:var(--green)">${U.brl(earnTot())}</b></div>` : ""}
        <div class="pay-opts">
          <label class="pay-opt ${st.pay === "agora" ? "on" : ""}"><input type="radio" name="pay" value="agora" ${st.pay === "agora" ? "checked" : ""}><span><b>Pago agora</b><small><select id="pm">${Object.entries(PAY).map(([k, v]) => `<option value="${k}" ${st.method === k ? "selected" : ""}>${v}</option>`).join("")}</select></small></span></label>
          ${st.buyer?.id && (chosePlan || perms.fiado !== false) ? `<label class="pay-opt ${st.pay === "fiado" ? "on" : ""}" style="${canFiado ? "" : "opacity:.45"}"><input type="radio" name="pay" value="fiado" ${st.pay === "fiado" ? "checked" : ""} ${canFiado ? "" : "disabled"}><span><b>Pagar junto com o plano</b>
            <small>${chosePlan ? "O cliente escolheu no app." : !st.fiado?.enabled ? (st.fiado?.blocked ? "Conta atrasada: só paga na hora até acertar." : "Este cliente paga na hora. Quem libera é o dono.") : canFiado ? `Já deve ${U.brl(st.fiado.balance)} de ${U.brl(st.fiado.limit)}.` : `Passa do limite: já deve ${U.brl(st.fiado.balance)} de ${U.brl(st.fiado.limit)}.`}</small></span></label>` : ""}
        </div><button class="btn block" id="go" style="margin-top:12px" ${st.mode ? "" : "disabled"}>${st.mode ? "Registrar venda" : "Escolha para quem"}</button></div>` : ""}`;
    el.querySelectorAll("[data-m]").forEach((b) => (b.onclick = async () => {
      st.mode = b.dataset.m;
      st.buyer = st.mode === "cadeira" ? st.chair : st.mode === "cliente" ? (buyerPre || null) : null;
      await loadFiado(); draw();
    }));
    bindSortBar(el, () => draw());
    bindCatBar(el, (c) => { st.cat = c; draw(); });
    el.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { st.seller = b.dataset.s; draw(); }));
    el.querySelectorAll("[data-inc]").forEach((b) => (b.onclick = () => { st.cart[b.dataset.inc] = (st.cart[b.dataset.inc] || 0) + 1; draw(); }));
    el.querySelectorAll("[data-dec]").forEach((b) => (b.onclick = () => { st.cart[b.dataset.dec] = Math.max(0, (st.cart[b.dataset.dec] || 0) - 1); draw(); }));
    el.querySelectorAll("[name=pay]").forEach((r) => (r.onchange = () => { st.pay = r.value; draw(); }));
    const pm = el.querySelector("#pm"); if (pm) pm.onchange = () => (st.method = pm.value);
    const bn = el.querySelector("#bn"); if (bn) { bn.oninput = () => (st.walkName = bn.value); bn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); bn.blur(); } }; }
    const bq = el.querySelector("#bq");
    if (bq) {
      let t; bq.oninput = () => { st.q = bq.value; clearTimeout(t); t = setTimeout(async () => {
        if (bq.value.trim().length < 2) return;
        const { clients } = await U.api("GET", `/agenda/clients?q=${encodeURIComponent(bq.value.trim())}`);
        const box = el.querySelector("#bres");
        box.innerHTML = clients.slice(0, 8).map((c) => `<button type="button" class="pick" data-c="${c.id}"><b>${U.esc(c.name)}</b><small>${U.esc(c.phoneLabel)}</small></button>`).join("") || `<span class="note">Ninguém encontrado.</span>`;
        box.querySelectorAll("[data-c]").forEach((x) => (x.onclick = async () => { const c = clients.find((y) => y.id === x.dataset.c); st.buyer = { id: c.id, name: c.name }; await loadFiado(); draw(); }));
      }, 250); };
    }
    const go = el.querySelector("#go");
    if (go) go.onclick = async () => {
      if (st.mode === "cliente" && !st.buyer) return U.toast("Escolha o cliente.");
      if (st.mode === "nome" && (st.walkName || "").trim().length < 2) return U.toast("Digite o nome de quem consumiu.");
      go.disabled = true;
      try {
        await U.api("POST", "/staff/sales", { items: Object.entries(st.cart).filter(([, q]) => q).map(([id, qty]) => ({ id, qty })), buyerId: st.buyer?.id || null, buyerName: st.mode === "nome" ? st.walkName.trim() : !st.buyer?.id && st.buyer?.name ? st.buyer.name : undefined, sellerId: st.seller || undefined, pay: st.pay, method: st.method, apptId: st.buyer?.apptId || null });
        U.toast(st.pay === "fiado" ? "Venda vai junto com o plano do cliente." : "Venda registrada.");
        if (onDone) return onDone();
        sellPage(el, me);
      } catch (e) { U.toast(e.message); go.disabled = false; }
    };
  };
  draw();
}

function sellSheet(buyer, preCart = null, onDone = null, preSeller = null) {
  const sh = U.openSheet("Registrar venda", `<div id="ss"></div>`);
  sellPage(sh.querySelector("#ss"), { user: U.me() }, buyer, () => { U.closeSheet(); if (onDone) onDone(); }, preCart, preSeller);
}

async function commissionPage(el, me, opts = {}) {
  const q = opts.barber ? `?barber=${opts.barber}` : "";
  const [cm, pay] = await Promise.all([U.api("GET", `/staff/commission${q}`), U.api("GET", `/staff/payouts${q}`)]);
  const g = cm.goal;
  const KIND = { avulso: "Avulso", plano: "Plano", produto: "Produto" };
  el.innerHTML = `<h2 style="margin:4px 0 4px">${opts.title || "Minha comissão"}</h2>
    <p class="note" style="margin-top:0">De ${d2(cm.from)} até ${d2(cm.to)} (mês do plano vai do dia 8 ao dia 7). ${opts.barber ? "Parte do barbeiro" : "Sua parte"}: ${cm.rate}%.</p>
    <div class="tiles" style="grid-template-columns:repeat(2,1fr)">
      <div class="tile" style="cursor:default"><b>${U.brl(cm.totals.total)}</b><span>Total até agora</span></div>
      <div class="tile" style="cursor:default"><b>${U.brl(cm.totals.avulso)}</b><span>Avulso</span></div>
      <div class="tile" style="cursor:default"><b>${U.brl(cm.totals.plano)}</b><span>Cortes do plano</span></div>
      <div class="tile" style="cursor:default"><b>${U.brl(cm.totals.produto)}</b><span>Produtos</span></div>
    </div>
    ${g.enabled ? `<div class="card"><div class="label">Meta do mês</div>
      <div style="font-size:18px;margin:6px 0"><b>${g.done}</b> atendimentos finalizados</div>
      ${g.next ? `<div class="bar"><span style="width:${Math.min(100, Math.round((g.done / g.next.n) * 100))}%"></span></div><p style="margin:6px 0 0">Faltam <b>${g.missing}</b> para ${U.brl(g.next.bonus)} de bônus.</p>` : `<p style="margin:6px 0 0"><b>Meta máxima batida!</b></p>`}
      ${g.reached ? `<p class="note">Faixa garantida: ${U.brl(g.reached.bonus)}${g.qualityOk ? "" : " (só sai com a qualidade dentro do mínimo)"}.</p>` : ""}
      <p class="note">${g.qualityOk ? "✓ Qualidade dentro do mínimo." : "Qualidade abaixo do mínimo este mês: o bônus fica suspenso."} </p>
      <p class="note">Só atendimento finalizado conta; falta não conta.</p></div>
    <div class="card"><div class="label">Meta de clientes no plano</div>
      <div style="font-size:18px;margin:6px 0"><b>${g.subGoal.done}</b> de ${g.subGoal.n} clientes novos no plano</div>
      <div class="bar"><span style="width:${Math.min(100, Math.round((g.subGoal.done / g.subGoal.n) * 100))}%"></span></div>
      <p style="margin:6px 0 0">${g.subGoal.reached ? `<b>Meta batida!</b> ${U.brl(g.subGoal.bonus)} de bônus.` : `Faltam <b>${g.subGoal.n - g.subGoal.done}</b> para ${U.brl(g.subGoal.bonus)} de bônus.`}</p>
      <p class="note">Conta quando o cliente que você fechou paga o 1º mês do plano.</p>
      </div>` : ""}
    ${cm.noExtract ? `<p class="note">O extrato de cada atendimento fica com o dono.</p>` : `<details class="card"><summary style="cursor:pointer;font-weight:600">Extrato (${cm.lines.length})</summary>
      <ul class="history">${cm.lines.slice().reverse().map((l) => `<li><div><b>${U.esc(l.client || "")}</b><small>${d2(l.date)}${l.start ? ` ${l.start}` : ""} · ${KIND[l.kind]} · ${U.esc(l.what)}</small></div><b>${U.brl(l.amount)}</b></li>`).join("") || "<li>Nada ainda.</li>"}</ul></details>`}
    <a class="btn ghost block" href="${opts.barber ? `#` : "/barbeiro/ganhos"}" ${opts.barber ? `id="tabbtn"` : "data-go"} style="margin:12px 0">💵 ${opts.barber ? "Ver tabela do que ele ganha" : "Quanto eu ganho por serviço e produto"}</a>
    <div class="section-title"><h3>${opts.barber ? "Recebimentos" : "Meus recebimentos"}</h3></div>
    <div id="recs"></div>
    ${pay.vales.filter((v) => !v.discounted).length ? `<div class="alert" style="margin:10px 0 0">Vales a descontar no próximo acerto: ${pay.vales.filter((v) => !v.discounted).map((v) => `${U.brl(v.amount)} (${d2(v.date)})`).join(", ")}</div>` : ""}`;
  // Meus recebimentos: filtro por data do pagamento e recibo de cada acerto.
  const rs = { from: null, to: null, open: null };
  const drawRecs = () => {
    const box = el.querySelector("#recs"); if (!box) return;
    const list = pay.payouts.filter((p) => (!rs.from || p.paidAt >= rs.from) && (!rs.to || p.paidAt <= rs.to));
    const tot = list.reduce((a, p) => a + p.total, 0);
    box.innerHTML = `<div class="card">${pay.payouts.length ? `<div class="toolbar" style="margin:0 0 8px">${rs.from ? periodButton(rs.from, rs.to, "rper") : `<button type="button" class="btn ghost block per-btn" id="rper">📅 Todos os pagamentos <span style="opacity:.6">▾</span></button>`}${rs.from ? `<button type="button" class="btn small ghost" id="rall">Ver todos</button>` : ""}</div>
      ${rs.from ? `<div class="row total"><span>${list.length} ${list.length === 1 ? "pagamento" : "pagamentos"} no período</span><b>${U.brl(tot)}</b></div>` : ""}
      <ul class="history">${list.map((p) => `<li style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${U.brl(p.total)}</b><small>Pago em ${d2(p.paidAt)} · ${PAY[p.method] || p.method} · período ${d2(p.from)} a ${d2(p.to)}${p.bonus ? ` · bônus ${U.brl(p.bonus)}` : ""}${p.valeSum ? ` · vales −${U.brl(p.valeSum)}` : ""}<br>${countTxt(countOf(p))}</small></div>
        <button type="button" class="btn small ghost" data-rec="${p.id}" style="align-self:center">${rs.open === p.id ? "Fechar" : "Recibo"}</button></div>
        ${rs.open === p.id ? `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:8px">${reciboHTML(p)}</div>` : ""}</li>`).join("") || `<li>Nenhum pagamento nesse período.</li>`}</ul>` : `<p class="note" style="margin:0">Nenhum pagamento registrado ainda.</p>`}</div>`;
    bindPeriod(box, "rper", () => ({ from: rs.from || pay.payouts[pay.payouts.length - 1]?.paidAt, to: rs.to || pay.payouts[0]?.paidAt }), (f, t) => { rs.from = f; rs.to = t; drawRecs(); });
    box.querySelector("#rall")?.addEventListener("click", () => { rs.from = rs.to = null; drawRecs(); });
    box.querySelectorAll("[data-rec]").forEach((x) => (x.onclick = () => { rs.open = rs.open === x.dataset.rec ? null : x.dataset.rec; drawRecs(); }));
  };
  drawRecs();
  const tb = el.querySelector("#tabbtn");
  if (tb) tb.onclick = (e) => { e.preventDefault(); const sh = U.openSheet("Quanto ele ganha", `<div id="tbx"></div>`); earnTable(sh.querySelector("#tbx"), { barber: opts.barber }); };
}

/** Tabela do que o barbeiro ganha por serviço, por corte do plano e por produto. */
async function earnTable(el, opts = {}) {
  const t = await U.api("GET", `/staff/tabela${opts.barber ? `?barber=${opts.barber}` : ""}`);
  const row = (a, b, c) => `<div class="row" style="align-items:flex-start"><span>${a}${c ? `<br><small style="color:var(--muted)">${c}</small>` : ""}</span><b style="color:var(--green-ink, var(--green));white-space:nowrap">${b}</b></div>`;
  const main = t.services.filter((s) => !s.extra), extras = t.services.filter((s) => s.extra);
  const prodByCat = {}; for (const p of t.products) (prodByCat[p.cat] ||= []).push(p);
  el.innerHTML = `${opts.barber ? "" : `<h2 style="margin:4px 0 4px">Quanto eu ganho</h2>`}
    <p class="note" style="margin-top:0">${opts.barber ? "A parte dele" : "Sua parte"} nos serviços é <b>${t.rate}%</b>. Os valores mudam se o dono mudar preço ou comissão.</p>
    <div class="card"><div class="label">Serviços avulsos (cliente paga na hora)</div>
      ${main.map((s) => row(U.esc(s.name), U.brl(s.earn), `cliente paga ${U.brl(s.price)}`)).join("") || `<p class="note">Nenhum serviço.</p>`}</div>
    ${extras.length ? `<div class="card"><div class="label">Extras</div>
      ${extras.map((s) => row(`${U.esc(s.name)} · avulso`, U.brl(s.earn), `cliente paga ${U.brl(s.price)}`) + (s.earnSub !== null ? row(`${U.esc(s.name)} · assinante`, U.brl(s.earnSub), `assinante paga ${U.brl(s.priceSub)}`) : "")).join("")}</div>` : ""}
    <div class="card"><div class="label">Cortes do plano (assinante)</div>
      ${t.plans.map((p) => row(U.esc(p.name), `${U.brl(p.earn)} por vinda`, `plano ${U.brl(p.price)} ÷ ${t.divisor} = ${U.brl(p.perCut)} por corte${p.earn5 !== null ? ` · se vier 5 vezes no mês: ${U.brl(p.earn5)}` : ""}`)).join("")}
      <p class="note" style="margin:6px 0 0">Cada vinda do assinante vale o plano dividido por ${t.divisor}. Barba, sobrancelha e combo entram no Plano Completo.</p></div>
    <div class="card"><div class="label">Produtos e bebidas (por unidade vendida)</div>
      ${Object.entries(prodByCat).map(([c, list]) => `<div class="hint" style="margin-top:8px">${U.esc(c)}</div>${list.map((p) => row(U.esc(p.name), p.earn ? U.brl(p.earn) : "—", `vende por ${U.brl(p.price)}`)).join("")}`).join("") || `<p class="note">Nenhum produto à venda.</p>`}</div>
    ${t.goals ? `<div class="card"><div class="label">Bônus de meta no mês</div>${(t.goals.tiers || []).map((g) => row(`${g.n} atendimentos finalizados`, U.brl(g.bonus))).join("")}<p class="note" style="margin:6px 0 0">As faixas não somam: vale a maior que você bater.</p>${t.goals.subGoal?.bonus ? row(`Fechar ${t.goals.subGoal.n} clientes novos no plano`, U.brl(t.goals.subGoal.bonus), "conta quando o cliente paga o 1º mês") : ""}</div>` : ""}`;
}
