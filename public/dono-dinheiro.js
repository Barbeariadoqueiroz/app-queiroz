import { periodButton, bindPeriod, shortcuts } from "/periodo.js?v=1";
import { reciboHTML, reciboText, printRecibo, countOf, countTxt } from "/recibo.js?v=3";
import { photoBox, bindPhotoBoxes, sortProducts, sortBar, bindSortBar, catBar, byCat, bindCatBar } from "/fotos.js?v=3";
// Telas do dono: pagamentos aos barbeiros (acerto e vales), produtos e estoque, comissão e metas,
// vendas, fiado na ficha do cliente, aniversariantes e possíveis duplicados.
let U;
export function initDonoDinheiro(ui) { U = ui; return { ownerDash, ownerSummary, ownerCosts, ownerPayouts, ownerProducts, ownerMoney, ownerSales, ownerVisits, ownerBarberCommission, clientFiado, ownerPeople }; }

const reais = (c) => (c / 100).toFixed(2).replace(".", ",");
const cents = (v) => { const n = Number(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const d2 = (iso) => (iso || "").slice(0, 10).split("-").reverse().join("/");
const KIND = { avulso: "Avulso", plano: "Plano", produto: "Produto" };
const iso = (d) => d.toISOString().slice(0, 10);
const todayISO = () => { const t = new Date(Date.now() - 3 * 3600e3); return iso(t); };
const addD = (s, n) => iso(new Date(Date.parse(s) + n * 864e5));
const barbersOf = async () => (await U.api("GET", "/admin/team")).team.filter((t) => t.active !== false);

// ---------- Pagamentos aos barbeiros ----------
async function ownerPayouts(el, pre = {}) {
  const team = await barbersOf();
  if (!team.length) { el.innerHTML = `<h2 class="page-h">Pagar barbeiros</h2><div class="empty">Cadastre os barbeiros em Equipe › Barbeiros e horários.</div>`; return; }
  const t = todayISO();
  const st = { barber: pre.barber || team[0].id, from: pre.from || addD(t, -((new Date(t).getUTCDay() + 6) % 7)), to: pre.to || t, kinds: pre.kinds || ["avulso", "produto"], prev: null, hist: null, pick: new Set(), sel: new Set(), open: null };
  const load = async () => {
    [st.prev, st.hist] = await Promise.all([
      U.api("GET", `/admin/payouts/preview?barber=${st.barber}&from=${st.from}&to=${st.to}&kinds=${st.kinds.join(",")}`).catch((e) => ({ error: e.message })),
      U.api("GET", `/admin/payouts/${st.barber}`),
    ]);
    st.pick = new Set((st.prev.vales || []).map((v) => v.id));
    st.sel = new Set((st.prev.lines || []).map((l) => l.key));
  };
  const draw = () => {
    const p = st.prev; const b = team.find((x) => x.id === st.barber);
    const valeSum = (p.vales || []).filter((v) => st.pick.has(v.id)).reduce((a, v) => a + v.amount, 0);
    el.innerHTML = `<h2 class="page-h">Pagar barbeiros</h2>
      <p class="note" style="margin-top:0">Escolha o barbeiro e o período que quiser. Não precisa ser sábado nem dia 8. Os vales entram como desconto.</p>
      <div class="card"><div class="form">
        <label>Barbeiro<select id="pb">${team.map((x) => `<option value="${x.id}" ${x.id === st.barber ? "selected" : ""}>${U.esc(x.name)}</option>`).join("")}</select></label>
        <label>Período${periodButton(st.from, st.to, "per")}</label>
        <div class="toolbar" style="margin:0">${Object.entries(KIND).map(([k, n]) => `<label class="check"><input type="checkbox" data-k="${k}" ${st.kinds.includes(k) ? "checked" : ""}> ${n}</label>`).join("")}</div>
      </div></div>
      ${p.error ? `<div class="alert red">${U.esc(p.error)}</div>` : `
      ${p.overlap.length ? `<div class="alert"><b>Parte desse período já foi paga.</b>${p.overlap.map((o) => `<div style="font-size:14px">${d2(o.from)} a ${d2(o.to)} · ${o.kinds.map((k) => KIND[k]).join(", ")} · ${U.brl(o.total)} (pago em ${d2(o.paidAt)})</div>`).join("")}
        <div style="font-size:14px;margin-top:6px">${p.alreadyPaid?.n ? `${p.alreadyPaid.n} ${p.alreadyPaid.n === 1 ? "item já pago não entra" : "itens já pagos não entram"} de novo (${U.brl(p.alreadyPaid.amount)}). ` : ""}Abaixo aparece só o que ainda não foi pago. Pagou errado? Use "Desfazer pagamento" em Já pagos.</div></div>` : ""}
      <div class="card">
        <div class="label">${U.esc(b?.name || "")} · ${d2(st.from)} a ${d2(st.to)}</div>
        ${p.lines.length ? `<div class="hint">${countTxt(countOf({ lines: p.lines }))}. Marque o que vai pagar agora: o que ficar desmarcado continua em aberto.</div>
        <div class="toolbar" style="margin:6px 0"><button type="button" class="btn small ghost" data-sel="all">Marcar tudo</button>${p.lines.some((l) => l.kind === "plano") ? `<button type="button" class="btn small ghost" data-sel="plano">Só plano</button>` : ""}${p.lines.some((l) => l.kind === "avulso") ? `<button type="button" class="btn small ghost" data-sel="avulso">Só avulso</button>` : ""}${p.lines.some((l) => l.kind === "produto") ? `<button type="button" class="btn small ghost" data-sel="produto">Só produtos</button>` : ""}<button type="button" class="btn small ghost" data-sel="none">Desmarcar</button></div>
        ${p.lines.map((l) => `<label class="check row" style="justify-content:flex-start"><input type="checkbox" data-l="${U.esc(l.key)}" ${st.sel.has(l.key) ? "checked" : ""}> <span style="flex:1;color:var(--ink)">${d2(l.date)} ${l.start || ""} · ${KIND[l.kind]} · ${U.esc(l.client || "")} · ${U.esc(l.what)}</span><b>${U.brl(l.amount)}</b></label>`).join("")}` : `<p class="note">Nada nesse período.</p>`}
        <div class="row total"><span>Comissão marcada <small id="seln"></small></span><b id="selv"></b></div>
        ${p.vales.length ? `<div class="hint" style="margin-top:10px">Vales em aberto (marque os que vai descontar):</div>${p.vales.map((v) => `<label class="check row" style="justify-content:flex-start"><input type="checkbox" data-v="${v.id}" ${st.pick.has(v.id) ? "checked" : ""}> <span style="flex:1;color:var(--ink)">Vale de ${d2(v.date)}${v.note ? ` · ${U.esc(v.note)}` : ""}</span><b>− ${U.brl(v.amount)}</b></label>`).join("")}` : ""}
        <div class="form" style="margin-top:12px">
          <div class="two"><label>Bônus (opcional)<input id="bon" inputmode="decimal" placeholder="0,00"></label><label>Motivo do bônus<input id="bonn" maxlength="120" placeholder="Ex.: meta batida"></label></div>
          ${p.goal && p.goal.reached ? `<div class="hint">Meta: ${p.goal.done} atendimentos. Bônus de meta sugerido: ${U.brl(p.goal.reached.bonus)}${p.goal.qualityOk === false ? " (nota abaixo do mínimo: bônus não sai)" : ""}.</div>` : ""}
          <div class="two"><label>Forma<select id="pm"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option></select></label><label>Data do pagamento<input type="date" id="pd" value="${todayISO()}"></label></div>
        </div>
        <div class="row total"><span>Total a pagar</span><b id="tot"></b></div>
        <button class="btn" id="pay" ${p.lines.length || valeSum ? "" : "disabled"}>Registrar pagamento</button>
      </div>`}
      <div class="card"><div class="label">Dar vale (adiantamento)</div><div class="form" style="margin-top:8px">
        <div class="two"><label>Valor<input id="vv" inputmode="decimal" placeholder="50,00"></label><label>Forma<select id="vm"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option></select></label></div>
        <label>Observação<input id="vn" maxlength="120" placeholder="Opcional"></label>
        <button class="btn small" id="vale">Registrar vale para ${U.esc(b?.name?.split(" ")[0] || "")}</button></div></div>
      <h3 style="margin:20px 0 8px">Já pagos</h3>
      <div class="stack">${st.hist.payouts.map((x) => `<div class="card" style="margin:0"><div class="plan-head"><div><b>${U.brl(x.total)}</b> · ${x.method === "dinheiro" ? "Dinheiro" : "Pix"} em ${d2(x.paidAt)}</div></div>
        <div class="note" style="margin-top:4px">${d2(x.from)} a ${d2(x.to)} · ${x.kinds.map((k) => KIND[k]).join(", ")} · comissão ${U.brl(x.subtotal)}${x.bonus ? ` + bônus ${U.brl(x.bonus)}` : ""}${x.valeSum ? ` − vales ${U.brl(x.valeSum)}` : ""}</div>
        <div class="note" style="margin-top:2px"><b>${countTxt(countOf(x))}</b></div>
        ${st.open === x.id ? `<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:8px">${reciboHTML(x)}
          <div class="toolbar" style="margin:8px 0 0">${b?.phone ? `<a class="btn small" target="_blank" rel="noopener" href="${U.wa(b.phone, reciboText(x))}">Enviar ao barbeiro (WhatsApp)</a>` : ""}<button type="button" class="btn small ghost" data-copy="${x.id}">Copiar recibo</button><button type="button" class="btn small ghost" data-print="${x.id}">Imprimir / PDF</button></div></div>` : ""}
        <div class="toolbar" style="margin:8px 0 0"><button type="button" class="btn small ghost" data-rec="${x.id}">${st.open === x.id ? "Fechar recibo" : "Ver recibo"}</button><button type="button" class="btn small ghost" data-undopay="${x.id}">Desfazer pagamento</button></div></div>`).join("") || `<div class="empty">Nenhum pagamento registrado.</div>`}</div>
      ${st.hist.vales.length ? `<h3 style="margin:20px 0 8px">Vales</h3><div class="list">${st.hist.vales.map((v) => `<div class="row" style="padding:10px 14px"><span>${d2(v.date)} · ${U.esc(v.note || "Vale")} ${v.discounted ? `<span class="chip ok mini">descontado</span>` : `<span class="chip warn mini">em aberto</span>`}</span><span><b>${U.brl(v.amount)}</b> ${v.discounted ? "" : `<button class="btn small ghost" data-del="${v.id}">Apagar</button>`}</span></div>`).join("")}</div>` : ""}`;

    const reload = async () => { el.querySelector("#pay")?.setAttribute("disabled", ""); await load(); draw(); };
    el.querySelectorAll("[data-undopay]").forEach((b) => (b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Toque de novo para desfazer"; b.classList.remove("ghost"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Desfazer pagamento"; b.classList.add("ghost"); } }, 5000); return; }
      b.disabled = true;
      try { await U.api("POST", "/admin/payouts/cancel", { barberId: st.barber, id: b.dataset.undopay }); U.toast("Pagamento desfeito. Os valores voltaram a ficar em aberto."); await reload(); } catch (e) { U.toast(e.message); b.disabled = false; }
    }));
    el.querySelector("#pb").onchange = (e) => { st.barber = e.target.value; reload(); };
    bindPeriod(el, "per", () => st, (f, t2) => { st.from = f; st.to = t2; reload(); });
    el.querySelectorAll("[data-rec]").forEach((b) => (b.onclick = () => { st.open = st.open === b.dataset.rec ? null : b.dataset.rec; draw(); }));
    el.querySelectorAll("[data-print]").forEach((b) => (b.onclick = () => { if (!printRecibo(st.hist.payouts.find((y) => y.id === b.dataset.print))) U.toast("O navegador bloqueou a janela do recibo."); }));
    el.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => { const x = st.hist.payouts.find((y) => y.id === b.dataset.copy); try { await navigator.clipboard.writeText(reciboText(x)); U.toast("Recibo copiado."); } catch { U.toast("Não deu para copiar neste aparelho."); } }));
    const recalc = () => {
      if (!st.prev || st.prev.error) return;
      const ls = (st.prev.lines || []).filter((l) => st.sel.has(l.key));
      const vs = (st.prev.vales || []).filter((v) => st.pick.has(v.id)).reduce((a, v) => a + v.amount, 0);
      const sub = ls.reduce((a, l) => a + l.amount, 0); const bon = cents(el.querySelector("#bon")?.value) || 0;
      const n = el.querySelector("#seln"); if (n) n.textContent = `(${ls.length} de ${st.prev.lines.length})`;
      const sv = el.querySelector("#selv"); if (sv) sv.textContent = U.brl(sub);
      const tt = el.querySelector("#tot"); if (tt) tt.textContent = U.brl(sub + bon - vs);
      const pb = el.querySelector("#pay"); if (pb) pb.disabled = !(ls.length || vs || bon);
    };
    el.querySelectorAll("[data-l]").forEach((c) => (c.onchange = () => { c.checked ? st.sel.add(c.dataset.l) : st.sel.delete(c.dataset.l); recalc(); }));
    el.querySelectorAll("[data-sel]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.sel; st.sel = new Set((st.prev.lines || []).filter((l) => k === "all" || l.kind === k).map((l) => l.key));
      el.querySelectorAll("[data-l]").forEach((c) => (c.checked = st.sel.has(c.dataset.l))); recalc();
    }));
    recalc();
    el.querySelectorAll("[data-k]").forEach((c) => (c.onchange = () => { st.kinds = [...el.querySelectorAll("[data-k]:checked")].map((x) => x.dataset.k); if (!st.kinds.length) { st.kinds = ["avulso"]; } reload(); }));
    el.querySelectorAll("[data-v]").forEach((c) => (c.onchange = () => { c.checked ? st.pick.add(c.dataset.v) : st.pick.delete(c.dataset.v); recalc(); }));
    el.querySelector("#bon")?.addEventListener("input", recalc);
    const pay = el.querySelector("#pay");
    if (pay) pay.onclick = async () => {
      if (pay.dataset.c !== "1") { pay.dataset.c = "1"; pay.textContent = `Confirmar: paguei ${el.querySelector("#tot").textContent}`; return; }
      try {
        await U.api("POST", "/admin/payouts", { barberId: st.barber, from: st.from, to: st.to, kinds: st.kinds, keys: [...st.sel], bonus: cents(el.querySelector("#bon").value) || 0, bonusNote: el.querySelector("#bonn").value, valeIds: [...st.pick], method: el.querySelector("#pm").value, paidAt: el.querySelector("#pd").value });
        U.toast("Pagamento registrado. O barbeiro já vê em Meus recebimentos."); await reload();
      } catch (e) { U.toast(e.message); pay.dataset.c = ""; pay.textContent = "Registrar pagamento"; }
    };
    el.querySelector("#vale").onclick = async () => {
      const v = cents(el.querySelector("#vv").value); if (!(v > 0)) return U.toast("Digite o valor do vale.");
      try { await U.api("POST", "/admin/vales", { barberId: st.barber, amount: v, method: el.querySelector("#vm").value, note: el.querySelector("#vn").value }); U.toast("Vale registrado. Ele desconta no próximo pagamento."); await reload(); } catch (e) { U.toast(e.message); }
    };
    el.querySelectorAll("[data-del]").forEach((x) => (x.onclick = async () => { if (x.dataset.c !== "1") { x.dataset.c = "1"; x.textContent = "Confirmar"; return; } try { await U.api("DELETE", `/admin/vales/${st.barber}/${x.dataset.del}`); await reload(); } catch (e) { U.toast(e.message); } }));
  };
  el.innerHTML = `<div class="loading">Carregando…</div>`;
  await load(); draw();
}

// ---------- Produtos e estoque ----------
/** Selo de saúde do produto: quanto sobra para a casa depois do custo e da comissão. */
export function productHealth(p) {
  const cost = (p.cost || 0) + (p.extraCost || 0);
  const comm = p.commission?.type === "pct" ? Math.round((p.price * (p.commission.value || 0)) / 100) : (p.commission?.value || 0);
  const left = p.price - cost - comm;
  const pct = p.price > 0 ? Math.round((left / p.price) * 100) : 0;
  const level = left <= 0 ? "bad" : pct >= 30 ? "ok" : pct >= 15 ? "warn" : "bad";
  return { cost, comm, left, pct, level, label: level === "ok" ? "Saudável" : level === "warn" ? "Atenção" : "Não saudável" };
}

async function ownerProducts(el) {
  const r0 = await U.api("GET", "/admin/products");
  let cats = r0.categories || [];
  let list = sortProducts(r0.products.map((p) => ({ ...p, stock0: p.stock, commission: { ...p.commission } })));
  let fcat = "todas";
  let media = (await U.api("GET", "/admin/media")).map;
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Produtos e estoque</h2>
      <p class="note" style="margin-top:0">Bebidas e produtos que o barbeiro vende. O estoque baixa sozinho a cada venda. Custo extra = sacola, adesivo etc. O selo mostra quanto sobra para a barbearia depois do custo e da comissão.</p>
      <div class="card"><div class="plan-head"><div class="label">Categorias</div><button type="button" class="btn small ghost" id="cats">Editar categorias</button></div>
        <div class="chips-pick" style="margin-top:8px">${cats.map((c) => `<span class="chip off">${U.esc(c.name)}${c.drink ? " 🥤" : ""} · ${list.filter((p) => p.cat === c.id).length}</span>`).join("")}</div>
        <p class="note" style="margin:6px 0 0">🥤 = geladeira: entra na oferta de bebida e no filtro Geladeira do balanço.</p></div>
      ${catBar(cats, list, fcat)}${list.length > 1 ? sortBar() : ""}<div class="svc-list">${list.map((p, i) => { const h = productHealth(p); if (fcat !== "todas" && p.cat !== fcat && p.name) return `<div class="pr-card" data-i="${i}" data-hidden="1" hidden></div>`; return `<div class="card pr-card" data-i="${i}">
        <div class="plan-head"><b>${U.esc(p.name || "Novo produto")}</b><span class="chip ${h.level === "ok" ? "ok" : h.level === "warn" ? "warn" : "bad"}">${h.label}</span></div>
        ${photoBox("prod", p.id, media[`prod-${p.id}`])}
        <div class="note pr-health" style="margin:2px 0 10px">Sobra para a casa: <b>${U.brl(h.left)}</b> por unidade (${h.pct}% do preço) · comissão ${U.brl(h.comm)}</div>
        <div class="form">
          <div class="two"><label>Nome<input data-f="name" maxlength="60" value="${U.esc(p.name)}"></label>
            <label>Categoria<select data-f="cat">${cats.map((c) => `<option value="${U.esc(c.id)}" ${p.cat === c.id ? "selected" : ""}>${U.esc(c.name)}</option>`).join("")}</select></label></div>
          <div class="three"><label>Preço de venda<input data-f="price" inputmode="decimal" value="${reais(p.price)}"></label>
            <label>Custo (nota)<input data-f="cost" inputmode="decimal" value="${reais(p.cost || 0)}"></label>
            <label>Custo extra<input data-f="extraCost" inputmode="decimal" value="${reais(p.extraCost || 0)}"></label></div>
          <div class="three"><label>Comissão<select data-f="ctype"><option value="fixo" ${p.commission.type !== "pct" ? "selected" : ""}>R$ por unidade</option><option value="pct" ${p.commission.type === "pct" ? "selected" : ""}>% do preço</option></select></label>
            <label>Valor da comissão<input data-f="cval" inputmode="decimal" value="${p.commission.type === "pct" ? p.commission.value : reais(p.commission.value || 0)}"></label>
            <label>Estoque <span class="hint">vazio = não controla</span><input data-f="stock" type="number" min="0" value="${p.stock ?? ""}"></label></div>
          <div class="toolbar" style="margin:0"><label class="check"><input type="checkbox" data-f="alcohol" ${p.alcohol ? "checked" : ""}> Alcoólica (só para maiores de 18)</label>
            <label class="check"><input type="checkbox" data-f="active" ${p.active !== false ? "checked" : ""}> À venda</label>
            ${p.stock !== null && p.stock !== undefined && p.stock <= 2 ? `<span class="chip warn">estoque baixo</span>` : ""}</div>
        </div></div>`; }).join("") || `<div class="empty">Nenhum produto ainda.</div>`}</div>
      <div class="toolbar"><button class="btn small ghost" id="add">+ Novo produto</button><span style="flex:1"></span><button class="btn" id="save">Salvar produtos</button></div>`;
    bindPhotoBoxes(el, U.api, U.toast, (key, v) => { read(); if (v) media[key] = v; else delete media[key]; draw(); });
    bindSortBar(el, (m) => { read(); list = sortProducts(list, m); draw(); });
    bindCatBar(el, (c) => { read(); fcat = c; draw(); });
    el.querySelector("#cats").onclick = () => { read(); catsSheet(); };
    el.querySelector("#add").onclick = () => { read(); list.push({ name: "", cat: fcat !== "todas" ? fcat : (cats.find((c) => !c.drink) || cats[0])?.id, price: 0, cost: 0, extraCost: 0, commission: { type: "fixo", value: 0 }, stock: null, active: true }); draw(); };
    // Selects e caixinhas redesenham; nos campos de texto só atualiza o selo do cartão
    // (redesenhar ao sair do campo engolia o toque em "Salvar produtos").
    el.querySelectorAll(".pr-card select, .pr-card input[type=checkbox]:not([type=file])").forEach((x) => x.addEventListener("change", () => { read(); draw(); }));
    el.querySelectorAll(".pr-card input:not([type=file]):not([type=checkbox])").forEach((x) => x.addEventListener("input", () => {
      read(); const c = x.closest(".pr-card"); const p = list[+c.dataset.i]; const h = productHealth(p);
      const chip = c.querySelector(".plan-head .chip"); chip.className = `chip ${h.level === "ok" ? "ok" : h.level === "warn" ? "warn" : "bad"}`; chip.textContent = h.label;
      c.querySelector(".plan-head b").textContent = p.name || "Novo produto";
      const n = c.querySelector(".pr-health"); if (n) n.innerHTML = `Sobra para a casa: <b>${U.brl(h.left)}</b> por unidade (${h.pct}% do preço) · comissão ${U.brl(h.comm)}`;
    }));
    el.querySelector("#save").onclick = async () => {
      read();
      try { const r = await U.api("PUT", "/admin/products", { products: list }); cats = r.categories || cats; list = sortProducts(r.products.map((p) => ({ ...p, stock0: p.stock, commission: { ...p.commission } }))); U.toast("Produtos salvos."); draw(); }
      catch (e) { U.toast(e.message); }
    };
  };
  const catsSheet = () => {
    let cl = cats.map((c) => ({ ...c }));
    const sh = U.openSheet("Categorias", `<div id="cl"></div>`);
    const box = sh.querySelector("#cl");
    const rd = () => { cl = [...box.querySelectorAll("[data-ci]")].map((r) => ({ ...cl[+r.dataset.ci], name: r.querySelector("[data-cn]").value, drink: r.querySelector("[data-cd]").checked, offer: r.querySelector("[data-co]") ? r.querySelector("[data-co]").checked : true })); };
    const dr = () => {
      box.innerHTML = `<p class="note" style="margin-top:0">Crie quantas quiser (ex.: Bebidas, Cervejas, Cabelo, Barba, Pele). Para produto (pomada, sérum…), deixe a caixa de bebida <b>desmarcada</b>.</p>
        ${cl.map((c, i) => `<div class="card" data-ci="${i}" style="margin:0 0 8px"><div class="form"><label>Nome<input data-cn maxlength="30" value="${U.esc(c.name)}"></label>
          <div class="toolbar" style="margin:0"><label class="check"><input type="checkbox" data-cd ${c.drink ? "checked" : ""}> É bebida? <small style="opacity:.7">(entra na oferta de bebida)</small></label>
          ${c.drink ? "" : `<label class="check"><input type="checkbox" data-co ${c.offer !== false ? "checked" : ""}> Oferecer no agendamento <small style="opacity:.7">(cliente pode levar junto)</small></label>`}<span style="flex:1"></span>
          <button type="button" class="btn small ghost" data-cx="${i}">Apagar</button></div></div></div>`).join("")}
        <div class="toolbar"><button type="button" class="btn small ghost" id="cadd">+ Nova categoria</button><span style="flex:1"></span><button type="button" class="btn" id="csave">Salvar categorias</button></div>`;
      box.querySelector("#cadd").onclick = () => { rd(); cl.push({ name: "", drink: false, offer: true }); dr(); box.querySelector(`[data-ci="${cl.length - 1}"] [data-cn]`)?.focus(); };
      box.querySelectorAll("[data-cx]").forEach((b) => (b.onclick = () => { rd(); cl.splice(+b.dataset.cx, 1); dr(); }));
      box.querySelectorAll("[data-cd]").forEach((x) => (x.onchange = () => { rd(); dr(); }));
      box.querySelector("#csave").onclick = async () => {
        rd();
        try {
          cats = (await U.api("PUT", "/admin/prodcats", { categories: cl })).categories;
          const fresh = (await U.api("GET", "/admin/products")).products;
          list = list.map((p) => { const f = fresh.find((x) => x.id === p.id); return f ? { ...p, cat: f.cat } : p; });
          if (!cats.some((c) => c.id === fcat)) fcat = "todas";
          U.toast("Categorias salvas."); U.closeSheet(); draw();
        } catch (e) { U.toast(e.message); }
      };
    };
    dr();
  };
  const read = () => {
    list = [...el.querySelectorAll(".pr-card")].map((c) => {
      const old = list[+c.dataset.i]; if (c.dataset.hidden) return old; const f = (k) => c.querySelector(`[data-f=${k}]`);
      const ct = f("ctype").value;
      const sv = f("stock").value;
      return { ...old, name: f("name").value.trim(), cat: f("cat").value, kind: cats.find((x) => x.id === f("cat").value)?.drink ? "bebida" : "produto", price: cents(f("price").value) || 0, cost: cents(f("cost").value) || 0, extraCost: cents(f("extraCost").value) || 0,
        commission: { type: ct, value: ct === "pct" ? Number(String(f("cval").value).replace(",", ".")) || 0 : cents(f("cval").value) || 0 },
        stock: sv === "" ? null : Math.max(0, Math.round(Number(sv))), alcohol: f("alcohol").checked, active: f("active").checked };
    });
  };
  draw();
}

// ---------- Comissão e metas ----------
async function ownerMoney(el) {
  let m = await U.api("GET", "/admin/money-settings");
  const team = (await U.api("GET", "/admin/team").catch(() => ({ team: [] }))).team.filter((t) => t.active !== false);
  const today = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const d2 = (iso) => iso.split("-").reverse().join("/");
  const draw = () => {
    const br = m.barberRates || {};
    const hist = (m.rateHistory || []).filter((e) => e.from > "2000-01-01").slice().reverse();
    el.innerHTML = `<h2 class="page-h">Comissão e metas</h2>
      <p class="note" style="margin-top:0">Mudou aqui, já conta nas próximas contas. Combine por escrito com a equipe antes de mudar.</p>
      <div class="card"><div class="label">Comissão</div><div class="form" style="margin-top:8px">
        <div class="two"><label>Parte do barbeiro, geral (%)<input id="rate" type="number" min="0" max="100" value="${m.rate}"></label>
          <label>Corte do plano vale o plano ÷<input id="div" type="number" min="1" max="10" value="${m.planDivisor}"></label></div>
        <label class="check"><input type="checkbox" id="fifth" ${m.fifthDivides ? "checked" : ""}> Se o cliente vier 5 vezes no mês, divide por 5</label>
        ${team.length ? `<div class="label" style="margin-top:6px">% de cada barbeiro</div><div class="hint">Deixe vazio para usar a geral (${m.rate}%).</div>
        ${team.map((t) => `<label class="br-rate" style="display:flex;align-items:center;gap:10px"><span style="flex:1">${U.esc(t.name)}</span><input data-br="${t.id}" type="number" min="0" max="100" placeholder="${m.rate}" value="${Number.isFinite(br[t.id]) ? br[t.id] : ""}" style="width:90px"> %</label>`).join("")}` : ""}
        <label>Vale a partir de<input id="rfrom" type="date" value="${today}"></label>
        <div class="hint">A mudança de % vale só para atendimentos a partir dessa data. O que foi feito antes continua com a % antiga.</div>
        ${hist.length ? `<details><summary class="hint" style="cursor:pointer">Mudanças de comissão (${hist.length})</summary>${hist.map((e) => `<div class="row"><span>A partir de ${d2(e.from)}</span><span>geral ${e.rate}%${Object.entries(e.barberRates || {}).map(([id, v]) => ` · ${U.esc((team.find((t) => t.id === id)?.name || "barbeiro").split(" ")[0])} ${v}%`).join("")}</span></div>`).join("")}</details>` : ""}
        <div class="hint">Exemplo com o Plano Corte (R$ 100): cada corte vale ${U.brl(Math.round(10000 / m.planDivisor))} e o barbeiro recebe ${U.brl(Math.round((10000 / m.planDivisor) * m.rate / 100))}.</div>
      </div></div>
      <div class="card"><div class="label">Metas do mês</div><div class="form" style="margin-top:8px">
        <label class="check"><input type="checkbox" id="gon" ${m.goals.enabled ? "checked" : ""}> Metas ligadas</label>
        ${m.goals.tiers.map((t, i) => `<div class="two tier" data-i="${i}"><label>Atendimentos no mês<input data-t="n" type="number" min="1" value="${t.n}"></label><label>Bônus (R$)<input data-t="bonus" inputmode="decimal" value="${reais(t.bonus)}"></label></div>`).join("")}
        <div class="toolbar" style="margin:0"><button class="btn small ghost" id="addt">+ Faixa</button>${m.goals.tiers.length > 1 ? `<button class="btn small ghost" id="delt">− Tirar a última</button>` : ""}</div>
        <div class="hint">As faixas não somam: vale a maior que ele bateu.</div>
        <div class="two"><label>Nota mínima do mês<input id="minr" inputmode="decimal" value="${String(m.goals.minRating).replace(".", ",")}"></label>
          <span></span></div>
        <div class="label-s" style="margin-top:8px">Meta de clientes novos no plano (por barbeiro, no mês do plano)</div>
        <div class="two"><label>Clientes novos no plano<input id="sgn" type="number" min="1" value="${m.goals.subGoal?.n ?? 10}"></label>
          <label>Bônus ao bater (R$)<input id="sgb" inputmode="decimal" value="${reais(m.goals.subGoal?.bonus ?? 10000)}"></label></div>
        <div class="hint">Conta quando o cliente paga o 1º mês. Quem fechou: o que você marcar na ficha do cliente (senão, quem cadastrou).</div>
        <div class="label-s" style="margin-top:8px">Degraus da meta de planos por mês (aparecem no Início)</div>
        ${(m.goals.revenueSteps || []).map((x) => `<div class="two rstep"><label>Valor (R$)<input data-rv inputmode="decimal" value="${reais(x.v)}"></label><label>O que muda<input data-rl value="${U.esc(x.label || "")}"></label></div>`).join("")}
        <div class="toolbar" style="margin:0"><button class="btn small ghost" id="addrs">+ Degrau</button></div>
      </div></div>
      <div class="card"><div class="label">Pagar junto com o plano</div><div class="form" style="margin-top:8px">
        <label>Limite padrão por cliente (R$)<input id="fdl" inputmode="decimal" value="${reais(m.fiadoDefaultLimit)}"></label>
        <div class="hint">Só vale para quem você liberar na ficha do cliente. Cada um pode ter um limite próprio.</div>
      </div></div>
      <button class="btn" id="save">Salvar</button>`;
    const tiers = () => [...el.querySelectorAll(".tier")].map((r) => ({ n: Number(r.querySelector("[data-t=n]").value), bonus: cents(r.querySelector("[data-t=bonus]").value) || 0 }));
    el.querySelector("#addt").onclick = () => { m.goals.tiers = tiers(); const last = m.goals.tiers[m.goals.tiers.length - 1]; m.goals.tiers.push({ n: (last?.n || 80) + 20, bonus: (last?.bonus || 10000) + 10000 }); draw(); };
    const rsteps = () => [...el.querySelectorAll(".rstep")].map((x) => ({ v: cents(x.querySelector("[data-rv]").value) || 0, label: x.querySelector("[data-rl]").value })).filter((x) => x.v > 0);
    el.querySelector("#addrs").onclick = () => { m.goals.tiers = tiers(); m.goals.revenueSteps = [...rsteps(), { v: 0, label: "" }]; draw(); };
    const dl = el.querySelector("#delt"); if (dl) dl.onclick = () => { m.goals.tiers = tiers().slice(0, -1); draw(); };
    el.querySelector("#save").onclick = async () => {
      try {
        const barberRates = {}; el.querySelectorAll("[data-br]").forEach((i) => { if (i.value.trim() !== "") barberRates[i.dataset.br] = Number(i.value); });
        m = await U.api("PUT", "/admin/money-settings", { rate: Number(el.querySelector("#rate").value), barberRates, rateFrom: el.querySelector("#rfrom").value, planDivisor: Number(el.querySelector("#div").value), fifthDivides: el.querySelector("#fifth").checked,
          fiadoDefaultLimit: cents(el.querySelector("#fdl").value) || 0,
          goals: { enabled: el.querySelector("#gon").checked, tiers: tiers().sort((a, b) => a.n - b.n), minRating: Number(el.querySelector("#minr").value.replace(",", ".")), newSubBonus: 0, subGoal: { n: Number(el.querySelector("#sgn").value) || 10, bonus: cents(el.querySelector("#sgb").value) || 0 }, revenueSteps: rsteps() } });
        U.toast("Salvo."); draw();
      } catch (e) { U.toast(e.message); }
    };
  };
  draw();
}

// ---------- Vendas ----------
async function ownerSales(el) {
  const t = todayISO(); const ym = t.slice(0, 7);
  const prevM = (() => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); })();
  const lastDay = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
  const presets = { hoje: ["Hoje", t, t], mes: ["Este mês", `${ym}-01`, t], ant: ["Mês passado", `${prevM}-01`, lastDay(prevM)] };
  const st = { p: "mes", from: presets.mes[1], to: presets.mes[2], kind: "tudo" };
  const PAYN = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão", fiado: "Junto com o plano" };
  const load = async () => {
    el.innerHTML = `<h2 class="page-h">Vendas e estoque</h2><div class="loading">Carregando…</div>`;
    let r; try { r = await U.api("GET", `/admin/sales?from=${st.from}&to=${st.to}`); } catch (e) { el.innerHTML = `<h2 class="page-h">Vendas e estoque</h2><div class="alert red">${U.esc(e.message)}</div>`; return; }
    const cats = r.categories || [];
    const pr = (id) => r.products.find((p) => p.id === id);
    const kindOf = (id) => id;
    const okKind = (id, kind) => {
      if (st.kind === "tudo") return true;
      const p = pr(id); const k = p?.kind || kind || "produto";
      if (st.kind === "bebida") return k === "bebida";
      return p ? p.cat === st.kind : false;
    };
    const sales = r.sales.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    let tot = 0, cost = 0, comm = 0, fiado = 0; const byBarber = new Map(), byProd = new Map(), byPay = new Map();
    const P = (id, name) => { if (!byProd.has(id)) byProd.set(id, { name, q: 0, v: 0, lucro: 0, inQ: 0, inV: 0 }); return byProd.get(id); };
    const shown = [];
    for (const s of sales) {
      let any = false;
      for (const i of s.items) {
        if (!okKind(kindOf(i.id))) continue; any = true;
        const v = i.price * i.qty; const c = i.commission?.type === "pct" ? Math.round((v * i.commission.value) / 100) : (i.commission?.value || 0) * i.qty;
        const ct = (i.cost || 0) * i.qty;
        tot += v; cost += ct; comm += c; if (s.pay === "fiado") fiado += v;
        byBarber.set(s.barberName, (byBarber.get(s.barberName) || 0) + v);
        const pk = s.pay === "fiado" ? "fiado" : (s.method || "dinheiro"); byPay.set(pk, (byPay.get(pk) || 0) + v);
        const bp = P(i.id, i.name); bp.q += i.qty; bp.v += v; bp.lucro += v - ct - c;
      }
      if (any) shown.push(s);
    }
    let buy = 0; const moves = r.moves.filter((m) => okKind(m.productId, m.kind)).sort((a, b) => b.at.localeCompare(a.at));
    for (const m of moves) if (m.type === "entrada") { buy += m.total; const bp = P(m.productId, m.name); bp.inQ += m.qty; bp.inV += m.total; }
    const lucro = tot - cost - comm;
    const tile = (v, l, cls = "") => `<div class="tile ${cls}" style="cursor:default"><b>${v}</b><span>${l}</span></div>`;
    const stockOf = (id) => r.products.find((p) => p.id === id)?.stock;
    el.innerHTML = `<h2 class="page-h">Vendas e estoque</h2>
      <p class="note" style="margin-top:0">Balanço da geladeira e dos produtos: o que entrou de dinheiro, o que custou, a comissão e o que sobrou para a casa. "Compras de estoque" conta quando você aumenta o estoque em Ajustes › Produtos e estoque (pelo custo da nota).</p>
      <div class="chips-pick" style="margin-bottom:8px">${Object.entries(presets).map(([k, v]) => `<button class="chip ${st.p === k ? "" : "off"}" data-p="${k}">${v[0]}</button>`).join("")}<button class="chip ${st.p === "livre" ? "" : "off"}" data-pick>Escolher datas</button></div>
      <div style="margin-bottom:10px">${periodButton(st.from, st.to, "per")}</div>
      <div class="chips-pick" style="margin-bottom:12px">${[["tudo", "Tudo"], ["bebida", "Geladeira (todas as bebidas)"], ...cats.filter((c) => r.products.some((p) => p.cat === c.id)).map((c) => [c.id, c.name])].filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i).map(([k, v]) => `<button class="chip ${st.kind === k ? "" : "off"}" data-k="${k}">${v}</button>`).join("")}</div>
      <div class="tiles">${tile(U.brl(tot), "Faturamento (vendido)")}${tile(U.brl(cost), "Custo do que saiu")}${tile(U.brl(comm), "Comissão da equipe")}${tile(U.brl(lucro), "Lucro da casa", lucro < 0 ? "red" : "")}
        ${tile(U.brl(buy), "Compras de estoque (saída de dinheiro)")}${tile(U.brl(fiado), "Junto com o plano (a receber)", fiado ? "red" : "")}</div>
      <div class="card"><div class="label">Entradas e saídas de dinheiro no período</div>
        <div class="row"><span>Entrou (vendas pagas)</span><b>${U.brl(tot - fiado)}</b></div>
        <div class="row"><span>Saiu: compras de estoque</span><b>− ${U.brl(buy)}</b></div>
        <div class="row"><span>Saiu: comissão das vendas</span><b>− ${U.brl(comm)}</b></div>
        <div class="row total"><span>Saldo do período</span><span>${U.brl(tot - fiado - buy - comm)}</span></div>
        <p class="note" style="margin:6px 0 0">O saldo pode ficar negativo num mês em que você comprou estoque para vender depois. Para ver se o produto dá lucro, olhe o "Lucro da casa".</p></div>
      ${byPay.size ? `<div class="card"><div class="label">Por forma de pagamento</div>${[...byPay].map(([k, v]) => `<div class="row"><span>${PAYN[k] || k}</span><b>${U.brl(v)}</b></div>`).join("")}</div>` : ""}
      ${byProd.size ? `<div class="card"><div class="label">Por produto</div>${[...byProd.entries()].sort((a, b) => b[1].v - a[1].v).map(([id, x]) => `<div class="row" style="align-items:flex-start"><span><b>${U.esc(x.name)}</b><br><small>Vendeu ${x.q} un.${x.inQ ? ` · entrou ${x.inQ} un. (${U.brl(x.inV)})` : ""}${stockOf(id) !== null && stockOf(id) !== undefined ? ` · estoque agora: ${stockOf(id)}` : ""}</small></span><span style="text-align:right"><b>${U.brl(x.v)}</b><br><small>lucro ${U.brl(x.lucro)}</small></span></div>`).join("")}</div>` : ""}
      ${byBarber.size ? `<div class="card"><div class="label">Por quem vendeu</div>${[...byBarber].map(([n, v]) => `<div class="row"><span>${U.esc(n)}</span><b>${U.brl(v)}</b></div>`).join("")}</div>` : ""}
      ${moves.length ? `<div class="card"><div class="label">Entradas e ajustes de estoque</div>${moves.map((m) => `<div class="row"><span>${d2(m.date)} · ${U.esc(m.name)} <small>${m.type === "entrada" ? `+${m.qty} un.` : `ajuste ${m.qty} un.`}</small></span><b>${m.type === "entrada" ? U.brl(m.total) : "—"}</b></div>`).join("")}</div>` : ""}
      <div class="label" style="margin:14px 0 6px">Vendas (${shown.length})</div><p class="note" style="margin:0 0 6px">Lançou errado ou repetido? Toque em "Desfazer venda": o estoque volta e sai do balanço, da comissão, do que ia junto com o plano e dos pontos.</p>
      <div class="list">${shown.map((s) => `<div class="row" style="padding:10px 14px"><span>${d2(s.date)} ${s.time} · ${U.esc(s.buyerName)} · ${s.items.filter((i) => okKind(kindOf(i.id))).map((i) => `${i.qty}× ${U.esc(i.name)}`).join(", ")} <small>(${U.esc(s.barberName)}${s.pay === "fiado" ? ", fiado" : s.method ? `, ${PAYN[s.method] || s.method}` : ""})</small><br><button type="button" class="btn small ghost" data-undo="${s.date}/${s.id}" style="margin-top:6px">Desfazer venda</button></span><b>${U.brl(s.total)}</b></div>`).join("") || `<div class="empty">Nenhuma venda nesse período.</div>`}</div>`;
    el.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { st.p = b.dataset.p; if (presets[st.p]) { st.from = presets[st.p][1]; st.to = presets[st.p][2]; } load(); }));
    el.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => { st.kind = b.dataset.k; load(); }));
    el.querySelectorAll("[data-undo]").forEach((b) => (b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Toque de novo para desfazer"; b.classList.remove("ghost"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Desfazer venda"; b.classList.add("ghost"); } }, 5000); return; }
      b.disabled = true;
      try { await U.api("POST", `/admin/sales/${b.dataset.undo}/cancel`); U.toast("Venda desfeita. O estoque voltou."); load(); } catch (e) { U.toast(e.message); b.disabled = false; }
    }));
    bindPeriod(el, "per", () => st, (f, t2) => { st.p = "livre"; st.from = f; st.to = t2; load(); });
    el.querySelector("[data-pick]")?.addEventListener("click", () => el.querySelector("#per").click());
  };
  await load();
}

// ---------- Atendimentos: assinantes, cadastrados e sem cadastro ----------
async function ownerVisits(el) {
  const t = todayISO(); const ym = t.slice(0, 7);
  const prev = (() => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); })();
  const lastDay = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
  const presets = { mes: ["Este mês", `${ym}-01`, t], ant: ["Mês passado", `${prev}-01`, lastDay(prev)], ano: ["Este ano", `${t.slice(0, 4)}-01-01`, t] };
  const st = { p: "mes", from: presets.mes[1], to: presets.mes[2] };
  const MN = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const load = async () => {
    el.innerHTML = `<h2 class="page-h">Atendimentos</h2><div class="loading">Carregando…</div>`;
    let r; try { r = await U.api("GET", `/admin/atendimentos?from=${st.from}&to=${st.to}`); } catch (e) { el.innerHTML = `<h2 class="page-h">Atendimentos</h2><div class="alert red">${U.esc(e.message)}</div>`; return; }
    const all = r.tot.plano.n + r.tot.cadastrado.n + r.tot.sem.n;
    const pc = (n) => (all ? Math.round((n * 100) / all) : 0);
    const cell = (x) => `${x.n}${x.v ? ` <small>· ${U.brl(x.v)}</small>` : ""}`;
    el.innerHTML = `<h2 class="page-h">Atendimentos</h2>
      <p class="note" style="margin-top:0">Só atendimentos finalizados. Sem cadastro = marcado só com o nome, sem ficha.</p>
      <div class="chips-pick" style="margin-bottom:8px">${Object.entries(presets).map(([k, v]) => `<button class="chip ${st.p === k ? "" : "off"}" data-p="${k}">${v[0]}</button>`).join("")}<button class="chip ${st.p === "livre" ? "" : "off"}" data-pick>Escolher datas</button></div>
      <div style="margin-bottom:10px">${periodButton(st.from, st.to, "per")}</div>
      <div class="tiles"><div class="tile" style="cursor:default"><b>${all}</b><span>Atendimentos</span></div>
        <div class="tile" style="cursor:default"><b>${r.tot.plano.n}</b><span>Assinantes (${pc(r.tot.plano.n)}%)</span></div>
        <div class="tile" style="cursor:default"><b>${r.tot.cadastrado.n}</b><span>Avulsos cadastrados (${pc(r.tot.cadastrado.n)}%) · ${U.brl(r.tot.cadastrado.v)}</span></div>
        <div class="tile" style="cursor:default"><b>${r.tot.sem.n}</b><span>Sem cadastro (${pc(r.tot.sem.n)}%) · ${U.brl(r.tot.sem.v)}</span></div></div>
      ${r.byBarber.length ? `<div class="card"><div class="label">Por barbeiro</div>${r.byBarber.map((b) => `<div class="row" style="align-items:flex-start"><span><b>${U.esc(b.name)}</b><br><small>Assinantes ${b.plano.n} · Cadastrados ${cell(b.cadastrado)} · Sem cadastro ${cell(b.sem)}</small></span><b>${b.plano.n + b.cadastrado.n + b.sem.n}</b></div>`).join("")}</div>` : ""}
      ${r.byMonth.length > 1 ? `<div class="card"><div class="label">Mês a mês</div>${r.byMonth.map((m) => `<div class="row"><span>${MN[Number(m.month.slice(5)) - 1]}/${m.month.slice(2, 4)}</span><small>Assin. ${m.plano} · Cadastr. ${m.cadastrado} · Sem cad. ${m.sem}</small></div>`).join("")}</div>` : ""}
      <div class="card"><div class="label">Quem veio sem cadastro</div>
        ${r.walkins.map((w) => `<div class="row"><span>${U.esc(w.name)} <small>· última vez ${d2(w.last)}</small></span><span>${w.n}× ${w.v ? `<small>${U.brl(w.v)}</small>` : ""}</span></div>`).join("") || `<p class="note">Ninguém sem cadastro nesse período.</p>`}
        ${r.walkins.some((w) => w.n >= 2) ? `<p class="note" style="margin:6px 0 0">Quem voltou 2 vezes ou mais é um bom candidato a cadastrar (e a virar assinante).</p>` : ""}</div>`;
    el.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { st.p = b.dataset.p; if (presets[st.p]) { st.from = presets[st.p][1]; st.to = presets[st.p][2]; } load(); }));
    bindPeriod(el, "per", () => st, (f, t2) => { st.p = "livre"; st.from = f; st.to = t2; load(); });
    el.querySelector("[data-pick]")?.addEventListener("click", () => el.querySelector("#per").click());
  };
  await load();
}

// ---------- Comissão de cada barbeiro (visão do dono) ----------
async function ownerBarberCommission(el, commissionPage) {
  const team = await barbersOf();
  if (!team.length) { el.innerHTML = `<div class="empty">Nenhum barbeiro cadastrado.</div>`; return; }
  let cur = team[0].id;
  const draw = async () => {
    el.innerHTML = `<h2 class="page-h">Comissão por barbeiro</h2><div class="chips-pick" style="margin-bottom:12px">${team.map((t) => `<button class="chip ${t.id === cur ? "" : "off"}" data-b="${t.id}">${U.esc(t.name.split(" ")[0])}</button>`).join("")}</div><div id="cm"></div>
      <p class="note">Para pagar, vá em Dinheiro › Pagar barbeiros.</p>`;
    el.querySelectorAll("[data-b]").forEach((b) => (b.onclick = () => { cur = b.dataset.b; draw(); }));
    const name = team.find((t) => t.id === cur).name;
    await commissionPage(el.querySelector("#cm"), { user: { id: cur } }, { barber: cur, title: `Comissão de ${U.esc(name.split(" ")[0])}` });
  };
  await draw();
}

// ---------- Fiado na ficha do cliente ----------
async function clientFiado(c, el, refresh) {
  if (!el) return;
  const f = c.fiado || { enabled: false, limit: null, balance: 0 };
  const ms = f.limit === null ? await U.api("GET", "/admin/money-settings").catch(() => ({ fiadoDefaultLimit: 3000 })) : null;
  const limit = f.limit ?? ms.fiadoDefaultLimit;
  el.innerHTML = `<div class="card" style="margin-top:12px"><div class="label">Pagar junto com o plano</div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="fon" ${f.enabled ? "checked" : ""}> Pode deixar bebida e produto para pagar junto com o plano</label>
    <div class="toolbar" style="margin:8px 0 0"><span>Limite:</span><button class="btn small ghost" data-l="-1000">−</button><b id="fl">${U.brl(limit)}</b><button class="btn small ghost" data-l="1000">+</button></div>
    <div class="row" style="margin-top:8px"><span>Deve agora</span><b style="${f.balance ? "color:var(--red)" : ""}">${U.brl(f.balance || 0)}</b></div>
    ${f.balance ? `<button class="btn small" id="fpaid">Recebi (zerar)</button>` : ""}
    <p class="note">Vai junto no Pix do plano do dia 8. Sem pagar até o dia 11, a partir do dia 12 só paga na hora.</p></div>`;
  let lim = limit;
  const save = async (body) => { try { await U.api("PUT", `/admin/fiado/${c.id}`, body); } catch (e) { U.toast(e.message); } };
  el.querySelector("#fon").onchange = async (e) => { await save({ enabled: e.target.checked, limit: lim }); c.fiado = { ...f, enabled: e.target.checked, limit: lim }; U.toast(e.target.checked ? "Liberado." : "Desligado."); };
  el.querySelectorAll("[data-l]").forEach((b) => (b.onclick = async () => { lim = Math.max(0, lim + Number(b.dataset.l)); el.querySelector("#fl").textContent = U.brl(lim); await save({ limit: lim }); c.fiado = { ...f, limit: lim }; }));
  const fp = el.querySelector("#fpaid");
  if (fp) fp.onclick = async () => { if (fp.dataset.c !== "1") { fp.dataset.c = "1"; fp.textContent = `Confirmar: recebi ${U.brl(f.balance)}`; return; } try { await U.api("POST", `/admin/fiado/${c.id}/paid`); U.toast("Zerado."); refresh && refresh(); } catch (e) { U.toast(e.message); } };
}

// ---------- Aniversariantes, possíveis duplicados e fiado a receber ----------
function ownerPeople(el, data, openClient) {
  const b = data.birthdays || [], dup = data.duplicates || [], fo = data.fiadoOpen || [];
  el.innerHTML = `<h2 class="page-h">Aniversários, a receber e repetidos</h2>
    <div class="card"><div class="label">Aniversariantes dos próximos 7 dias</div>
      ${b.map((x) => `<div class="row"><span>${x.inDays === 0 ? "<b>Hoje</b>" : x.inDays === 1 ? "Amanhã" : x.date} · ${U.esc(x.name)}${x.of ? ` <small>(dependente de ${U.esc(x.of.split(" ")[0])})</small>` : ""} · ${x.age} anos</span><button class="btn small ghost" data-open="${x.id}">Abrir ficha</button></div>`).join("") || `<p class="note">Ninguém faz aniversário nesta semana.</p>`}
      <p class="note">Para dar os pontos de presente, abra a ficha e use "Dar pontos".</p></div>
    <div class="card"><div class="label">A receber junto com o plano</div>
      ${fo.map((x) => `<div class="row"><span>${U.esc(x.name)} <small>(limite ${U.brl(x.limit)})</small></span><span><b style="color:var(--red)">${U.brl(x.balance)}</b> <button class="btn small ghost" data-open="${x.id}">Abrir</button></span></div>`).join("") || `<p class="note">Ninguém está devendo.</p>`}
      ${fo.length ? `<div class="row total"><span>Total</span><b>${U.brl(data.fiadoTotal)}</b></div>` : ""}</div>
    <div class="card"><div class="label">Possíveis cadastros repetidos</div>
      ${dup.map((d) => `<div style="border-top:1px solid var(--line);padding:10px 0"><div class="note" style="margin:0 0 6px">${U.esc(d.why)}</div>
        ${[d.a, d.b].map((x) => `<div class="row" style="border:0;padding:4px 0"><span>${U.esc(x.name)} · ${U.esc(x.phoneLabel || "sem celular")} · ${U.esc(x.planName)}</span><button class="btn small ghost" data-open="${x.id}">Abrir</button></div>`).join("")}</div>`).join("") || `<p class="note">Nenhum repetido encontrado.</p>`}
      <p class="note">Para resolver: abra o cadastro que sobrou (normalmente o sem celular ou sem plano) e use "Desativar". Juntar o histórico dos dois automaticamente ainda não existe.</p></div>`;
  el.querySelectorAll("[data-open]").forEach((x) => (x.onclick = () => openClient(x.dataset.open)));
}

// ---------- Custos de material (CMV) e margem ----------
async function ownerCosts(el) {
  let r = await U.api("GET", "/admin/custos");
  let list = r.list.map((x) => ({ ...x }));
  const pct = (v) => (v === null || v === undefined ? "—" : `${String(v).replace(".", ",")}%`);
  const draw = () => {
    const m = r.margin;
    const live = list.reduce((a, x) => a + (x.packQty ? (x.packPrice / x.packQty) * (x.perClient ?? 1) : 0), 0);
    const cmvBad = live > r.planCMV, mBad = m && m.margem !== null && m.margem < r.marginMin;
    el.innerHTML = `<h2 class="page-h">Custos de material e margem</h2>
      <p class="note" style="margin-top:0">Toda vez que comprar, troque o preço pago e a quantidade do item. O custo por cliente se recalcula sozinho.</p>
      <div class="tiles" style="grid-template-columns:repeat(2,1fr)">
        <div class="tile" style="cursor:default${cmvBad ? ";border-color:var(--red,#c00)" : ""}"><b>${U.brl(Math.round(live))}</b><span>Material por cliente<br><small>para planejar: ${U.brl(r.planCMV)}</small></span></div>
        <div class="tile" style="cursor:default${mBad ? ";border-color:var(--red,#c00)" : ""}"><b>${pct(m?.margem)}</b><span>Margem do mês<br><small>mínimo: ${r.marginMin}%</small></span></div>
      </div>
      ${cmvBad ? `<div class="alert red">O material por cliente passou de ${U.brl(r.planCMV)}.</div>` : ""}
      ${mBad ? `<div class="alert red">A margem do mês está abaixo de ${r.marginMin}%.</div>` : ""}
      ${m ? `<div class="card"><div class="label">Mês do plano: ${m.from.slice(8)}/${m.from.slice(5, 7)} a ${m.to.slice(8)}/${m.to.slice(5, 7)} (${m.done} de ${m.full} dias)</div>
        <div class="row"><span>Avulso atendido</span><span>${U.brl(m.avulso)}</span></div>
        <div class="row"><span>Planos (proporcional aos dias)</span><span>${U.brl(m.planos)}</span></div>
        <div class="row total"><span>Faturamento dos serviços</span><span>${U.brl(m.receita)}</span></div>
        <div class="row"><span>Comissão dos barbeiros</span><span>− ${U.brl(m.comissao)}</span></div>
        <div class="row"><span>Material (${m.clients} clientes × ${U.brl(m.cmv)})</span><span>− ${U.brl(m.material)}</span></div>
        <div class="row total"><span>Sobra para a barbearia</span><span>${U.brl(m.sobra)} · ${pct(m.margem)}</span></div>
        <p class="note" style="margin:6px 0 0">Só serviços (produtos têm a conta deles em Vendas e estoque). Planos = soma dos planos ativos (${U.brl(m.planosMes)} no mês). Atualiza a cada hora.</p></div>` : ""}
      <div class="card"><div class="label">Materiais</div>
        ${list.map((x, i) => { const per = x.packQty ? x.packPrice / x.packQty : 0; return `<div class="mat" data-i="${i}" style="border-bottom:1px solid var(--field-line);padding:10px 0">
          <div style="display:flex;gap:8px;align-items:center"><input data-m="name" value="${U.esc(x.name)}" style="flex:1;min-width:0;font-weight:600">${x.id ? `<button type="button" class="btn small" data-buy="${i}">Comprei</button>` : ""}<button type="button" class="btn small ghost" data-del="${i}" aria-label="Tirar">✕</button></div>
          <div class="buybox" data-bb="${i}" hidden style="margin-top:6px;padding:8px;border-radius:10px;background:var(--surface-2,rgba(127,127,127,.08))"><div class="two"><label>Quanto paguei (R$)<input data-b="p" inputmode="decimal"></label><label>Quantidade que veio<input data-b="q" inputmode="decimal" value="${String(x.packQty).replace(".", ",")}"></label></div>
            <button type="button" class="btn small block" data-bsave="${i}" style="margin-top:6px">Registrar compra</button></div>
          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:6px;font-size:13px"><label>Paguei R$<input data-m="packPrice" style="width:100%" inputmode="decimal" value="${reais(x.packPrice)}"></label>
            <label>Qtd. que veio<input data-m="packQty" style="width:100%" inputmode="decimal" value="${String(x.packQty).replace(".", ",")}"></label>
            <label>Usa p/ cliente<input data-m="perClient" style="width:100%" inputmode="decimal" value="${String(x.perClient ?? 1).replace(".", ",")}"></label></div>
          <small>${U.brl(Math.round(per * 100) / 100)} cada · <b>${U.brl(Math.round(per * (x.perClient ?? 1)))}</b> por cliente</small></div>`; }).join("")}
        <p class="hint" style="margin:6px 0 0">"Usa p/ cliente": 0,5 = uma unidade dá para 2 clientes (cápsula). 1,1 = 10% a mais por desperdício.</p>
        <div class="toolbar" style="margin:8px 0 0"><button class="btn small ghost" id="addm">+ Item</button></div></div>
      ${r.history ? `<div class="card"><div class="label">Gasto real por cliente (pelas compras)</div>
        ${r.history.months.map((h) => `<div class="row"><span>${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+h.month.slice(5) - 1]}/${h.month.slice(2, 4)} · ${U.brl(h.spent)} ÷ ${h.clients} clientes</span><b>${h.perClient === null ? "—" : U.brl(h.perClient)}</b></div>`).join("")}
        <div class="row total"><span>Média dos 4 meses</span><span>${r.history.avg === null ? "—" : U.brl(r.history.avg)}</span></div>
        <p class="note" style="margin:6px 0 0">É o que você realmente gastou, já contando quem não tomou café ou não usou algo. Compra grande num mês sobe aquele mês: olhe a média. Só conta o que for lançado em "Comprei".</p></div>` : ""}
      <div class="card form"><div class="label">Alertas</div>
        <div class="two"><label>Material por cliente para planejar (R$)<input id="pcmv" inputmode="decimal" value="${reais(r.planCMV)}"></label>
          <label>Margem mínima (%)<input id="mmin" inputmode="decimal" value="${r.marginMin}"></label></div></div>
      <button class="btn block" id="msave">Salvar</button>
      ${r.buys.length ? `<details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">Compras e mudanças de preço (${r.buys.length})</summary>
        <ul class="history">${r.buys.map((b) => `<li><div><b>${U.esc(b.name)}</b><small>${b.date.slice(8)}/${b.date.slice(5, 7)} · ${b.adjust ? "ajuste:" : ""} paguei ${U.brl(b.packPrice)} por ${String(b.packQty).replace(".", ",")}</small></div><span>${b.before !== null ? `${U.brl(Math.round(b.before))} → ` : ""}<b>${U.brl(Math.round(b.after))}</b> cada</span></li>`).join("")}</ul></details>` : ""}`;
    const num = (v) => Number(String(v).replace(",", ".")) || 0;
    const read = () => { list = [...el.querySelectorAll(".mat")].map((row) => { const g = (k) => row.querySelector(`[data-m=${k}]`).value; return { ...list[+row.dataset.i], name: g("name"), packPrice: cents(g("packPrice")) || 0, packQty: num(g("packQty")), perClient: num(g("perClient")) }; }); };
    el.querySelectorAll(".mat [data-m]").forEach((i) => (i.onchange = () => { read(); draw(); }));
    el.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { read(); list.splice(+b.dataset.del, 1); draw(); }));
    el.querySelectorAll("[data-buy]").forEach((b) => (b.onclick = () => { const bx = el.querySelector(`[data-bb="${b.dataset.buy}"]`); bx.hidden = !bx.hidden; if (!bx.hidden) bx.querySelector("[data-b=p]").focus(); }));
    el.querySelectorAll("[data-bsave]").forEach((b) => (b.onclick = async () => {
      const i = +b.dataset.bsave, bx = el.querySelector(`[data-bb="${i}"]`);
      b.disabled = true;
      try { await U.api("POST", "/admin/custos/compra", { id: list[i].id, packPrice: cents(bx.querySelector("[data-b=p]").value), packQty: num(bx.querySelector("[data-b=q]").value) });
        r = await U.api("GET", "/admin/custos"); list = r.list.map((x) => ({ ...x })); U.toast("Compra registrada."); draw(); }
      catch (err) { U.toast(err.message); b.disabled = false; }
    }));
    el.querySelector("#addm").onclick = () => { read(); list.push({ name: "", packPrice: 0, packQty: 1, perClient: 1 }); draw(); };
    el.querySelector("#msave").onclick = async (e) => {
      read(); e.currentTarget.disabled = true;
      try { await U.api("PUT", "/admin/custos", { list, planCMV: cents(el.querySelector("#pcmv").value) || 0, marginMin: num(el.querySelector("#mmin").value) });
        r = await U.api("GET", "/admin/custos"); list = r.list.map((x) => ({ ...x })); U.toast("Salvo."); draw(); }
      catch (err) { U.toast(err.message); e.currentTarget.disabled = false; }
    };
  };
  draw();
}

// ---------- Resumo do mês (início do Dinheiro): planos, avulsos, produtos e meta ----------
const HIDE_KEY = "queiroz-ocultar-valores";
async function ownerSummary(el) {
  const r = await U.api("GET", "/admin/faturamento");
  let hide = localStorage.getItem(HIDE_KEY) === "1";
  const cyc = (c) => { const [y, m] = c.split("-"); return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+m - 1]}/${y}`; };
  const draw = () => {
    const m = (v) => (hide ? "R$ •••••" : U.brl(v));
    const p = r.plano, a = r.avulso, pr = r.produtos, mt = r.meta;
    const pct = Math.min(100, mt.pct);
    const more = Math.ceil(mt.falta / (mt.avgPlan || 11000));
    const row = (l, v, sub = "") => `<div class="row" style="padding:7px 0"><span>${l}${sub ? `<br><small class="note" style="margin:0">${sub}</small>` : ""}</span><b>${v}</b></div>`;
    el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 class="page-h" style="margin:0">Resumo do mês</h2>
        <button class="btn small ghost" id="eye" aria-label="${hide ? "Mostrar valores" : "Esconder valores"}">${hide ? "👁 Mostrar" : "🙈 Esconder"}</button></div>
      <p class="note" style="margin:4px 0 12px">Mês do plano ${cyc(r.cycle)}: ${d2(r.from)} a ${d2(r.to)}.</p>
      <div class="card"><div class="label">Meta de planos ${mt.label ? `· ${U.esc(mt.label)}` : ""}</div>
        <div style="font-size:28px;font-weight:700;margin:4px 0">${String(mt.pct).replace(".", ",")}%</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        ${mt.falta > 0 ? `<p class="note" style="margin:6px 0 0">Faltam <b>${m(mt.falta)}</b> para ${m(mt.target)} por mês em planos (cerca de <b>${more}</b> assinante${more === 1 ? "" : "s"} a mais).</p>` : `<p class="note" style="margin:6px 0 0">Meta de ${m(mt.target)} batida! 🎉</p>`}</div>
      <div class="card" style="margin-top:12px"><div class="label">Total do mês</div>
        ${row("Já entrou", m(r.realizado), "planos pagos (e os que pagam fora do app) + avulsos feitos + produtos")}
        ${row("Previsto até o dia 7", m(r.previsto), "se todos os planos pagarem e os horários marcados acontecerem")}</div>
      <div class="card" style="margin-top:12px"><div class="label">Clientes de plano</div>
        ${row(`Previsto (${p.subs} assinantes)`, m(p.previsto), `${p.pix} no Pix · ${p.cartao} no cartão`)}
        ${row(`✅ Pagaram (${p.pagos})`, m(p.pagosV))}
        ${row(`⏳ Faltam pagar (${p.faltam})`, m(p.faltamV))}
        ${p.fora ? row(`Pagam fora do app este mês (${p.fora})`, m(p.foraV), `começam a pagar pelo app em ${cyc(p.foraDesde)} (vence 08). Contam como pagos neste mês.`) : ""}
        ${row("Cortes do plano feitos", `${a.planoN}`)}
        ${a.extrasV ? row("Extras pagos à parte por assinantes", m(a.extrasV)) : ""}
</div>
      <div class="card" style="margin-top:12px"><div class="label">Clientes avulsos (fora do plano)</div>
        ${row(`Atendidos (${a.feitosN})`, m(a.feitosV))}
        ${row(`Marcados até o dia 7 (${a.marcadosN})`, m(a.marcadosV))}
        ${row("Previsto avulso", m(a.feitosV + a.marcadosV))}</div>
      <div class="card" style="margin-top:12px"><div class="label">Produtos e bebidas</div>
        ${row(`Vendas (${pr.n})`, m(pr.v))}</div>
      <p class="note">Valores brutos, antes da comissão e do material. Margem e lucro em Custos de material e margem.</p>`;
    el.querySelector("#eye").onclick = () => { hide = !hide; localStorage.setItem(HIDE_KEY, hide ? "1" : "0"); draw(); };
  };
  draw();
}

// ---------- Início do dono: resumo grande do período (padrão: hoje) ----------
async function ownerDash(box) {
  const t = todayISO();
  const st = box.__st || (box.__st = { from: t, to: t });
  let hide = localStorage.getItem(HIDE_KEY) === "1";
  box.innerHTML = `<div class="card"><div class="loading">Carregando o resumo…</div></div>`;
  let r; try { r = await U.api("GET", `/admin/resumo?from=${st.from}&to=${st.to}`); } catch (e) { box.innerHTML = `<div class="alert red">${U.esc(e.message)}</div>`; return; }
  const draw = () => {
    const m = (v) => (v === undefined ? "" : hide ? "R$ •••" : U.brl(v));
    const label = st.from === st.to ? (st.from === t ? "Hoje" : d2(st.from)) : `${d2(st.from).slice(0, 5)} a ${d2(st.to).slice(0, 5)}`;
    const tile = (n, l, v, go) => `<a class="tile" href="${go}" data-go style="text-decoration:none;color:inherit"><b>${n}</b><span>${l}</span>${r.money && v !== undefined ? `<small class="note" style="margin:2px 0 0;display:block">${m(v)}</small>` : ""}</a>`;
    const pl = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const sq = (big, l, go, dark = false) => `<a class="tile${dark ? " tile-dark" : ""}" ${go ? `href="${go}" data-go` : ""} style="text-decoration:none;color:inherit;cursor:${go ? "pointer" : "default"}"><b style="font-size:22px">${big}</b><span>${l}</span></a>`;
    const tiles = r.money ? [
      sq(m(r.total), "Faturamento total", "", true),
      sq(m(r.mensalidades.v), `Plano · ${pl(r.mensalidades.n, "mensalidade")} · ${pl(r.plano.n, "corte")} feito${r.plano.n === 1 ? "" : "s"}`, "/painel/clientes"),
      sq(m(r.avulso.v), `Avulso · ${pl(r.avulso.n, "atendimento")}`, "/painel/atendimentos"),
      sq(m(r.extras.v), `Extras · ${pl(r.extras.n, "serviço")}`, "/painel/atendimentos"),
      sq(m(r.produtos.v), `Produtos · ${r.produtos.n} vendido${r.produtos.n === 1 ? "" : "s"}`, "/painel/vendas"),
      sq(m(r.geladeira.v), `Geladeira · ${r.geladeira.n} vendida${r.geladeira.n === 1 ? "" : "s"}`, "/painel/vendas"),
      sq(r.sobra !== undefined ? (r.cortesia.v ? `− ${m(r.cortesia.v)}` : m(0)) : r.cortesia.n, r.sobra !== undefined ? `Cortesia da casa · ${pl(r.cortesia.n, "corte")} (comissão paga pela casa)` : "cortes de cortesia da casa", "/painel/clientes?f=cortesia"),
      ...(r.sobra !== undefined ? [sq(r.comissoes ? `− ${m(r.comissoes)}` : m(0), "Comissões da equipe", "/painel/pagar"), sq(m(r.sobra), "Sobra depois das comissões", "", true)] : [sq(r.marcados, "ainda marcados", "#agenda")]),
    ] : [
      sq(r.plano.n, "cortes do plano feitos", "/painel/atendimentos"), sq(r.avulso.n, "avulsos feitos", "/painel/atendimentos"),
      sq(r.extras.n, "serviços extras", "/painel/atendimentos"), sq(r.produtos.n, "produtos vendidos", "/painel/vendas"),
      sq(r.geladeira.n, "bebidas da geladeira", "/painel/vendas"), sq(r.mensalidades.n, "mensalidades pagas", "/painel/clientes"),
      sq(r.cortesia.n, "cortes de cortesia da casa", "/painel/clientes?f=cortesia"),
      sq(r.marcados, "ainda marcados", "#agenda"),
    ];
    box.innerHTML = `<div class="card" style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div class="label">Resumo · ${U.esc(label)}</div>
        ${r.money ? `<button class="btn small ghost" id="dEye">${hide ? "👁 Mostrar" : "🙈 Esconder"}</button>` : ""}</div>
      <div class="toolbar" style="margin:10px 0">${[["Hoje", t, t], ...shortcuts(t).slice(0, 3)].map(([l, f, tt]) => `<button class="chip ${st.from === f && st.to === tt ? "" : "off"}" data-pf="${f}" data-pt="${tt}">${l}</button>`).join("")}</div>
      ${periodButton(st.from, st.to, "dPer")}
      <div class="tiles dash-tiles" style="margin:12px 0 0">${tiles.join("")}</div>
      ${r.faltas ? `<p class="note" style="margin:8px 0 0">${pl(r.faltas, "falta")} no período.</p>` : ""}
    </div>`;
    box.querySelectorAll("[data-pf]").forEach((b) => (b.onclick = () => { st.from = b.dataset.pf; st.to = b.dataset.pt; ownerDash(box); }));
    bindPeriod(box, "dPer", () => st, (f, tt) => { st.from = f; st.to = tt; ownerDash(box); });
    const eye = box.querySelector("#dEye"); if (eye) eye.onclick = () => { hide = !hide; localStorage.setItem(HIDE_KEY, hide ? "1" : "0"); draw(); };
    const ag = box.querySelector('[href="#agenda"]'); if (ag) ag.onclick = (e) => { e.preventDefault(); box.nextElementSibling?.scrollIntoView({ behavior: "smooth" }); };
  };
  draw();
}
