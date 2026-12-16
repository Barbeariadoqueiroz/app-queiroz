import { pushCard, pushPrompt } from "/avisos.js?v=3";
import { thumb, sortProducts, sortBar, bindSortBar, catBar, byCat, bindCatBar } from "/fotos.js?v=3";
// App do cliente: início, agendar, meus horários (cancelar / remarcar).
let U;
export function initCliente(ui) { U = ui; return { renderClientApp, termsGate, showTermsSheet }; }

const WD3 = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const wd = (date) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const dLabel = (date) => { const [, m, d] = date.split("-").map(Number); return `${WD3[wd(date)]}, ${d} ${MES[m - 1]}`; };
const PAYL = { plano: "Pelo plano", pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro na barbearia", credito: "Crédito do app" };

let BOOK = null; // estado do agendamento em andamento

async function renderClientApp(me, tab, drawHome) {
  const shell = (inner) => `${U.topBar(me.user.name)}<div class="wrap with-tabs">${inner}</div>
    <nav class="tabs" aria-label="Menu">
      <a href="/app" data-go class="${tab === "" ? "on" : ""}"><span>🏠</span>Início</a>
      <a href="/app/agendar" data-go class="${tab === "agendar" ? "on" : ""}"><span>✂️</span>Agendar</a>
      <a href="/app/horarios" data-go class="${tab === "horarios" ? "on" : ""}"><span>📅</span>Horários</a>
      <a href="/app/loja" data-go class="${tab === "loja" ? "on" : ""}"><span>🛍️</span>Loja</a>
      <a href="/app/indique" data-go class="${tab === "indique" ? "on" : ""}"><span>🎁</span>Indique</a>
      <a href="/app/mais" data-go class="${tab === "mais" ? "on" : ""}"><span>⭐</span>Pontos</a>
    </nav>`;
  if (tab === "indique") return renderIndique(me, shell);
  if (tab === "duvidas") return U.faqPage(shell);
  if (tab === "agendar") return renderBook(me, shell);
  if (tab === "horarios") return renderMine(me, shell);
  if (tab === "mais") return renderMore(me, shell);
  if (tab === "loja") return renderShop(me, shell);
  if (tab === "aviso") return renderCampaign(me, shell, location.pathname.split("/")[3] || "");
  if (tab === "bebida") { const p = location.pathname.split("/"); return renderDrink(me, shell, p[3] || "", p[4] || ""); }
  // Início: o cartão do plano (já existente) + próximo horário
  let mine = null, ex = null;
  [mine, ex] = await Promise.all([U.api("GET", "/agenda/my").catch(() => null), U.api("GET", "/extras/home").catch(() => null)]);
  const next = mine?.upcoming?.[0];
  const nextHtml = next ? `<div class="card next-appt"><div class="label">Seu próximo horário</div>
      <h2 style="margin:4px 0 2px">${dLabel(next.date)} · ${next.start}</h2>
      <p style="margin:0;color:var(--muted)">${U.esc(next.serviceNames)} com ${U.esc(next.barberName)}${next.dependentId ? ` · para ${U.esc(next.clientName)}` : ""}</p>
      ${next.status === "aguardando_pagamento" ? `<div class="alert red" style="margin:10px 0 0">Falta pagar para garantir o horário.</div>` : ""}
      <a class="btn ghost small" href="/app/horarios" data-go style="margin-top:10px">Ver ou mudar</a></div>`
    : `${mine?.openFrom ? `<div class="alert">A agenda pelo app abre no dia <b>${mine.openFrom.split("-").reverse().join("/")}</b>. Você já pode marcar a partir dessa data.</div>` : ""}<a class="btn block" href="/app/agendar" data-go style="margin-bottom:14px">Agendar horário</a>`;
  U.$app.innerHTML = shell(`<div id="ratehere"></div>${drawHome()}${ex?.points ? `<a class="pts-chip" href="/app/mais" data-go>⭐ ${ex.points.total.toLocaleString("pt-BR")} pontos${ex.points.soon ? ` · ${ex.points.soon} vencem em breve` : ""}</a>` : ""}${mine?.credit ? `<div class="alert green">Você tem ${U.brl(mine.credit)} de crédito para usar no próximo agendamento.</div>` : ""}<div id="nextslot">${nextHtml}</div><div id="pushhere"></div>`);
  pushCard(document.getElementById("pushhere"), U, { compact: true });
  setTimeout(() => pushPrompt(U, me.askPushDays ?? 1, me.askPushText, me.pushBonus || 0), 800);
  // o cartão do plano fica acima; o botão de agendar antigo (WhatsApp) não é mais necessário
  U.$app.querySelectorAll("[data-old-agenda]").forEach((e) => e.remove());
  if (ex?.pendingRating) document.getElementById("ratehere").appendChild(ratingCard(ex.pendingRating, ex.rateTags));
  if (ex?.challenge) U.$app.querySelector(".wrap").insertAdjacentHTML("beforeend", `<a class="card ch-mini" href="/app/indique" data-go><div class="label">${U.esc(ex.challenge.title)}</div>
    <div style="margin-top:6px">${ex.challenge.top.length ? ex.challenge.top.map((r, i) => `${i + 1}º ${U.esc(r.name)} (${r.n})`).join(" · ") : "Ninguém indicou ainda este mês."}</div>
    <small>${ex.challenge.myPos ? `Você está em ${ex.challenge.myPos}º.` : "Indique um amigo e concorra."} Toque para ver.</small></a>`);
  U.bindHome?.();
}

// ---------- agendar ----------
async function renderBook(me, shell) {
  const info = await U.api("GET", "/agenda/info");
  const mine = await U.api("GET", "/agenda/my");
  const shop = await U.api("GET", "/shop").catch(() => null);
  const offerCats = new Set((shop?.categories || []).filter((c) => !c.drink && c.offer !== false).map((c) => c.id));
  const offerProds = (shop?.products || []).filter((p) => offerCats.has(p.cat) && (p.stock === null || p.stock === undefined || p.stock > 0));
  const q = new URLSearchParams(location.search);
  const replaces = q.get("remarcar");
  const old = replaces ? [...mine.upcoming].find((a) => `${a.date}/${a.id}` === replaces) : null;
  if (!BOOK || BOOK.replaces !== replaces) {
    BOOK = { replaces, dependentId: old?.dependentId || "", services: old ? [...old.services] : [], barberId: old?.barberId || "any", date: old && old.date >= info.today ? old.date : null, start: null, slots: null, quote: null, useCredit: true, payment: null, troco: "", prods: {}, prodPlan: false };
  }
  const days = [];
  const day0 = info.openFrom || info.today;
  for (let i = 0; i <= Math.min(info.bookAheadDays, 21); i++) days.push(addDays(day0, i));
  // 1º corte de cliente novo: aparece primeiro, em destaque
  const fcut = mine.firstCut;
  const main = info.services.filter((s) => !s.extra).sort((a, b) => (fcut && b.id === fcut.svc ? 1 : 0) - (fcut && a.id === fcut.svc ? 1 : 0)), extras = info.services.filter((s) => s.extra);

  const draw = () => {
    const B = BOOK;
    const svcCard = (s) => `<button type="button" class="svc-pick ${B.services.includes(s.id) ? "on" : ""}" data-s="${s.id}">
      ${thumb("svc", s)}<span><b>${U.esc(s.name)}</b><small>${fcut && s.id === fcut.svc && !B.dependentId ? "⭐ Seu 1º corte · " : ""}${s.dur} min</small></span><span class="pr">${fcut && s.id === fcut.svc && !B.dependentId && fcut.price < s.price ? `${U.brl(fcut.price)}<small><s>${U.brl(s.price)}</s></small>` : `${U.brl(s.price)}${Number.isInteger(s.priceSub) ? `<small>assinante ${U.brl(s.priceSub)}</small>` : ""}`}</span></button>`;
    U.$app.innerHTML = shell(`<h2 style="margin:4px 0 12px">${old ? "Remarcar horário" : "Agendar horário"}</h2>
      ${old ? `<div class="alert">Você está mudando o horário de <b>${dLabel(old.date)} às ${old.start}</b>. O antigo é liberado quando você confirmar o novo. Para trocar só o barbeiro, toque em outro barbeiro abaixo e escolha o horário.</div>` : ""}
      ${mine.dependents.length ? `<div class="step"><div class="step-h">Para quem?</div><div class="chips-pick">
        <button type="button" class="chip ${B.dependentId ? "off" : ""}" data-dep="">Para mim</button>
        ${mine.dependents.map((d) => `<button type="button" class="chip ${B.dependentId === d.id ? "" : "off"}" data-dep="${d.id}">${U.esc(d.name.split(" ")[0])}</button>`).join("")}</div></div>` : ""}
      <div class="step"><div class="step-h">1. Serviço</div><div class="svc-grid">${main.map(svcCard).join("")}</div>
        ${extras.length ? `<div class="step-sub">Quer aproveitar? Extras para fazer junto</div><div class="svc-grid">${extras.map(svcCard).join("")}</div>` : ""}
        ${offerProds.length && !old ? `<div class="step-sub">Quer levar algum produto? Você pega no dia do corte</div><div class="svc-grid">${offerProds.map((p) => { const n = B.prods[p.id] || 0;
          return `<div class="prod-row ${n ? "on" : ""}">${thumb("prod", p)}<span><b>${U.esc(p.name)}</b><small>${U.brl(p.price)}</small></span>
          <span class="qty"><button type="button" data-pd="${p.id}" ${n ? "" : "disabled"}>−</button><b>${n}</b><button type="button" data-pi="${p.id}" ${p.stock != null && n >= p.stock ? "disabled" : ""}>+</button></span></div>`; }).join("")}</div>` : ""}</div>
      <div class="step"><div class="step-h">2. Barbeiro</div><div class="chips-pick">
        <button type="button" class="chip ${B.barberId === "any" ? "" : "off"}" data-b="any">Qualquer um</button>
        ${info.barbers.map((b) => `<button type="button" class="chip ${B.barberId === b.id ? "" : "off"}" data-b="${b.id}">${U.esc(b.short)}</button>`).join("")}</div></div>
      <div class="step"><div class="step-h">3. Dia</div><div class="days">${days.map((d) => {
        const closed = !info.shop[wd(d)] || (info.closedDays || {})[d] !== undefined;
        return `<button type="button" class="day ${B.date === d ? "on" : ""}" data-d="${d}" ${closed ? "disabled" : ""}><small>${d === info.today ? "Hoje" : WD3[wd(d)]}</small><b>${+d.slice(8)}</b><small>${closed ? "fechado" : MES[+d.slice(5, 7) - 1]}</small></button>`;
      }).join("")}</div></div>
      <div class="step"><div class="step-h">4. Horário</div><div id="slots" class="slots">${!B.services.length ? `<span class="note">Escolha o serviço.</span>` : !B.date ? `<span class="note">Escolha o dia.</span>` : `<span class="note">Carregando…</span>`}</div></div>
      <div id="resumo"></div>`);
    U.$app.querySelectorAll("[data-dep]").forEach((b) => (b.onclick = () => { B.dependentId = b.dataset.dep; B.quote = null; draw(); }));
    U.$app.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.s; const s = info.services.find((x) => x.id === id);
      if (B.services.includes(id)) B.services = B.services.filter((x) => x !== id);
      else if (s.extra) B.services.push(id);
      else B.services = [...B.services.filter((x) => info.services.find((y) => y.id === x)?.extra), id].sort((a) => (info.services.find((y) => y.id === a)?.extra ? 1 : -1));
      B.start = null; draw();
    }));
    U.$app.querySelectorAll("[data-pi]").forEach((b) => (b.onclick = () => { B.prods[b.dataset.pi] = (B.prods[b.dataset.pi] || 0) + 1; draw(); }));
    U.$app.querySelectorAll("[data-pd]").forEach((b) => (b.onclick = () => { B.prods[b.dataset.pd] = Math.max(0, (B.prods[b.dataset.pd] || 0) - 1); draw(); }));
    U.$app.querySelectorAll("[data-b]").forEach((b) => (b.onclick = () => { B.barberId = b.dataset.b; B.start = null; draw(); }));
    U.$app.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { B.date = b.dataset.d; B.start = null; draw(); }));
    if (B.services.length && B.date) loadSlots();
  };

  const loadSlots = async () => {
    const B = BOOK; const box = document.getElementById("slots");
    try {
      const r = await U.api("GET", `/agenda/slots?date=${B.date}&services=${B.services.join(",")}${B.barberId !== "any" ? `&barber=${B.barberId}` : ""}`);
      const set = new Set(); r.barbers.forEach((b) => b.slots.forEach((t) => set.add(t)));
      const slots = [...set].sort();
      if (B.start && !slots.includes(B.start)) B.start = null;
      box.innerHTML = slots.length ? slots.map((t) => `<button type="button" class="slot ${t === B.start ? "on" : ""}" data-t="${t}">${t}</button>`).join("")
        : `<span class="note">${r.barbers.every((b) => !b.works) ? "Ninguém atende neste dia." : "Sem horário livre neste dia. Tente outro dia ou outro barbeiro."}</span>`;
      box.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { B.start = b.dataset.t; box.querySelectorAll(".slot").forEach((x) => x.classList.toggle("on", x === b)); loadQuote(); }));
      if (B.start) loadQuote(true);
    } catch (e) { box.innerHTML = `<span class="note">${U.esc(e.message)}</span>`; }
  };

  const loadQuote = async (noScroll) => {
    const B = BOOK; const box = document.getElementById("resumo");
    try {
      B.quote = await U.api("GET", `/agenda/my/quote?date=${B.date}&services=${B.services.join(",")}${B.dependentId ? `&dependent=${B.dependentId}` : ""}${old ? `&replaces=${old.id}` : ""}`);
    } catch (e) { box.innerHTML = `<div class="alert red">${U.esc(e.message)}</div>`; return; }
    drawSummary();
    if (!noScroll) box.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const drawSummary = () => {
    const B = BOOK, qt = B.quote, box = document.getElementById("resumo");
    const carried = old?.paid ? old.paidAmount || 0 : 0;
    const cps = qt.coupons || [];
    if (B.couponId === undefined) B.couponId = cps[0]?.id || null; // já vem marcado o melhor cupom
    const cpn = cps.find((c) => c.id === B.couponId) || null;
    const cpOff = cpn ? cpn.off : 0;
    let toPay = Math.max(0, qt.total - cpOff - carried);
    const credit = (qt.credit || 0) + (old?.creditUsed || 0);
    const creditUse = B.useCredit && toPay > 0 ? Math.min(credit, toPay) : 0;
    toPay -= creditUse;
    const opts = Object.entries(qt.payOptions).filter(([, on]) => on).map(([k]) => k);
    if (toPay > 0 && !opts.includes(B.payment)) B.payment = opts.includes("pix") ? "pix" : opts[0];
    const prodLines = offerProds.filter((p) => B.prods[p.id] > 0).map((p) => ({ id: p.id, name: p.name, price: p.price, qty: B.prods[p.id] }));
    const prodTot = prodLines.reduce((s, i) => s + i.price * i.qty, 0);
    const barberName = B.barberId === "any" ? "Qualquer barbeiro livre" : info.barbers.find((b) => b.id === B.barberId)?.name;
    box.innerHTML = `<div class="card resumo"><div class="label">Resumo</div>
      <h3 style="margin:4px 0 8px">${dLabel(B.date)} às ${B.start}</h3>
      <div class="row"><span>Com</span><span>${U.esc(barberName)}</span></div>
      ${B.dependentId ? `<div class="row"><span>Para</span><span>${U.esc(qt.who)}</span></div>` : ""}
      ${qt.items.map((i) => `<div class="row"><span>${U.esc(i.name)}</span><span>${i.covered ? `<b class="ok-t">Pelo plano</b>` : U.brl(i.price)}${i.subPrice ? ` <small>(assinante)</small>` : ""}</span></div>`).join("")}
      ${cps.map((c) => `<label class="row check" style="justify-content:space-between"><span><input type="radio" name="cupom" value="${c.id}" ${B.couponId === c.id ? "checked" : ""}> 🎟️ ${U.esc(c.label)}</span><span>${B.couponId === c.id ? `− ${U.brl(c.off)}` : ""}</span></label>`).join("")}
      ${cps.length ? `<label class="row check"><span><input type="radio" name="cupom" value="" ${B.couponId ? "" : "checked"}> Não usar cupom agora</span></label>` : ""}
      ${carried ? `<div class="row"><span>Já pago no horário antigo</span><span>− ${U.brl(Math.min(carried, qt.total))}</span></div>` : ""}
      ${credit && qt.total - carried > 0 ? `<label class="row check" style="justify-content:space-between"><span><input type="checkbox" id="uc" ${B.useCredit ? "checked" : ""}> Usar meu crédito (${U.brl(credit)})</span><span>${creditUse ? `− ${U.brl(creditUse)}` : ""}</span></label>` : ""}
      <div class="row total"><span>${toPay > 0 ? "A pagar" : "Total"}</span><span>${U.brl(toPay)}</span></div>
      ${prodLines.length ? `${prodLines.map((i) => `<div class="row"><span>🛍️ ${i.qty}× ${U.esc(i.name)}</span><span>${U.brl(i.price * i.qty)}</span></div>`).join("")}
        ${shop.planBill ? (() => { const ok = shop.planBill.ok && prodTot <= shop.planBill.room; if (!ok) B.prodPlan = false; return `<div class="pay-opts" style="margin-top:8px">
          <label class="pay-opt ${B.prodPlan ? "" : "on"}"><input type="radio" name="ppl" value="" ${B.prodPlan ? "" : "checked"}><span><b>Produto: pago na barbearia</b><small>no dia, quando pegar</small></span></label>
          <label class="pay-opt ${B.prodPlan ? "on" : ""}" style="${ok ? "" : "opacity:.45"}"><input type="radio" name="ppl" value="1" ${B.prodPlan ? "checked" : ""} ${ok ? "" : "disabled"}><span><b>Produto: junto com o plano</b><small>${!shop.planBill.ok ? U.esc(shop.planBill.reason) : prodTot > shop.planBill.room ? `Passa do seu limite (sobra ${U.brl(shop.planBill.room)}).` : shop.planBill.card ? "Seu plano é no cartão: esse valor você paga à parte." : "Vai junto no Pix do plano do dia 8."}</small></span></label></div>`; })()
        : `<p class="note" style="margin:6px 0 0">O produto você paga na barbearia, quando pegar.</p>`}` : ""}
      ${qt.note ? `<div class="alert" style="margin:10px 0 0">${U.esc(qt.note)}</div>` : ""}
      ${qt.planState === "atrasado" ? `<div class="alert red" style="margin:10px 0 0">Sua mensalidade está atrasada. Pague até o dia 11 para o plano não ser pausado.</div>` : ""}
      </div>
      ${toPay > 0 ? `<div class="step"><div class="step-h">Como você quer pagar?</div><div class="pay-opts">
        ${opts.map((k) => `<label class="pay-opt ${B.payment === k ? "on" : ""}"><input type="radio" name="pay" value="${k}" ${B.payment === k ? "checked" : ""}>
          <span><b>${{ pix: "Pix agora", cartao: "Cartão agora", dinheiro: "Dinheiro na barbearia" }[k]}</b><small>${{ pix: "Garante o horário. Você tem 15 minutos para pagar.", cartao: "Garante o horário. O cartão não fica salvo.", dinheiro: "Paga no dia, na barbearia." }[k]}</small></span></label>`).join("")}
        </div>${B.payment === "dinheiro" ? `<label class="form" style="margin-top:10px">Precisa de troco? Para quanto?<input id="troco" inputmode="decimal" placeholder="ex.: 50,00 (deixe vazio se não precisar)" value="${U.esc(B.troco)}"></label>` : ""}</div>` : ""}
      <button class="btn block" id="confirm">${old ? "Confirmar novo horário" : toPay > 0 && ["pix", "cartao"].includes(B.payment) ? "Confirmar e pagar" : "Confirmar horário"}</button>
      <p class="note" style="text-align:center">${U.esc(mine.cancelText)}</p>`;
    const uc = box.querySelector("#uc"); if (uc) uc.onchange = () => { B.useCredit = uc.checked; drawSummary(); };
    box.querySelectorAll("[name=cupom]").forEach((r) => (r.onchange = () => { B.couponId = r.value || null; drawSummary(); }));
    box.querySelectorAll("[name=pay]").forEach((r) => (r.onchange = () => { B.payment = r.value; drawSummary(); }));
    box.querySelectorAll("[name=ppl]").forEach((r) => (r.onchange = () => { B.prodPlan = !!r.value; drawSummary(); }));
    const tr = box.querySelector("#troco"); if (tr) tr.oninput = () => (B.troco = tr.value);
    box.querySelector("#confirm").onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = "Confirmando…";
      try {
        const r = await U.api("POST", "/agenda/my/book", { date: B.date, start: B.start, services: B.services, barberId: B.barberId, dependentId: B.dependentId || null, payment: B.payment, troco: B.troco, useCredit: B.useCredit, couponId: B.couponId || null, replaces: old ? `${old.date}/${old.id}` : null });
        if (prodLines.length && r.appt?.id) {
          try { await U.api("POST", `/drink/${r.appt.date}/${r.appt.id}/levar`, { items: prodLines.map((i) => ({ id: i.id, qty: i.qty })), payPlan: !!B.prodPlan }); }
          catch (e2) { U.toast(`Horário marcado, mas o produto não entrou: ${e2.message}`); }
        }
        BOOK = null;
        if (r.payUrl) { btn.textContent = "Abrindo pagamento…"; location.href = r.payUrl; return; }
        doneScreen(r.appt, shell);
      } catch (err) {
        U.toast(err.message); btn.disabled = false; btn.textContent = "Confirmar horário";
        if (err.status === 409) { B.start = null; loadSlots(); document.getElementById("resumo").innerHTML = ""; }
      }
    };
  };
  draw();
}

function doneScreen(a, shell) {
  U.$app.innerHTML = shell(`<div class="done-box"><div class="big-ok">✓</div><h2>Horário marcado!</h2>
    <p><b>${dLabel(a.date)} às ${a.start}</b><br>${U.esc(a.serviceNames)} com ${U.esc(a.barberName)}</p>
    ${a.payment === "dinheiro" ? `<p class="note">Pagamento na barbearia${a.troco ? `, troco para R$ ${U.esc(a.troco)}` : ""}.</p>` : ""}
    <a class="btn block" href="/app/horarios" data-go>Ver meus horários</a>
    <a class="btn ghost block" href="/app" data-go style="margin-top:8px">Voltar ao início</a></div>`);
}

// ---------- meus horários ----------
async function renderMine(me, shell) {
  const r = await U.api("GET", "/agenda/my");
  const row = (a, up) => `<div class="card appt-card ${a.status}">
    <div class="plan-head"><div><div class="label">${dLabel(a.date)} · ${a.start}</div><h3 style="margin-top:4px">${U.esc(a.serviceNames)}</h3>
      <small style="color:var(--muted)">com ${U.esc(a.barberName)}${a.dependentId ? ` · para ${U.esc(a.clientName)}` : ""} · ${PAYL[a.payment] || a.payment}${a.toPay ? ` ${U.brl(a.toPay)}` : ""}${a.paid ? " (pago)" : ""}</small></div>
      <span class="chip ${{ marcado: "neutral", aguardando_pagamento: "warn", atendido: "ok", em_atendimento: "ok", falta: "warn", cancelado: "off" }[a.status]}">${{ marcado: "Marcado", aguardando_pagamento: "Falta pagar", atendido: "Atendido", em_atendimento: "Na cadeira", falta: "Faltou", cancelado: "Cancelado" }[a.status]}</span></div>
    ${up && a.canChange ? `<div class="toolbar" style="margin:12px 0 0">
      ${a.status === "aguardando_pagamento" ? `<button class="btn small" data-pay="${a.date}/${a.id}">Pagar agora</button>` : ""}
      ${a.inTime ? `<a class="btn small ghost" href="/app/agendar?remarcar=${a.date}/${a.id}" data-go>Remarcar ou trocar barbeiro</a>` : ""}
      <button class="btn small danger" data-cancel="${a.date}/${a.id}">Cancelar</button></div>` : ""}
  </div>`;
  U.$app.innerHTML = shell(`<h2 style="margin:4px 0 12px">Meus horários</h2>
    ${r.credit ? `<div class="alert green">Crédito no app: <b>${U.brl(r.credit)}</b>. Ele aparece para usar no próximo agendamento.</div>` : ""}
    ${r.upcoming.length ? r.upcoming.map((a) => row(a, true)).join("") : `<div class="card"><p style="margin:0 0 12px">Nenhum horário marcado.</p><a class="btn block" href="/app/agendar" data-go>Agendar horário</a></div>`}
    ${r.past.length ? `<div class="section-title"><h3>Anteriores</h3></div>${r.past.map((a) => row(a, false)).join("")}` : ""}`);
  U.$app.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = async () => {
    const [d, id] = b.dataset.pay.split("/");
    try { const x = await U.api("POST", `/agenda/my/pay/${d}/${id}`); location.href = x.payUrl; } catch (e) { U.toast(e.message); renderMine(me, shell); }
  }));
  U.$app.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = () => cancelSheet(r.upcoming.find((a) => `${a.date}/${a.id}` === b.dataset.cancel), r, () => renderMine(me, shell))));
}

function cancelSheet(a, r, after) {
  const paidAdv = a.paid && a.paidAmount;
  const sh = U.openSheet("Tem certeza?", `<div class="alert ${a.inTime ? "" : "red"}" style="font-size:16px">
      ${a.inTime ? `Você vai cancelar <b>${dLabel(a.date)} às ${a.start}</b>. Ainda está dentro do prazo, então você não perde nada.` : `<b>Atenção: faltam menos de ${r.cancelHours}h.</b> ${a.usesPlan ? "Cancelando agora, você perde o corte do plano desta semana." : ""} ${paidAdv ? "O valor pago não volta." : ""}`}</div>
    <p class="note" style="margin-top:0">${U.esc(r.cancelText)}</p>
    ${a.inTime && paidAdv ? `<div class="step-h">Você pagou ${U.brl(a.paidAmount)}. O que prefere?</div><div class="pay-opts">
      <label class="pay-opt on"><input type="radio" name="rf" value="credito" checked><span><b>Crédito no app</b><small>Fica guardado e é usado no próximo agendamento.</small></span></label>
      ${r.allowRefund ? `<label class="pay-opt"><input type="radio" name="rf" value="devolucao"><span><b>Dinheiro de volta</b><small>A barbearia devolve pela InfinitePay e avisa você.</small></span></label>` : ""}</div>` : ""}
    <div class="stack" style="margin-top:14px"><button class="btn danger block" id="yes">Sim, cancelar</button><button class="btn ghost block" data-close2>Não, manter o horário</button></div>`);
  sh.querySelectorAll("[name=rf]").forEach((x) => (x.onchange = () => sh.querySelectorAll(".pay-opt").forEach((l) => l.classList.toggle("on", l.contains(sh.querySelector("[name=rf]:checked"))))));
  sh.querySelector("[data-close2]").onclick = U.closeSheet;
  sh.querySelector("#yes").onclick = async () => {
    try {
      const x = await U.api("POST", `/agenda/my/cancel/${a.date}/${a.id}`, { refund: sh.querySelector("[name=rf]:checked")?.value });
      U.closeSheet();
      U.toast(x.refund ? "Cancelado. A barbearia vai devolver o valor." : x.creditBack ? `Cancelado. ${U.brl(x.creditBack)} virou crédito.` : "Horário cancelado.");
      after();
    } catch (e) { U.toast(e.message); }
  };
}

// ---------- 2b: termos, avaliação, pontos, desafio, família ----------
export async function termsGate(me, done) {
  const t = await U.api("GET", "/terms");
  U.$app.innerHTML = `${U.topBar(me.user.name)}<div class="wrap">
    <h2 style="margin:6px 0 8px">${me.termsUpdate ? "Atualizamos as regras" : "Falta só um passo"}</h2>
    <p class="note" style="margin-top:0">${me.termsUpdate ? "Leia o que mudou e aceite para continuar usando o app." : "Leia e aceite para usar o app."}</p>
    <details class="card"><summary style="cursor:pointer;font-weight:600">Termos de Uso e regras do clube</summary><div class="legal">${U.esc(t.terms)}</div></details>
    <details class="card"><summary style="cursor:pointer;font-weight:600">Política de Privacidade</summary><div class="legal">${U.esc(t.privacy)}</div></details>
    <label class="check card"><input type="checkbox" id="ok"> Li e aceito os Termos de Uso e a Política de Privacidade.</label>
    <button class="btn block" id="go" disabled>Continuar</button></div>`;
  const ok = document.getElementById("ok"), go = document.getElementById("go");
  ok.onchange = () => (go.disabled = !ok.checked);
  go.onclick = async () => { try { await U.api("POST", "/me/terms", { version: t.version }); done(); } catch (e) { U.toast(e.message); termsGate(me, done); } };
}

export async function showTermsSheet() {
  const t = await U.api("GET", "/terms");
  U.openSheet("Termos e privacidade", `<h3>Termos de Uso</h3><div class="legal">${U.esc(t.terms)}</div><h3 style="margin-top:18px">Política de Privacidade</h3><div class="legal">${U.esc(t.privacy)}</div>`);
}

/** Reduz a foto no celular antes de enviar (~800px, JPEG leve). */
function shrinkPhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => rej(new Error("Não deu para abrir a foto."));
    img.src = url;
  });
}

export function ratingCard(p, tags, after) {
  const st = { stars: 0, tags: [], photos: [] };
  const box = document.createElement("div");
  box.className = "card rate-card";
  const draw = () => {
    box.innerHTML = `<div class="label">Como foi seu atendimento?</div>
      <p style="margin:4px 0 8px">${U.esc(p.serviceNames)} com ${U.esc(p.barberName)}, ${p.date.slice(8)}/${p.date.slice(5, 7)}. Sua opinião vai só para o dono.</p>
      <div class="stars" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} estrela${n > 1 ? "s" : ""}" class="${n <= st.stars ? "on" : ""}">★</button>`).join("")}</div>
      ${st.stars ? `<div class="chips-pick" style="margin:10px 0">${tags.map((t) => `<button type="button" class="chip ${st.tags.includes(t) ? "" : "off"}" data-tag="${U.esc(t)}">${U.esc(t)}</button>`).join("")}</div>
      <label class="form"><span class="hint">${st.stars <= 3 ? "O que podemos melhorar?" : "Quer deixar um recado? (opcional)"}</span><textarea id="rt" style="min-height:70px" maxlength="500"></textarea></label>
      <div class="photos">${st.photos.map((src, i) => `<span class="ph"><img src="${src}" alt=""><button type="button" data-rm="${i}" aria-label="Tirar foto">×</button></span>`).join("")}
        ${st.photos.length < 3 ? `<label class="ph add ${st.stars <= 3 ? "hl" : ""}">+ Foto<input type="file" accept="image/*" hidden id="pf"></label>` : ""}</div>
      <button class="btn block" id="send" style="margin-top:10px">Enviar avaliação</button>` : ""}
      <button class="link-btn" id="skip">Agora não</button>`;
    const txt = box.querySelector("#rt"); if (txt) txt.value = st.text || ""; if (txt) txt.oninput = () => (st.text = txt.value);
    box.querySelectorAll("[data-star]").forEach((b) => (b.onclick = () => { st.stars = +b.dataset.star; draw(); }));
    box.querySelectorAll("[data-tag]").forEach((b) => (b.onclick = () => { const t = b.dataset.tag; st.tags = st.tags.includes(t) ? st.tags.filter((x) => x !== t) : [...st.tags, t]; draw(); }));
    box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { st.photos.splice(+b.dataset.rm, 1); draw(); }));
    const pf = box.querySelector("#pf"); if (pf) pf.onchange = async () => { try { st.photos.push(await shrinkPhoto(pf.files[0])); draw(); } catch (e) { U.toast(e.message); } };
    const send = box.querySelector("#send");
    if (send) send.onclick = async () => {
      send.disabled = true;
      try { const r = await U.api("POST", "/extras/rate", { date: p.date, id: p.id, stars: st.stars, tags: st.tags, text: st.text, photos: st.photos }); box.innerHTML = `<div class="alert green" style="margin:0">Obrigado pela avaliação!${r.points ? ` Você ganhou ${r.points} pontos.` : ""}</div>`; if (st.stars === 5) googleInvite(box); after?.(); }
      catch (e) { U.toast(e.message); send.disabled = false; }
    };
    box.querySelector("#skip").onclick = async () => { await U.api("POST", "/extras/rate", { date: p.date, id: p.id, skip: true }).catch(() => {}); box.remove(); };
  };
  draw();
  return box;
}

// ---------- Indique e Ganhe (aba própria) ----------
async function renderIndique(me, shell) {
  const [ch, pts] = await Promise.all([U.api("GET", "/extras/challenge").catch(() => null), U.api("GET", "/extras/points").catch(() => null)]);
  if (!ch) { U.$app.innerHTML = shell(`<div class="alert">Não deu para carregar agora. Tente de novo.</div>`); return; }
  const link = `${location.origin}/indicacao/${ch.code}`;
  const fc = ch.firstCut;
  const premio = ch.refDiscount ? (ch.refDiscount.amount ? U.brl(ch.refDiscount.amount) : `${ch.refDiscount.value}%`) : "pontos";
  const fill = (t) => String(t || "").replace(/\{preco\}/g, fc ? U.brl(fc.price) : "preço especial").replace(/\{preco_cheio\}/g, fc ? U.brl(fc.full) : "").replace(/\{desconto\}/g, fc ? `${fc.pct}%` : "desconto")
    .replace(/\{premio\}/g, premio).replace(/\{link\}/g, link).replace(/\{codigo\}/g, ch.code).replace(/\{nome\}/g, (me.user?.name || "").split(" ")[0]);
  const share = fill(ch.shareText || "Venha para o clube da Barbearia do Queiroz! {link} (código {codigo})");
  const ref = pts?.enabled && pts.rules?.referral ? pts.rules.referral : 0;
  U.$app.innerHTML = shell(`<h2 style="margin:4px 0 12px">Indique e ganhe 🎁</h2>
    ${fc && ch.giftText ? `<section class="card"><p style="margin:0;font-size:17px"><b>${U.esc(fill(ch.giftText))}</b></p></section>` : ""}
    <section class="card"><div class="label">Seu código</div>
      <div class="code-box" style="margin-top:8px">Seu código: <b>${U.esc(ch.code)}</b></div>
      <p class="note" style="margin:6px 0 10px">Mande o link pelo WhatsApp: seu amigo pede o plano ou um corte por ele e já fica ligado a você. Ou ele fala o código na barbearia. Vale quando ele pagar o 1º mês.${ref ? ` Você ganha <b>${ref} pontos</b> por amigo que assinar${pts.rules.referralAvulso ? ` e <b>${pts.rules.referralAvulso}</b> se ele só vier cortar` : ""}.` : ""}</p>
      <a class="btn block" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(share)}">${fc ? `🎁 Presentear um amigo` : "Compartilhar no WhatsApp"}</a></section>
    ${ch.refDiscount && ch.isPlan ? `<section class="card"><div class="label">Indicou, fechou, ganhou</div>
      <p style="margin:6px 0">Cada amigo que pagar o 1º mês dá a você <b>${ch.refDiscount.amount ? U.brl(ch.refDiscount.amount) : `${ch.refDiscount.value}%`} de desconto</b> na sua próxima mensalidade. Indicou 3, ganha 3 vezes.</p>
      ${ch.planCredit ? `<div class="alert green" style="margin:8px 0">Você tem <b>${U.brl(ch.planCredit)}</b> de desconto para usar. ${ch.isCard ? "Como seu plano é no cartão, a barbearia dá esse desconto para você." : "Ele sai sozinho no próximo Pix do plano."}</div>` : ""}
      ${ch.creditItems.length ? `<ul class="history">${ch.creditItems.map((x) => `<li><span>${U.esc(x.why)} <small>${U.esc(x.date.slice(8) + "/" + x.date.slice(5, 7))}</small></span><b>${U.brl(x.amount)}</b></li>`).join("")}</ul>` : ""}
    </section>` : ""}
    ${ch.enabled ? `<section class="card ch-card"><div class="label">${U.esc(ch.title)}</div>
      <p style="margin:6px 0">${U.esc(ch.rules)}</p>
      <div class="ch-count">Faltam <b>${ch.daysLeft}</b> dia${ch.daysLeft === 1 ? "" : "s"} · ${ch.myPos ? `você está em <b>${ch.myPos}º</b> com ${ch.myCount} ${ch.myCount === 1 ? "indicação" : "indicações"}` : "você ainda não indicou ninguém este mês"}</div>
      <ol class="rank">${ch.ranking.length ? ch.ranking.map((r) => `<li class="${r.me ? "me" : ""}"><span>${r.pos}º ${U.esc(r.name)}${r.me ? " (você)" : ""}</span><b>${r.n}</b></li>`).join("") : `<li>Ninguém pontuou ainda. Seja o primeiro!</li>`}</ol>
      <div class="legal" style="margin:10px 0">${U.esc(ch.prizes)}</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="anon" ${ch.anon ? "checked" : ""}> Aparecer como "Anônimo" no ranking</label>
      ${ch.myReferrals.length ? `<p class="note">Suas indicações neste mês: ${ch.myReferrals.map((r) => U.esc(r.name)).join(", ")}</p>` : ""}
    </section>` : ""}
`);
  const an = U.$app.querySelector("#anon"); if (an) an.onchange = () => U.api("POST", "/extras/challenge-anon", { anon: an.checked }).then(() => U.toast("Salvo.")).catch((e) => U.toast(e.message));
}

export async function renderMore(me, shell) {
  const [pts, ch] = await Promise.all([U.api("GET", "/extras/points"), U.api("GET", "/extras/challenge").catch(() => null)]);
  const deps = me.dependents || [];
  const share = ch ? `Venha para o clube da Barbearia do Queiroz! Use meu código ${ch.code} quando for assinar.` : "";
  U.$app.innerHTML = shell(`<div id="pushmore"></div>
    ${pts.enabled ? `<section class="card pts-card"><div class="label">Meus Pontos</div>
      <div class="pts-big">${pts.balance.toLocaleString("pt-BR")} <small>pontos</small></div>
      ${pts.soon ? `<div class="alert red" style="margin:8px 0">${pts.soon} pontos vencem nos próximos 30 dias.</div>` : ""}
      ${pts.pending.map((r) => `<div class="alert green" style="margin:8px 0">Resgate pendente: <b>${U.esc(r.reward)}</b>. Mostre o código <b class="code">${U.esc(r.code)}</b> no balcão.</div>`).join("")}
      <div class="step-h" style="margin-top:14px">Trocar por</div>
      <div class="svc-grid">${pts.rewards.map((r) => `<div class="svc-pick" style="cursor:default"><span><b>${U.esc(r.name)}</b><small>${r.pts.toLocaleString("pt-BR")} pontos</small></span>
        <button class="btn small ${pts.balance >= r.pts ? "" : "ghost"}" data-rw="${r.id}" ${pts.balance >= r.pts ? "" : "disabled"}>${pts.balance >= r.pts ? "Resgatar" : `faltam ${(r.pts - pts.balance).toLocaleString("pt-BR")}`}</button></div>`).join("")}</div>
      <details style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">Como ganhar pontos</summary><ul class="history">
        <li><span>Cada R$ 1 em atendimento avulso</span><b>${pts.rules.perReal} pt</b></li>
        <li><span>Mensalidade do plano paga</span><b>${pts.rules.plan.corte} a ${pts.rules.plan.completo} pts</b></li>
        ${pts.rules.pixOnTime ? `<li><span>Pix pago até o dia 8</span><b>+${pts.rules.pixOnTime}</b></li>` : ""}
        ${pts.rules.rate ? `<li><span>Avaliar o atendimento</span><b>+${pts.rules.rate}</b></li>` : ""}
        ${pts.rules.referral ? `<li><span>Amigo indicado que assinar (aba Indique)</span><b>+${pts.rules.referral}</b></li>` : ""}
        ${pts.rules.referralAvulso ? `<li><span>Amigo indicado que veio cortar</span><b>+${pts.rules.referralAvulso}</b></li>` : ""}
        ${pts.rules.birthday ? `<li><span>Aniversário</span><b>+${pts.rules.birthday}</b></li>` : ""}
      </ul><p class="note">Os pontos valem ${pts.validityMonths} meses.</p></details>
      <details style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Extrato</summary><ul class="history">${pts.entries.length ? pts.entries.map((e) => `<li><div>${U.esc(e.what)}<small>${e.date.split("-").reverse().join("/")}</small></div><b class="${e.pts > 0 ? "ok-t" : ""}">${e.pts > 0 ? "+" : ""}${e.pts}</b></li>`).join("") : `<li>Nenhum ponto ainda.</li>`}</ul></details>
    </section>` : ""}
    <section class="card"><div class="label">Minha família</div>
      ${deps.length ? `<ul class="history">${deps.map((d) => `<li><div><b>${U.esc(d.name)}</b><small>${U.esc(d.planName)}${d.plan !== "nenhum" ? ` · ${U.brl(d.price)}/mês` : ""}</small></div><span class="chip ${d.state === "em_dia" ? "ok" : ["atrasado", "pausado"].includes(d.state) ? "bad" : "off"}">${{ em_dia: "Em dia", sem_plano: "Sem plano", a_vencer: "Vence dia 8", vence_hoje: "Vence hoje", atrasado: "Atrasado", pausado: "Pausado" }[d.state] || d.state}</span></li>`).join("")}</ul>`
        : `<p class="note">Filho ou outra pessoa sem celular? Cadastre aqui para marcar horário para ela no seu app.</p>`}
      <details><summary style="cursor:pointer;font-weight:600;margin-top:8px">+ Adicionar pessoa</summary>
        <form class="form" id="depf" style="margin-top:10px"><label>Nome completo<input name="name" required></label>
        <label>Data de nascimento<input name="birth" inputmode="numeric" placeholder="dd/mm/aaaa" maxlength="10" required></label>
        <button class="btn small" type="submit">Adicionar</button><p class="note" style="margin:0">Para colocar no plano, fale com a barbearia.</p></form></details>
    </section>
    <section class="card" id="fotoCard"><div class="label">Foto do seu corte</div>
      <label class="check" style="margin-top:8px"><input type="checkbox" id="fotoOk" disabled> <span>Autorizo a barbearia a tirar foto do meu corte para o meu histórico. Só a equipe vê, para o próximo barbeiro manter o mesmo padrão.</span></label>
      <p class="note" id="fotoNote" style="margin-bottom:0">Você pode mudar quando quiser. Se desmarcar, as fotos guardadas são apagadas.</p></section>
    <section class="card"><div class="label">Seus dados e regras</div>
      <div class="stack" style="margin-top:8px"><button class="btn ghost block" id="terms">Termos de Uso e Privacidade</button>
      <a class="btn ghost block" target="_blank" rel="noopener" href="${U.wa(U.shopWhatsapp(), "Olá! Quero pedir uma cópia ou a exclusão dos meus dados do app.")}">Pedir meus dados ou exclusão</a></div></section>`);
  U.$app.querySelectorAll("[data-rw]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Confirmar?"; return; }
    try { const r = await U.api("POST", "/extras/redeem", { rewardId: b.dataset.rw }); U.toast(`Resgatado! Código ${r.code}`); renderMore(me, shell); } catch (e) { U.toast(e.message); }
  }));
  U.$app.querySelector("#terms").onclick = showTermsSheet;
  const fk = U.$app.querySelector("#fotoOk");
  U.api("GET", "/historico/consentimento").then((r) => { fk.checked = !!r.consent?.yes; fk.disabled = false; }).catch(() => {});
  fk.onchange = async () => {
    fk.disabled = true;
    try {
      const r = await U.api("POST", "/historico/consentimento", { yes: fk.checked });
      U.toast(fk.checked ? "Obrigado! Foto do corte autorizada." : r.removed ? `Pronto. ${r.removed} foto(s) apagada(s).` : "Pronto. A equipe não vai tirar foto.");
    } catch (e) { fk.checked = !fk.checked; U.toast(e.message); }
    fk.disabled = false;
  };
  pushCard(document.getElementById("pushmore"), U);
  const df = U.$app.querySelector("#depf");
  df.birth.oninput = () => { const d = df.birth.value.replace(/\D/g, "").slice(0, 8); df.birth.value = d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
  df.onsubmit = async (e) => { e.preventDefault(); try { await U.api("POST", "/extras/dependents", { name: df.name.value, birthDate: df.birth.value }); U.toast("Adicionado."); location.reload(); } catch (err) { U.toast(err.message); } };
}


// ---------- convite para avaliar no Google (depois de 5 estrelas) ----------
async function googleInvite(box) {
  try {
    const last = Number(localStorage.getItem("google-convite") || 0);
    if (Date.now() - last < 60 * 864e5) return;
    const l = await U.api("GET", "/links");
    if (!l.googleAfter5 || !l.google) return;
    localStorage.setItem("google-convite", String(Date.now()));
    box.insertAdjacentHTML("beforeend", `<div class="card" style="margin-top:10px"><div class="label">Ajuda a gente?</div>
      <p style="margin:6px 0 10px">Que bom que você gostou! Leva 1 minutinho: deixe essas 5 estrelas também no Google. Isso ajuda muito a barbearia.</p>
      <a class="btn block" href="${U.esc(l.google)}" target="_blank" rel="noopener">Avaliar no Google</a></div>`);
  } catch { /* sem convite */ }
}

// ---------- loja: produtos com foto, pedido para pegar na barbearia ----------
let CART = {};
async function renderShop(me, shell) {
  const r = await U.api("GET", "/shop");
  let couponId, cat = "todas", payPlan = false;
  const draw = () => {
    const items = r.products.filter((p) => CART[p.id]).map((p) => ({ id: p.id, price: p.price * CART[p.id], qty: CART[p.id] }));
    const sub = items.reduce((a, i) => a + i.price, 0);
    const offOf = (c) => {
      if (!c) return 0;
      const ok = (id) => c.appliesTo === "tudo" || c.appliesTo === "produtos" || c.appliesTo === `prod:${id}`;
      const base = items.filter((i) => ok(i.id)).reduce((a, i) => a + i.price, 0);
      return base ? (c.kind === "pct" ? Math.min(base, Math.round((base * c.value) / 100)) : Math.min(base, c.value)) : 0;
    };
    const usable = r.coupons.filter((c) => offOf(c) > 0);
    if (couponId === undefined || (couponId && !usable.some((c) => c.id === couponId))) couponId = usable[0]?.id || null;
    const off = offOf(usable.find((c) => c.id === couponId));
    U.$app.innerHTML = shell(`<h2 style="margin:4px 0 4px">Loja da barbearia</h2>
      <p class="note" style="margin-top:0">Escolha, faça o pedido e pegue na barbearia. ${r.planBill ? "Você paga na hora de pegar ou junto com o plano." : "Você paga na hora de pegar."}</p>
      ${r.coupons.length ? `<div class="alert green">🎟️ Você tem ${r.coupons.length === 1 ? "um cupom" : `${r.coupons.length} cupons`}: ${r.coupons.map((c) => `<b>${U.esc(c.label)}</b> (até ${c.expires.split("-").reverse().join("/")})`).join(", ")}</div>` : ""}
      ${catBar(r.categories, r.products, cat)}${r.products.length > 1 ? sortBar() : ""}<div class="svc-grid">${sortProducts(byCat(r.products, cat)).map((p) => { const q = CART[p.id] || 0; const out = p.stock !== null && p.stock <= 0;
        return `<div class="prod-row ${q ? "on" : ""}">${thumb("prod", p)}<span><b>${U.esc(p.name)}</b><small>${U.brl(p.price)}${p.alcohol ? " · +18" : ""}${out ? " · esgotado" : ""}</small></span>
          <span class="qty">${out ? "" : `<button type="button" data-dec="${p.id}" ${q ? "" : "disabled"}>−</button><b>${q}</b><button type="button" data-inc="${p.id}" ${p.stock !== null && q >= p.stock ? "disabled" : ""}>+</button>`}</span></div>`; }).join("") || `<div class="empty">Nenhum produto à venda no momento.</div>`}</div>
      ${sub ? `<div class="card"><div class="row"><span>Produtos</span><span>${U.brl(sub)}</span></div>
        ${usable.map((c) => `<label class="row check" style="justify-content:space-between"><span><input type="radio" name="sc" value="${c.id}" ${couponId === c.id ? "checked" : ""}> 🎟️ ${U.esc(c.label)}</span><span>${couponId === c.id ? `− ${U.brl(off)}` : ""}</span></label>`).join("")}
        ${usable.length ? `<label class="row check"><span><input type="radio" name="sc" value="" ${couponId ? "" : "checked"}> Não usar cupom agora</span></label>` : ""}
        <div class="row total"><span>Total</span><span>${U.brl(sub - off)}</span></div>
        ${r.planBill ? `<div class="pay-opts" style="margin-top:8px">
          <label class="pay-opt ${payPlan ? "" : "on"}"><input type="radio" name="spp" value="" ${payPlan ? "" : "checked"}><span><b>Pago na barbearia</b><small>na hora de pegar</small></span></label>
          <label class="pay-opt ${payPlan ? "on" : ""}" style="${r.planBill.ok && sub - off <= r.planBill.room ? "" : "opacity:.45"}"><input type="radio" name="spp" value="1" ${payPlan ? "checked" : ""} ${r.planBill.ok && sub - off <= r.planBill.room ? "" : "disabled"}><span><b>Pagar junto com o plano</b><small>${!r.planBill.ok ? U.esc(r.planBill.reason) : sub - off > r.planBill.room ? `Passa do seu limite (sobra ${U.brl(r.planBill.room)}).` : r.planBill.card ? "Seu plano é no cartão: esse valor você paga na barbearia, à parte." : "Vai junto no Pix do plano do dia 8."}</small></span></label></div>` : ""}
        <label class="form" style="margin-top:8px">Recado (opcional)<input id="snote" maxlength="200" placeholder="ex.: pego no sábado"></label>
        <button class="btn block" id="order" style="margin-top:10px">Fazer pedido</button></div>` : ""}
      ${r.orders.length ? `<div class="card"><div class="label">Meus pedidos</div>${r.orders.map((o) => `<div class="row"><span>${o.date.slice(8)}/${o.date.slice(5, 7)} · ${U.esc(o.items.map((i) => `${i.qty}× ${i.name}`).join(", "))}</span><span>${{ novo: "Recebido", separado: "<b>Pronto para pegar</b>", entregue: "Entregue", cancelado: "Cancelado" }[o.status]}</span></div>`).join("")}</div>` : ""}`);
    bindSortBar(U.$app, () => draw());
    bindCatBar(U.$app, (c) => { cat = c; draw(); });
    U.$app.querySelectorAll("[data-inc]").forEach((b) => (b.onclick = () => { CART[b.dataset.inc] = (CART[b.dataset.inc] || 0) + 1; draw(); }));
    U.$app.querySelectorAll("[data-dec]").forEach((b) => (b.onclick = () => { CART[b.dataset.dec] = Math.max(0, (CART[b.dataset.dec] || 0) - 1); if (!CART[b.dataset.dec]) delete CART[b.dataset.dec]; draw(); }));
    U.$app.querySelectorAll("[name=sc]").forEach((x) => (x.onchange = () => { couponId = x.value || null; draw(); }));
    U.$app.querySelectorAll("[name=spp]").forEach((x) => (x.onchange = () => { payPlan = !!x.value; draw(); }));
    const ob = document.getElementById("order");
    if (ob) ob.onclick = async () => {
      ob.disabled = true;
      try {
        await U.api("POST", "/shop/order", { items: Object.entries(CART).map(([id, qty]) => ({ id, qty })), couponId: couponId || null, note: document.getElementById("snote").value, payPlan: payPlan && !!r.planBill?.ok });
        CART = {}; U.toast("Pedido feito! A barbearia vai separar para você."); renderShop(me, shell);
      } catch (e) { ob.disabled = false; U.toast(e.message); }
    };
  };
  draw();
}

// ---------- aviso do dono (aberto pela notificação) ----------
// ---------- Oferta de bebida durante o atendimento ----------
async function renderDrink(me, shell, date, id) {
  let r;
  try { r = await U.api("GET", `/drink/${encodeURIComponent(date)}/${encodeURIComponent(id)}`); }
  catch (e) { U.$app.innerHTML = shell(`<div class="alert">${U.esc(e.message)}</div><a class="btn" href="/app" data-go>Voltar ao início</a>`); return; }
  const cart = {};
  let payPlan = false;
  const draw = () => {
    const tot = r.drinks.reduce((s, p) => s + (cart[p.id] || 0) * p.price, 0);
    const pref = `<label class="check" style="margin-top:14px"><input type="checkbox" id="dpref" ${r.on ? "checked" : ""}> Quero receber essa oferta durante o atendimento</label>`;
    if (r.order) {
      U.$app.innerHTML = shell(`<section class="card"><div class="label">Bebida</div><h3 style="margin:6px 0">${r.order.status === "entregue" ? "Entregue. Aproveite! 🥤" : `Pedido feito! O ${U.esc(r.barber)} já foi avisado e leva até você.`}</h3>
        <p class="note">${r.order.items.map((i) => `${i.qty}× ${U.esc(i.name)}`).join(", ")} · ${U.brl(r.order.total)}. ${r.order.payPlan ? "Vai junto com o seu plano." : "Você paga junto com o atendimento."}</p></section>${pref}
        <a class="btn ghost block" href="/app" data-go style="margin-top:12px">Voltar ao início</a>`);
    } else if (!r.open) {
      U.$app.innerHTML = shell(`<div class="alert">Esse atendimento já terminou. Se quiser uma bebida, é só pedir na barbearia.</div>${pref}<a class="btn" href="/app" data-go style="margin-top:12px">Voltar ao início</a>`);
    } else {
      U.$app.innerHTML = shell(`<h2 style="margin:4px 0 4px">Que tal uma bebida? 🥤</h2>
        <p class="note" style="margin-top:0">Escolha e o ${U.esc(r.barber)} leva até você. ${r.planBill ? "" : "Paga junto com o atendimento."}</p>
        ${r.drinks.length > 1 ? sortBar() : ""}<div class="svc-grid">${sortProducts(r.drinks).map((p) => { const q = cart[p.id] || 0;
          return `<div class="prod-row ${q ? "on" : ""}">${thumb("prod", p)}<span><b>${U.esc(p.name)}</b><small>${U.brl(p.price)}${p.alcohol ? " · +18" : ""}</small></span>
          <span class="qty"><button type="button" data-dec="${p.id}" ${q ? "" : "disabled"}>−</button><b>${q}</b><button type="button" data-inc="${p.id}" ${p.stock !== null && q >= p.stock ? "disabled" : ""}>+</button></span></div>`; }).join("") || `<div class="empty">Nenhuma bebida gelada agora.</div>`}</div>
        ${tot ? `<div class="card"><div class="row total" style="border:0"><span>Total</span><span>${U.brl(tot)}</span></div>${r.planBill ? (() => { const can = r.planBill.ok && tot <= r.planBill.room; return `<div class="pay-opts" style="margin-top:8px">
          <label class="pay-opt ${payPlan && can ? "" : "on"}"><input type="radio" name="dpp" value="" ${payPlan && can ? "" : "checked"}><span><b>Pago no atendimento</b><small>junto com o corte</small></span></label>
          <label class="pay-opt ${payPlan && can ? "on" : ""}" style="${can ? "" : "opacity:.45"}"><input type="radio" name="dpp" value="1" ${payPlan && can ? "checked" : ""} ${can ? "" : "disabled"}><span><b>Pagar junto com o plano</b><small>${!r.planBill.ok ? U.esc(r.planBill.reason) : tot > r.planBill.room ? `Passa do seu limite (sobra ${U.brl(r.planBill.room)}).` : r.planBill.card ? "Seu plano é no cartão: esse valor você paga à parte." : "Vai junto no Pix do plano do dia 8."}</small></span></label></div>`; })() : ""}<button class="btn block" id="dgo" style="margin-top:8px">Pedir</button></div>` : ""}
        <a class="btn ghost block" href="/app" data-go style="margin-top:8px">Agora não, obrigado</a>${pref}`);
      bindSortBar(U.$app, () => draw());
      U.$app.querySelectorAll("[data-inc]").forEach((b) => (b.onclick = () => { cart[b.dataset.inc] = (cart[b.dataset.inc] || 0) + 1; draw(); }));
      U.$app.querySelectorAll("[data-dec]").forEach((b) => (b.onclick = () => { cart[b.dataset.dec] = Math.max(0, (cart[b.dataset.dec] || 0) - 1); draw(); }));
      U.$app.querySelectorAll("[name=dpp]").forEach((x) => (x.onchange = () => { payPlan = !!x.value; draw(); }));
      const go = U.$app.querySelector("#dgo");
      if (go) go.onclick = async () => {
        go.disabled = true;
        try { const x = await U.api("POST", `/drink/${date}/${id}`, { items: Object.entries(cart).filter(([, q]) => q).map(([id, qty]) => ({ id, qty })), payPlan: payPlan && !!r.planBill?.ok && tot <= r.planBill.room }); r.order = x.order; U.toast("Pedido enviado ao barbeiro."); draw(); }
        catch (e) { go.disabled = false; U.toast(e.message); }
      };
    }
    const dp = U.$app.querySelector("#dpref");
    if (dp) dp.onchange = async () => { try { r.on = (await U.api("POST", "/drink/pref", { on: dp.checked })).on; U.toast(r.on ? "Oferta ligada." : "Tudo bem, não vamos mais oferecer."); } catch (e) { U.toast(e.message); } };
  };
  draw();
}

async function renderCampaign(me, shell, id) {
  let r;
  try { r = await U.api("GET", `/campaign/${encodeURIComponent(id)}`); }
  catch (e) { U.$app.innerHTML = shell(`<div class="alert">${U.esc(e.message)}</div><a class="btn" href="/app" data-go>Voltar ao início</a>`); return; }
  const c = r.campaign, a = c.action || {};
  const draw = () => {
    U.$app.innerHTML = shell(`<section class="card"><div class="label">Aviso da barbearia</div>
      <h2 style="margin:6px 0">${U.esc(c.title)}</h2><p style="white-space:pre-line;margin:0 0 12px">${U.esc(c.text)}</p>
      ${r.product ? `<div class="prod-row">${thumb("prod", r.product)}<span><b>${U.esc(r.product.name)}</b><small>${U.brl(r.product.price)}</small></span></div>
        <button class="btn block" id="want" style="margin-top:10px">Quero este (pegar na barbearia)</button>` : ""}
      ${a.type === "loja" ? `<a class="btn block" href="/app/loja" data-go>Ver a loja</a>` : ""}
      ${a.type === "agendar" ? `<a class="btn block" href="/app/agendar" data-go>Agendar meu horário</a>` : ""}
      ${a.type === "link" || a.type === "google" ? `<a class="btn block" href="${U.esc(a.url)}" target="_blank" rel="noopener">${a.type === "google" ? "Avaliar no Google" : "Abrir"}</a>` : ""}
      ${c.coupon ? (r.myCoupon ? `<div class="alert green" style="margin-top:12px">🎟️ Cupom ativado: <b>${U.esc(r.myCoupon.label)}</b>${r.myCoupon.usedAt ? " (já usado)" : ` · vale até ${r.myCoupon.expires.split("-").reverse().join("/")}. Ele aparece sozinho na hora de agendar ou de pedir na loja.`}</div>`
        : r.couponExpired ? `<div class="alert" style="margin-top:12px">Esse cupom já venceu.</div>`
        : `<button class="btn block" id="act" style="margin-top:12px">🎟️ Toque aqui e ganhe ${U.esc(c.coupon.label)}</button>`) : ""}
    </section><a class="btn ghost" href="/app" data-go>Voltar ao início</a>`);
    const act = document.getElementById("act");
    if (act) act.onclick = async () => { act.disabled = true; try { const x = await U.api("POST", `/campaign/${c.id}/coupon`); r.myCoupon = x.coupon; U.toast("Cupom ativado!"); draw(); } catch (e) { act.disabled = false; U.toast(e.message); } };
    const want = document.getElementById("want");
    if (want) want.onclick = () => { CART = { [r.product.id]: 1 }; U.go("/app/loja"); };
  };
  draw();
}
