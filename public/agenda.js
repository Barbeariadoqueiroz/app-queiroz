import { photoBox, bindPhotoBoxes, thumb } from "/fotos.js?v=3";
import { pushPrompt } from "/avisos.js?v=3";
// Agenda, equipe e serviços (app do barbeiro e telas do dono).
// Recebe as utilidades do app.js por initAgenda(ui), para não duplicar código.

let U; // utilidades do app.js
export function initAgenda(ui) { U = ui; return { renderBarber, ownerAgenda, ownerTeam, ownerServices, ownerShop, hoursEditor, ownerPerms }; }

const WD = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const WD3 = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const PAY = { plano: "Plano", pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" };
const ST = {
  marcado: ["neutral", "Marcado"], em_atendimento: ["ok", "Na cadeira"], atendido: ["ok", "Atendido"],
  falta: ["warn", "Faltou"], cancelado: ["off", "Cancelado"],
};
const toMin = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const toHHMM = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dShort = (date) => { const [y, m, d] = date.split("-").map(Number); return `${WD3[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}/${String(m).padStart(2, "0")}`; };
const stChip = (s) => { const [c, t] = ST[s] || ["neutral", s]; return `<span class="chip ${c}">${t}</span>`; };
const reais = (c) => (c / 100).toFixed(2).replace(".", ",");
const centavos = (v) => Math.round(Number(String(v).replace(/\./g, "").replace(",", ".")) * 100);

// ---------- estado ----------
const S = { date: null, data: null, info: null, barberFilter: null, timer: null, mount: null, mode: null };

// Permissões do barbeiro (o dono liga/desliga). No modo dono tudo liberado.
const can = (k) => S.mode !== "barber" || S.info?.perms?.[k] !== false;
async function loadInfo(force) { if (!S.info || force) S.info = await U.api("GET", "/agenda/info"); return S.info; }
async function loadDay() { S.data = await U.api("GET", `/agenda/day?date=${S.date}`); return S.data; }

function autoRefresh(fn) {
  clearInterval(S.timer);
  // Atualiza a cada 2 minutos só com a tela aberta (cada atualização é uma chamada ao servidor).
  S.timer = setInterval(() => { if (document.visibilityState === "visible" && !document.querySelector(".sheet")) fn(); }, 120000);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S.mount && document.body.contains(S.mount) && !document.querySelector(".sheet")) S.redraw?.();
});

// ---------- lista do dia (usada pelo barbeiro e pelo dono) ----------
function dayTimeline(barber, data, { compact = false } = {}) {
  const w = barber.work;
  const items = data.appts.filter((a) => a.barberId === barber.id).map((a) => ({ kind: "appt", start: a.start, end: a.end, a }));
  data.blocks.filter((b) => b.barberId === barber.id).forEach((b) => items.push({ kind: "block", start: b.allDay ? (w?.start || "00:00") : b.start, end: b.allDay ? (w?.end || "23:59") : b.end, b }));
  if (w?.breakStart) items.push({ kind: "break", start: w.breakStart, end: w.breakEnd });
  items.sort((x, y) => x.start.localeCompare(y.start) || (x.kind === "appt" ? -1 : 1));
  // horários livres entre os ocupados
  const rows = [];
  if (w) {
    let cur = toMin(w.start);
    const busy = [];
    for (const i of items) {
      if (i.kind === "appt" && i.a.status === "cancelado") continue;
      if (i.kind === "appt") handsOnAbs(i.a).forEach(([x, y]) => busy.push([x, y]));
      else busy.push([toMin(i.start), toMin(i.end)]);
    }
    busy.sort((x, y) => x[0] - y[0]);
    const pauseOf = (m) => items.find((i) => i.kind === "appt" && i.a.steps && i.a.status !== "cancelado" && toMin(i.start) <= m && m < toMin(i.end));
    const gap = (x, y) => { if (y - x >= 15) { const p = pauseOf(x); rows.push({ kind: "free", start: toHHMM(x), end: toHHMM(y), pause: p ? p.a.clientName : null }); } };
    for (const [x, y] of busy) { gap(cur, x); cur = Math.max(cur, y); }
    gap(cur, toMin(w.end));
  }
  const all = [...items, ...rows].sort((x, y) => x.start.localeCompare(y.start) || (x.kind === "appt" ? -1 : 1));
  const past = (end) => data.isToday && toMin(end) <= data.nowMin;
  if (!w && !items.length) return `<div class="empty">Não trabalha neste dia.</div>`;
  return `<div class="tl">${!w ? `<div class="tl-note">Fora do expediente neste dia.</div>` : ""}${all.map((it) => {
    if (it.kind === "free") return past(it.end) ? "" : `<button class="tl-row free" data-free="${barber.id}|${it.start}"><span class="tm">${it.start}</span><span class="what">${it.pause ? `⏳ Pausa de ${U.esc(it.pause.split(" ")[0])} · livre até ${it.end}` : `Livre até ${it.end}`}</span>${can("encaixar") ? `<span class="plus">+ Encaixar</span>` : ""}</button>`;
    if (it.kind === "break") return `<div class="tl-row brk"><span class="tm">${it.start}</span><span class="what">Intervalo até ${it.end}</span></div>`;
    if (it.kind === "block") return `<button class="tl-row blk" data-block="${it.b.id}"><span class="tm">${it.b.allDay ? "Dia" : it.start}</span><span class="what"><b>${U.esc(it.b.reason)}</b><small>${it.b.allDay ? "o dia todo" : `fechado até ${it.end}`}</small></span></button>`;
    const a = it.a;
    if (a.busy) return `<div class="tl-row busy"><span class="tm">${a.start}</span><span class="what">Ocupado até ${a.end}</span></div>`;
    return `<button class="tl-row appt st-${a.status}" data-appt="${a.id}"><span class="tm">${a.start}</span>
      <span class="what"><b>${U.esc(a.clientName)}${a.planFlag ? ` <span class="chip bad mini">${a.planFlag === "atrasado" ? "PIX ATRASADO" : "PLANO PAUSADO"}</span>` : ""}${a.transfer?.status === "pendente" ? ` <span class="chip warn mini">indo p/ ${U.esc(a.transfer.toName)}</span>` : ""}</b><small>${a.steps ? "⏳ " : ""}${U.esc(a.serviceNames)}${compact ? "" : ` · ${PAY[a.payment]}${a.payment !== "plano" ? ` ${U.brl(a.price)}` : ""}`}${a.outsideHours ? " · fora do expediente" : ""}</small></span>${stChip(a.status)}</button>`;
  }).join("")}</div>`;
}

function dateNav(data) {
  return `<div class="datenav">
    <button class="btn small ghost" data-day="-1" aria-label="Dia anterior">‹</button>
    <label class="dn-label"><b>${U.esc(data.label)}</b><small>${data.isToday ? "Hoje" : data.date < data.today ? "Dia que já passou" : dShort(data.date)}</small>
      <input type="date" id="dpick" value="${data.date}" aria-label="Escolher dia"></label>
    <button class="btn small ghost" data-day="1" aria-label="Próximo dia">›</button>
    ${data.isToday ? "" : `<button class="btn small ghost" data-day="0">Hoje</button>`}
  </div>`;
}

function bindDayNav(root, redraw) {
  root.querySelectorAll("[data-day]").forEach((b) => (b.onclick = () => { S.date = b.dataset.day === "0" ? S.data.today : addDays(S.date, +b.dataset.day); redraw(); }));
  const p = root.querySelector("#dpick");
  if (p) p.onchange = () => { if (p.value) { S.date = p.value; redraw(); } };
}

function bindTimeline(root, redraw, { ownerMode }) {
  root.querySelectorAll("[data-appt]").forEach((el) => (el.onclick = () => apptSheet(S.data.appts.find((a) => a.id === el.dataset.appt), redraw, { ownerMode })));
  root.querySelectorAll("[data-free]").forEach((el) => (el.onclick = () => { if (!can("encaixar")) return; const [bid, start] = el.dataset.free.split("|"); bookSheet({ barberId: bid, date: S.date, start }, redraw, { ownerMode }); }));
  root.querySelectorAll("[data-block]").forEach((el) => (el.onclick = () => blockInfoSheet(S.data.blocks.find((b) => b.id === el.dataset.block), redraw)));
}

// ---------- folha do agendamento ----------
function apptSheet(a, redraw, { ownerMode }) {
  const isToday = a.date === S.data.today;
  const btn = (act, label, cls = "") => `<button class="btn block ${cls}" data-a="${act}">${label}</button>`;
  const acts = [];
  if (a.status === "marcado") {
    if (isToday) acts.push(btn("start", "Iniciar atendimento"));
    acts.push(btn("finish", "Finalizar sem cronômetro", "ghost"));
    if (can("cancelar")) { acts.push(btn("noshow", "Cliente faltou", "ghost")); acts.push(btn("cancel", "Cancelar horário", "danger")); }
  } else if (a.status === "em_atendimento") {
    acts.push(btn("finish", "Finalizar atendimento"));
    acts.push(btn("undo", "Desfazer início", "ghost"));
  } else if (a.status === "falta" || (a.status === "atendido" && !a.registeredLater)) acts.push(btn("undo", a.status === "falta" ? "Desfazer falta" : "Desfazer finalizar", "ghost"));
  // Pendurar no fiado: só o dono (ou barbeiro que o dono liberou), cliente com cadastro e com valor a pagar
  const canFiado = (ownerMode || S.info?.perms?.fiadoAtend) && a.clientId && !a.fiado && !a.paid && (a.toPay ?? a.price) > 0;
  if (canFiado && ["marcado", "em_atendimento"].includes(a.status)) acts.push(btn("finishFiado", "Finalizar: paga junto com o plano", "ghost"));
  if (canFiado && a.status === "atendido") acts.push(btn("fiado", "Pagar junto com o plano", "ghost"));
  const sh = U.openSheet(a.clientName, `
    <div class="card">
      <div class="plan-head"><div><div class="label">${U.esc(dShort(a.date))} · ${a.start} às ${a.end}</div><h3 style="margin-top:4px">${U.esc(a.serviceNames)}</h3></div>${stChip(a.status)}</div>
      <div class="row"><span>Barbeiro</span><span>${U.esc(a.barberName)}</span></div>
      ${a.steps ? `<div class="row" style="align-items:flex-start"><span>Etapas</span><span style="text-align:right">${stepsTimes(a).map((x) => `${x.t === "mao" ? "✋" : "⏳"} ${x.from}–${x.to} ${x.label ? U.esc(x.label) : x.t === "mao" ? "mão na massa" : "pausa (livre)"}`).join("<br>")}</span></div>` : ""}
      <div class="row"><span>Pagamento</span><span>${PAY[a.payment]}${a.payment !== "plano" ? ` · ${U.brl(a.price)}` : ""}${a.troco ? ` · troco p/ ${U.esc(a.troco)}` : ""}</span></div>
      ${a.productOrder ? `<div class="row"><span>🛍️ ${a.productOrder.status === "entregue" ? "Levou" : "Vai levar"}</span><span>${a.productOrder.items.map((i) => `${i.qty}× ${U.esc(i.name)}`).join(", ")} · ${U.brl(a.productOrder.total)}${a.productOrder.payPlan ? " (junto com o plano)" : ""}</span></div>` : ""}
      ${a.fiado ? `<div class="row"><span>Junto com o plano</span><span><b>${U.brl(a.fiado.amount)}</b> (${U.esc(a.fiado.by || "")})</span></div>` : ""}
      ${a.startedAt ? `<div class="row"><span>Começou</span><span>${new Date(a.startedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</span></div>` : ""}
      ${a.durationMin ? `<div class="row"><span>Duração</span><span>${a.durationMin} min</span></div>` : ""}
      ${a.note ? `<div class="row"><span>Obs.</span><span>${U.esc(a.note)}</span></div>` : ""}
      <div class="row"><span>Marcado por</span><span>${U.esc(a.createdBy?.name || "")}</span></div>
      ${a.status === "cancelado" ? `<div class="row"><span>Cancelado por</span><span>${U.esc(a.canceledBy?.name || "")}${a.cancelReason ? ` · ${U.esc(a.cancelReason)}` : ""}</span></div>` : ""}
    </div>
    ${a.status === "em_atendimento" && a.startedAt ? `<div class="timer" id="timer"></div>` : ""}
    ${a.planFlag ? `<div class="alert red">${a.planFlag === "atrasado" ? "PIX ATRASADO: a mensalidade venceu dia 8. Pode atender e lembrar o cliente." : "Plano pausado por falta de pagamento: o corte sai como avulso."}</div>` : ""}
    ${a.clientId && U.hist ? `<div id="chist"></div>` : ""}
    <div class="stack">${acts.join("")}
      ${["marcado", "em_atendimento"].includes(a.status) && can("trocarServico") ? `<button class="btn ghost block" data-x="svc">Trocar serviço / acrescentar</button>` : ""}
      ${["marcado", "aguardando_pagamento", "em_atendimento"].includes(a.status) && (ownerMode || can("trocarServico")) ? `<button class="btn ghost block" data-x="steps">${a.steps ? "Ajustar etapas e tempos" : "Ajustar tempo / pôr pausa"}</button>` : ""}
      ${(ownerMode ? ["marcado", "aguardando_pagamento", "em_atendimento", "atendido"].includes(a.status) : a.status === "marcado" && can("transferir")) ? `<button class="btn ghost block" data-x="transfer">${ownerMode ? "Trocar barbeiro" : "Pedir para um colega atender"}</button>` : ""}
      ${["em_atendimento", "atendido"].includes(a.status) && U.sellSheet && can("vender") ? `<button class="btn ghost block" data-x="sell">Registrar venda para este cliente</button>` : ""}
      ${a.clientPhone ? `<a class="btn ghost block" target="_blank" rel="noopener" href="${U.wa(a.clientPhone, `Olá, ${a.clientName.split(" ")[0]}! `)}">Chamar no WhatsApp</a>` : ""}
    </div>`);
  const tm = sh.querySelector("#timer");
  if (tm) {
    const tick = () => { if (!document.body.contains(tm)) return clearInterval(iv); const s = Math.floor((Date.now() - Date.parse(a.startedAt)) / 1000); tm.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
    const iv = setInterval(tick, 1000); tick();
  }
  const href = ownerMode ? null : `${a.date}~${a.id}`;
  if (a.clientId && U.hist) U.hist.historyBlock(sh.querySelector("#chist"), { clientId: a.clientId, ref: href, appt: a, reopen: () => apptSheet(a, redraw, { ownerMode }) });
  const xs = (k) => sh.querySelector(`[data-x=${k}]`);
  if (xs("svc")) xs("svc").onclick = () => changeServiceSheet(a, redraw);
  if (xs("steps")) xs("steps").onclick = () => stepsSheet(a, redraw, ownerMode);
  if (xs("transfer")) xs("transfer").onclick = () => transferSheet(a, redraw, ownerMode);
  if (xs("sell")) xs("sell").onclick = () => U.sellSheet({ id: a.clientId, name: a.clientName, apptId: a.id }, null, null, a.barberId);
  sh.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async () => {
    const act = b.dataset.a;
    if ((act === "cancel" || act === "noshow") && b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = act === "cancel" ? "Toque de novo para cancelar" : "Toque de novo para marcar a falta"; return; }
    b.disabled = true;
    try {
      if ((act === "fiado" || act === "finishFiado") && b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.disabled = false; b.textContent = `Toque de novo: ${U.brl(a.toPay ?? a.price)} junto com o plano de ${a.clientName.split(" ")[0]}`; return; }
      const r = await U.api("POST", `/agenda/appts/${a.date}/${a.id}/${act === "finishFiado" ? "finish" : act}`, act === "finishFiado" ? { fiado: true } : {});
      U.toast({ start: "Atendimento iniciado.", finish: "Atendimento finalizado.", finishFiado: "Finalizado: vai junto com o plano.", fiado: "Vai junto com o plano do cliente.", noshow: "Falta registrada.", cancel: "Horário cancelado.", undo: "Desfeito." }[act]);
      await redraw();
      if (act === "start") apptSheet(r.appt, redraw, { ownerMode });
      // ao finalizar: já pede fotos e anotação do corte para o histórico (dá para pular)
      else if ((act === "finish" || act === "finishFiado") && r.appt.clientId && U.hist) U.hist.cutSheet(r.appt, null, null, null, { ref: href });
      else U.closeSheet();
    } catch (e) { U.toast(e.message); b.disabled = false; }
  }));
}

async function changeServiceSheet(a, redraw) {
  const info = await loadInfo();
  const sh = U.openSheet("Trocar serviço", `<form class="form" id="cs"><p class="note" style="margin:0">Marque o que vai ser feito. O preço é o da tabela; o plano cobre o que o plano cobre.</p>
    <fieldset class="svc">${info.services.map((s) => `<label class="check"><input type="checkbox" name="svc" value="${s.id}" ${a.services.includes(s.id) ? "checked" : ""}> ${U.esc(s.name)} <small>${s.dur} min · ${U.brl(s.price)}</small></label>`).join("")}</fieldset>
    <button class="btn block" type="submit">Salvar</button></form>`);
  sh.querySelector("#cs").onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await U.api("POST", `/staff/change-services/${a.date}/${a.id}`, { services: [...sh.querySelectorAll("[name=svc]:checked")].map((i) => i.value) }); U.toast(`Atualizado: ${r.appt.serviceNames}${r.appt.price ? ` · ${U.brl(r.appt.price)}` : ""}`); U.closeSheet(); redraw(); }
    catch (err) { U.toast(err.message); }
  };
}

async function transferSheet(a, redraw, ownerMode) {
  const info = await loadInfo();
  const others = info.barbers.filter((b) => b.id !== a.barberId);
  const sh = U.openSheet(ownerMode ? "Trocar barbeiro" : "Pedir para um colega", `<p class="note" style="margin-top:0">${ownerMode ? (a.status === "atendido" ? "Use para corrigir quem atendeu: a comissão desse atendimento passa para o barbeiro que você escolher." : "A troca é feita na hora e o barbeiro novo recebe um aviso.") : "O colega recebe o pedido e aceita ou recusa. Se recusar, o cliente continua com você."} ${a.status === "atendido" ? "" : "O cliente continua no mesmo horário."}</p>
    <div class="stack">${others.map((b) => `<button class="btn ghost block" data-to="${b.id}">${U.esc(b.name)}</button>`).join("") || `<p class="note">Não tem outro barbeiro na equipe.</p>`}</div>`);
  sh.querySelectorAll("[data-to]").forEach((b) => (b.onclick = async () => {
    try { const r = await U.api("POST", `/staff/transfer/${a.date}/${a.id}`, { to: b.dataset.to }); U.toast(r.direct ? "Barbeiro trocado." : "Pedido enviado ao colega."); U.closeSheet(); redraw(); }
    catch (err) { U.toast(err.message); }
  }));
}

function blockInfoSheet(b, redraw) {
  const sh = U.openSheet(b.reason, `<div class="card"><div class="row" style="border:0"><span>Horário</span><span>${b.allDay ? "O dia todo" : `${b.start} às ${b.end}`}</span></div>
    <div class="row"><span>Fechado por</span><span>${U.esc(b.by?.name || "")}</span></div></div>
    <button class="btn danger block" id="del">Abrir este horário de novo</button>`);
  sh.querySelector("#del").onclick = async () => {
    try { await U.api("DELETE", `/agenda/blocks/${b.date}/${b.id}`); U.toast("Horário aberto."); U.closeSheet(); redraw(); } catch (e) { U.toast(e.message); }
  };
}

// ---------- pedido de bebida do cliente na cadeira ----------
function drinkAlerts(appts, owner = false) {
  const list = [];
  for (const a of appts) {
    if (a.drinkOrder?.status === "pedido") list.push([a, "drink", a.drinkOrder]);
    if (a.productOrder?.status === "pedido" && ["em_atendimento", "atendido"].includes(a.status)) list.push([a, "prod", a.productOrder]);
  }
  return list.map(([a, k, o]) => `<div class="alert green"><b>${k === "drink" ? "🥤" : "🛍️"} ${U.esc(a.clientName.split(" ")[0])} ${k === "drink" ? "pediu" : "vai levar (pediu ao agendar)"}: ${o.items.map((i) => `${i.qty}× ${U.esc(i.name)}`).join(", ")}</b> <small>(${U.brl(o.total)}${o.payPlan ? " · junto com o plano" : ""}${owner && a.barberName ? ` · com ${U.esc(a.barberName)}` : ""})</small>
    <div class="toolbar" style="margin:8px 0 0">${can("vender") ? `<button class="btn small" data-dk="${a.id}|${k}">${owner ? "Registrar venda" : k === "drink" ? "Levar e registrar venda" : "Entregar e registrar venda"}</button>` : ""}<button class="btn small ghost" data-dkx="${a.id}|${k}">Dispensar</button></div></div>`).join("");
}
function bindDrinkAlerts(root, appts, redraw) {
  root.querySelectorAll("[data-dk]").forEach((b) => (b.onclick = () => {
    const [aid, k] = b.dataset.dk.split("|");
    const a = appts.find((x) => x.id === aid); if (!a || !U.sellSheet) return;
    const o = k === "prod" ? a.productOrder : a.drinkOrder;
    const cart = {}; for (const i of o.items) cart[i.id] = (cart[i.id] || 0) + i.qty;
    U.sellSheet({ id: a.clientId, name: a.clientName, apptId: a.id, payPlan: !!o.payPlan }, cart, redraw, a.barberId);
  }));
  root.querySelectorAll("[data-dkx]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "Toque de novo para dispensar"; return; }
    const [aid, k] = b.dataset.dkx.split("|");
    const a = appts.find((x) => x.id === aid);
    try { await U.api("POST", `/drink/${a.date}/${a.id}/done`, { kind: k }); redraw(); } catch (e) { U.toast(e.message); }
  }));
}

// ---------- encaixe / novo agendamento ----------
async function bookSheet(pre, redraw, { ownerMode, done = false }) {
  const info = await loadInfo();
  const st = { client: null, services: [], date: pre.date || S.date, start: pre.start || "", barberId: pre.barberId || (ownerMode ? info.barbers[0]?.id : null), slots: null };
  const title = done ? "Registrar atendimento feito" : "Encaixar cliente";
  const sh = U.openSheet(title, `<form class="form" id="bf" autocomplete="off">
    ${done ? `<p class="note" style="margin:0">Para um atendimento que já aconteceu e não foi marcado. Entra na comissão, mas não conta no tempo médio.</p>` : ""}
    <div><label>Cliente<input id="cq" placeholder="Digite o nome ou o celular"></label>
      <div id="cbtns" class="two" style="margin-top:6px">${can("cadastrar") ? `<button type="button" class="btn small ghost" id="cnew0">+ Cliente novo</button>` : ""}${can("semCadastro") ? `<button type="button" class="btn small ghost" id="cwalk">Sem cadastro (só o nome)</button>` : ""}</div>
      <div id="cres" class="pick-list" style="max-height:260px;overflow:auto"></div>
      <div id="csel"></div></div>
    <fieldset class="svc"><legend>Serviço</legend>${info.services.map((s) => `<label class="check"><input type="checkbox" name="svc" value="${s.id}"> ${U.esc(s.name)} <small>${s.dur} min · ${U.brl(s.price)}</small></label>`).join("")}</fieldset>
    <div class="two">
      <label>Dia<input type="date" name="date" value="${st.date}" ${done ? `max="${info.today}"` : `min="${info.today}"`}></label>
      ${ownerMode ? `<label>Barbeiro<select name="barber">${info.barbers.map((b) => `<option value="${b.id}" ${b.id === st.barberId ? "selected" : ""}>${U.esc(b.name)}</option>`).join("")}</select></label>` : `<span></span>`}
    </div>
    <div><div class="label-s">Horário</div><div id="slots" class="slots"><span class="note">Escolha o serviço.</span></div>
      <label class="hint" style="margin-top:6px">Ou digite outro horário <input type="time" name="custom" step="300" value="${done ? st.start : ""}" style="max-width:140px"></label></div>
    <div class="two">
      <label>Pagamento<select name="payment"><option value="dinheiro">Dinheiro na barbearia</option><option value="pix">Pix</option><option value="cartao">Cartão</option><option value="plano">Plano</option></select></label>
      <label id="trocoL">Troco para<input name="troco" placeholder="ex.: 50,00 (opcional)" inputmode="decimal"></label>
    </div>
    <label>Observação<input name="note" maxlength="200"></label>
    <div id="sum" class="note"></div>
    <button class="btn block" type="submit">${done ? "Registrar" : "Marcar horário"}</button>
  </form>`);
  const f = sh.querySelector("#bf");
  const cq = sh.querySelector("#cq"), cres = sh.querySelector("#cres"), csel = sh.querySelector("#csel"), cbtns = sh.querySelector("#cbtns");
  // Enter no teclado do celular não pode enviar o formulário enquanto escolhe o cliente
  const noEnter = (inp, fn) => inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); fn && fn(); } });
  noEnter(cq);

  const drawClient = () => {
    if (st.client) {
      cq.parentElement.hidden = true; cres.innerHTML = ""; cbtns.hidden = true;
      csel.innerHTML = `<div class="picked"><div><b>${U.esc(st.client.name)}</b><small>${st.client.walkin ? "Sem cadastro · não entra em ficha nem pontos" : `${U.esc(st.client.planName)} · ${U.esc(st.client.phoneLabel)}`}</small></div><button type="button" class="btn small ghost" id="cx">Trocar</button></div>`;
      csel.querySelector("#cx").onclick = () => { st.client = null; cq.parentElement.hidden = false; cbtns.hidden = false; csel.innerHTML = ""; cq.focus(); };
      if (st.client.plan && st.client.plan !== "nenhum" && st.payFor !== st.client.id) { f.payment.value = "plano"; st.payFor = st.client.id; }
    }
    sh.querySelector("#trocoL").hidden = f.payment.value !== "dinheiro";
  };
  let qt, inline = null; // inline: formulário de cliente novo / sem cadastro aberto (a busca não pode apagar)
  cq.oninput = () => {
    clearTimeout(qt); inline = null;
    const term = cq.value.trim();
    if (term.length < 2) { cres.innerHTML = ""; return; }
    cres.innerHTML = `<span class="note">Procurando…</span>`;
    qt = setTimeout(async () => {
      try {
        const { clients } = await U.api("GET", `/agenda/clients?q=${encodeURIComponent(term)}`);
        if (cq.value.trim() !== term || inline) return;
        cres.innerHTML = (clients.length ? `<span class="note">Toque no cliente, ou use os botões acima para quem não tem cadastro.</span>` : `<span class="note">Nenhum cliente com esse nome.</span>`) + clients.map((c) => `<button type="button" class="pick" data-c="${c.id}"><b>${U.esc(c.name)}</b><small>${U.esc(c.planName)} · ${U.esc(c.phoneLabel)}</small></button>`).join("")
          + (can("semCadastro") ? `<button type="button" class="pick new" id="cwk">Atender “${U.esc(term)}” sem cadastro</button>` : "")
          + (can("cadastrar") ? `<button type="button" class="pick new" id="cnew">+ Cadastrar “${U.esc(term)}” como cliente novo</button>` : "");
        cres.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { st.client = clients.find((c) => c.id === b.dataset.c); drawClient(); summary(); }));
        const cn = cres.querySelector("#cnew"); if (cn) cn.onclick = () => newClientInline(term);
        const ck = cres.querySelector("#cwk"); if (ck) ck.onclick = () => walkinInline(term);
      } catch (e) { cres.innerHTML = ""; U.toast(e.message); }
    }, 250);
  };
  const newClientInline = (name) => {
    clearTimeout(qt); inline = "novo";
    cbtns.hidden = true;
    cres.innerHTML = `<div class="card" style="margin:8px 0"><div class="form">
      <p class="note" style="margin:0">Já procurou pelo nome? Assim não fica cadastro repetido. Se a pessoa não tem celular, deixe em branco.</p>
      <label>Nome completo<input id="nn" value="${U.esc(name)}"></label>
      <label>Celular (opcional)<input id="np" type="tel" inputmode="tel" placeholder="(21) 99999-9999"></label>
      <label>Indicado por um cliente? <span class="hint">código dele, se tiver (ex.: CARLOS123). Aí conta para o cliente, não na sua meta</span><input id="nref" style="text-transform:uppercase" autocomplete="off"></label>
      <button type="button" class="btn small" id="nsave">Cadastrar e usar</button></div></div>`;
    const np = cres.querySelector("#np"); np.oninput = () => (np.value = U.maskPhone(np.value));
    const save = async () => {
      try { const r = await U.api("POST", "/agenda/clients", { name: cres.querySelector("#nn").value, phone: np.value, refCode: cres.querySelector("#nref").value }); st.client = { ...r.client, plan: "nenhum" }; drawClient(); U.toast("Cliente cadastrado."); }
      catch (e) { U.toast(e.message); }
    };
    cres.querySelector("#nsave").onclick = save; noEnter(cres.querySelector("#nn"), save); noEnter(np, save);
    cres.querySelector("#nn").focus();
  };
  const walkinInline = (name) => {
    clearTimeout(qt); inline = "walk";
    cbtns.hidden = true;
    cres.innerHTML = `<div class="card" style="margin:8px 0"><div class="form">
      <p class="note" style="margin:0">Para quem não quer cadastro. O horário fica na agenda e conta na comissão, mas não cria ficha, não ganha pontos e não recebe avisos.</p>
      <label>Nome<input id="wn" value="${U.esc(name)}" placeholder="ex.: Seu Antônio"></label>
      <button type="button" class="btn small" id="wsave">Usar este nome</button></div></div>`;
    const use = () => { const n = cres.querySelector("#wn").value.trim(); if (n.length < 2) return U.toast("Digite o nome."); st.client = { id: null, name: n, walkin: true, plan: "nenhum" }; if (f.payment.value === "plano") f.payment.value = "dinheiro"; drawClient(); summary(); };
    cres.querySelector("#wsave").onclick = use; noEnter(cres.querySelector("#wn"), use);
    cres.querySelector("#wn").focus();
  };
  const cn0 = cbtns.querySelector("#cnew0"); if (cn0) cn0.onclick = () => newClientInline(cq.value.trim());
  const cw0 = cbtns.querySelector("#cwalk"); if (cw0) cw0.onclick = () => walkinInline(cq.value.trim());

  const selected = () => [...f.querySelectorAll("[name=svc]:checked")].map((i) => i.value);
  let qSeq = 0;
  const summary = async () => {
    const ids = selected(); const list = ids.map((id) => info.services.find((s) => s.id === id));
    const dur = list.reduce((a, s) => a + s.dur, 0);
    const chosen = f.custom.value || st.start;
    const box = sh.querySelector("#sum");
    if (!ids.length) { box.innerHTML = ""; return; }
    const head = `${list.length > 1 ? `${list.length} serviços · ` : ""}${dur} min${chosen ? ` · ${chosen} às ${toHHMM(toMin(chosen) + dur)}` : ""}`;
    // preço pela mesma regra do app do cliente: o plano cobre só o que cobre, o resto é cobrado
    let qt = null;
    if (st.client?.id && f.date.value) {
      const my = ++qSeq;
      try { qt = await U.api("GET", `/agenda/quote?date=${f.date.value}&clientId=${encodeURIComponent(st.client.id)}&services=${ids.join(",")}`); } catch { qt = null; }
      if (my !== qSeq) return;
    }
    const total = qt ? qt.total : list.reduce((a, s) => a + s.price, 0);
    const hasPlan = st.client && st.client.plan && st.client.plan !== "nenhum";
    if (qt && hasPlan) {
      if (qt.usesPlan && qt.total === 0) f.payment.value = "plano";
      else if (qt.total > 0 && f.payment.value === "plano") f.payment.value = "dinheiro";
      sh.querySelector("#trocoL").hidden = f.payment.value !== "dinheiro";
    }
    const lines = qt && qt.items.length > 1 ? `<div class="note" style="margin-top:4px">${qt.items.map((i) => `${U.esc(i.name)}: ${i.covered ? "pelo plano" : U.brl(i.price)}`).join(" · ")}</div>` : "";
    const warn = qt?.note ? `<div class="alert" style="margin:6px 0 0">${U.esc(qt.note)}</div>` : "";
    box.innerHTML = warn + `${head} · <b>${qt && qt.usesPlan && total === 0 ? "pelo plano" : `cobrar ${U.brl(total)}${qt?.usesPlan ? " (o resto é pelo plano)" : ""}`}</b>` + lines;
  };
  const loadSlots = async () => {
    const ids = selected(); const box = sh.querySelector("#slots");
    summary();
    if (done) { box.innerHTML = `<span class="note">Digite abaixo a hora em que foi feito.</span>`; return; }
    if (!ids.length) { box.innerHTML = `<span class="note">Escolha o serviço.</span>`; return; }
    box.innerHTML = `<span class="note">Carregando horários…</span>`;
    const bid = ownerMode ? f.barber.value : null;
    try {
      const r = await U.api("GET", `/agenda/slots?date=${f.date.value}&services=${ids.join(",")}${bid ? `&barber=${bid}` : ""}`);
      const mine = ownerMode ? r.barbers.find((b) => b.id === bid) : r.barbers.find((b) => b.id === U.me().id) || r.barbers[0];
      const slots = mine?.slots || [];
      if (st.start && !slots.includes(st.start)) st.start = "";
      box.innerHTML = slots.length ? slots.map((t) => `<button type="button" class="slot ${t === st.start ? "on" : ""}" data-t="${t}">${t}</button>`).join("") : `<span class="note">${mine?.works === false ? "Não trabalha neste dia." : "Sem horário livre para esse serviço neste dia."} Se quiser, digite um horário abaixo.</span>`;
      box.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { st.start = b.dataset.t; f.custom.value = ""; box.querySelectorAll(".slot").forEach((x) => x.classList.toggle("on", x === b)); summary(); }));
    } catch (e) { box.innerHTML = `<span class="note">${U.esc(e.message)}</span>`; }
  };
  f.querySelectorAll("[name=svc]").forEach((i) => (i.onchange = loadSlots));
  f.date.onchange = loadSlots;
  if (f.barber) f.barber.onchange = loadSlots;
  f.custom.oninput = () => { if (f.custom.value) { st.start = ""; sh.querySelectorAll(".slot.on").forEach((x) => x.classList.remove("on")); } summary(); };
  f.payment.onchange = () => { drawClient(); summary(); };
  drawClient();

  f.onsubmit = async (e) => {
    e.preventDefault();
    const start = f.custom.value || st.start;
    if (!st.client) return U.toast("Escolha o cliente.");
    if (!selected().length) return U.toast("Escolha o serviço.");
    if (!start) return U.toast("Escolha o horário.");
    if (st.client.walkin && f.payment.value === "plano") return U.toast("Sem cadastro não tem plano. Escolha outra forma de pagamento.");
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    try {
      await U.api("POST", "/agenda/appts", {
        date: f.date.value, start, services: selected(), clientId: st.client.id || undefined, clientName: st.client.walkin ? st.client.name : undefined, barberId: ownerMode ? f.barber.value : undefined,
        payment: f.payment.value, troco: f.payment.value === "dinheiro" ? f.troco.value : "", note: f.note.value, done,
      });
      U.toast(done ? "Atendimento registrado." : `Marcado: ${st.client.name.split(" ")[0]} às ${start}.`);
      U.closeSheet(); S.date = f.date.value; redraw();
    } catch (err) { U.toast(err.message); btn.disabled = false; if (err.status === 409) loadSlots(); }
  };
}

// ---------- fechar horário ----------
function blockSheet(redraw, { ownerMode }) {
  const info = S.info;
  const sh = U.openSheet("Fechar horário", `<form class="form" id="kf">
    <p class="note" style="margin:0">O horário fechado some para os clientes. Quem já estava marcado continua na agenda.</p>
    <div class="chips-pick">${["Almoço", "Igreja", "Faculdade", "Médico", "Folga", "Compromisso"].map((r) => `<button type="button" class="chip off" data-r="${r}">${r}</button>`).join("")}</div>
    <label>Motivo<input name="reason" placeholder="ex.: Igreja" maxlength="60"></label>
    ${ownerMode ? `<label>Barbeiro<select name="barber">${info.barbers.map((b) => `<option value="${b.id}">${U.esc(b.name)}</option>`).join("")}</select></label>` : ""}
    <label>Dia<input type="date" name="date" value="${S.date && S.date >= info.today ? S.date : info.today}" min="${info.today}"></label>
    <label class="check"><input type="checkbox" name="allDay"> O dia todo</label>
    <div class="two" id="hrs"><label>Das<input type="time" name="start" value="12:00" step="300"></label><label>Até<input type="time" name="end" value="13:00" step="300"></label></div>
    <label>Repetir<select name="repeat"><option value="1">Só neste dia</option>${[2, 3, 4, 6, 8, 12].map((n) => `<option value="${n}">Toda semana, ${n} semanas</option>`).join("")}</select></label>
    <button class="btn block" type="submit">Fechar horário</button></form>`);
  const f = sh.querySelector("#kf");
  sh.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { f.reason.value = b.dataset.r; if (b.dataset.r === "Folga") { f.allDay.checked = true; f.allDay.onchange(); } }));
  f.allDay.onchange = () => (sh.querySelector("#hrs").hidden = f.allDay.checked);
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await U.api("POST", "/agenda/blocks", { date: f.date.value, start: f.start.value, end: f.end.value, allDay: f.allDay.checked, reason: f.reason.value, repeatWeeks: f.repeat.value, barberId: ownerMode ? f.barber.value : undefined });
      U.closeSheet(); S.date = f.date.value; await redraw();
      if (r.clashes.length) {
        U.openSheet("Atenção", `<div class="alert red">Horário fechado, mas ${r.clashes.length === 1 ? "tem 1 cliente marcado" : `tem ${r.clashes.length} clientes marcados`} nesse período. Eles continuam na agenda: avise ou remarque.</div>
          <ul class="history">${r.clashes.map((c) => `<li><span>${U.esc(c.clientName)}</span><span>${dShort(c.date)} · ${c.start}</span></li>`).join("")}</ul>`);
      } else U.toast(r.blocks.length > 1 ? `Fechado em ${r.blocks.length} semanas.` : "Horário fechado.");
    } catch (err) { U.toast(err.message); }
  };
}

// ---------- editor de horário semanal ----------
function hoursEditor(hours, { withBreak = true, shopMode = false } = {}) {
  return `${withBreak ? `<label class="check hbkall"><input type="checkbox" data-brkall> Fazer intervalo (todos os dias)</label>` : ""}<div class="hours">${[1, 2, 3, 4, 5, 6, 0].map((d) => {
    const h = hours?.[d];
    return `<div class="hrow" data-d="${d}">
      <label class="check hday"><input type="checkbox" data-on ${h ? "checked" : ""}> ${WD[d]}</label>
      <div class="htimes" ${h ? "" : "hidden"}>
        <input type="time" data-k="start" value="${h?.start || "09:00"}" step="900" aria-label="Entrada ${WD[d]}"> às
        <input type="time" data-k="end" value="${h?.end || "19:00"}" step="900" aria-label="Saída ${WD[d]}">
        ${withBreak ? `<label class="check hbk"><input type="checkbox" data-brk ${h?.breakStart ? "checked" : ""} aria-label="Intervalo ${WD[d]}"> Intervalo</label>
        <span class="hbreak" ${h?.breakStart ? "" : "hidden"}><input type="time" data-k="breakStart" value="${h?.breakStart || "13:00"}" step="900" aria-label="Início do intervalo ${WD[d]}"> às <input type="time" data-k="breakEnd" value="${h?.breakEnd || "14:00"}" step="900" aria-label="Fim do intervalo ${WD[d]}"></span>` : ""}
      </div>
      <span class="hoff" ${h ? "hidden" : ""}>${shopMode ? "Fechada" : "Folga"}</span>
    </div>`;
  }).join("")}</div>`;
}
function bindHours(root) {
  // "Fazer intervalo" liga/desliga em todos os dias de trabalho; cada dia também tem o seu
  const all = root.querySelector("[data-brkall]");
  const syncAll = () => {
    if (!all) return;
    const days = [...root.querySelectorAll(".hrow")].filter((r) => r.querySelector("[data-on]").checked);
    const n = days.filter((r) => r.querySelector("[data-brk]").checked).length;
    all.checked = n > 0 && n === days.length; all.indeterminate = n > 0 && n < days.length; // traço = só em alguns dias
  };
  if (all) all.onchange = () => root.querySelectorAll(".hrow").forEach((r) => { r.querySelector("[data-brk]").checked = all.checked; r.querySelector(".hbreak").hidden = !all.checked; });
  root.querySelectorAll(".hrow").forEach((r) => {
    const on = r.querySelector("[data-on]");
    on.onchange = () => { r.querySelector(".htimes").hidden = !on.checked; r.querySelector(".hoff").hidden = on.checked; syncAll(); };
    const brk = r.querySelector("[data-brk]");
    if (brk) brk.onchange = () => { r.querySelector(".hbreak").hidden = !brk.checked; syncAll(); };
  });
  syncAll();
}
function readHours(root) {
  const out = {};
  root.querySelectorAll(".hrow").forEach((r) => {
    const d = r.dataset.d;
    if (!r.querySelector("[data-on]").checked) { out[d] = null; return; }
    const v = {}; r.querySelectorAll("[data-k]").forEach((i) => (v[i.dataset.k] = i.value || null));
    const brk = r.querySelector("[data-brk]");
    if (brk && !brk.checked) v.breakStart = v.breakEnd = null; // sem intervalo: atende direto
    out[d] = v;
  });
  return out;
}

// ---------- APP DO BARBEIRO ----------
async function renderBarber(me) {
  S.mode = "barber";
  await loadInfo(true);
  S.date ||= S.info.today;
  const tab = location.pathname.split("/")[2] || "agenda";
  const shell = (inner) => `${U.topBar(`${me.user.name.split(" ")[0]} · Barbeiro`)}
    <div class="wrap with-tabs">${inner}</div>
    <nav class="tabs" aria-label="Menu do barbeiro">
      <a href="/barbeiro" data-go class="${tab === "agenda" ? "on" : ""}"><span>📅</span>Agenda</a>
      ${can("vender") ? `<a href="/barbeiro/vender" data-go class="${tab === "vender" ? "on" : ""}"><span>🥤</span>Vender</a>` : ""}
      <a href="/barbeiro/comissao" data-go class="${tab === "comissao" || tab === "ganhos" ? "on" : ""}"><span>💰</span>Comissão</a>
      <a href="/barbeiro/horario" data-go class="${tab === "horario" ? "on" : ""}"><span>🕘</span>Horário</a>
    </nav>`;

  // barbeiro também recebe avisos (recados do dono): pergunta 1 vez por dia até ligar, sem pontos
  setTimeout(() => pushPrompt(U, 1, "Ligue os avisos no celular para receber na hora os recados da barbearia."), 1200);
  if (tab === "recado") return noticePage(shell, location.pathname.split("/")[3] || "");
  if (tab === "duvidas") return U.faqPage(shell);
  if (tab === "vender" && !can("vender")) { U.$app.innerHTML = shell(`<div class="alert">O dono desligou a venda pelo app do barbeiro.</div>`); return; }
  if (tab === "vender") { U.$app.innerHTML = shell(`<div id="sellbox"></div>`); return U.sellPage(document.getElementById("sellbox"), me); }
  if (tab === "comissao") { U.$app.innerHTML = shell(`<div id="cmbox"></div>`); return U.commissionPage(document.getElementById("cmbox"), me); }
  if (tab === "ganhos") { U.$app.innerHTML = shell(`<div id="cmbox"></div>`); return U.earnTable(document.getElementById("cmbox")); }
  if (tab === "horario") {
    const r = await U.api("GET", "/agenda/my-hours");
    U.$app.innerHTML = shell(`<h2 style="margin:6px 0 4px">Meu horário de trabalho</h2>
      <p class="note" style="margin-top:0">${r.canEdit ? "Os clientes só veem horários livres dentro do seu expediente. Ao salvar, o dono recebe um aviso." : "Quem ajusta o seu horário é o dono. Para mudar, fale com ele."}</p>
      ${can("fechar") ? `<div class="card"><div class="label">Fechar só um horário</div><p class="note" style="margin:4px 0 8px">Igreja, faculdade, médico, folga num dia: fecha só aquele período, sem mudar o expediente abaixo.</p>
        <button class="btn block ghost" id="blk">Fechar um horário</button></div>` : ""}
      <div class="card" id="hrsCard">${hoursEditor(r.hours)}</div>
      ${r.canEdit ? `<button class="btn block" id="save">Salvar meu horário</button>` : ""}`);
    const bk = U.$app.querySelector("#blk"); if (bk) bk.onclick = async () => { await loadInfo(); blockSheet(async () => {}, { ownerMode: false }); };
    const card = U.$app.querySelector("#hrsCard");
    bindHours(card);
    if (!r.canEdit) card.querySelectorAll("input").forEach((i) => (i.disabled = true));
    const sv = U.$app.querySelector("#save");
    if (sv) sv.onclick = async () => { try { await U.api("PUT", "/agenda/my-hours", { hours: readHours(card) }); U.toast("Horário salvo."); } catch (e) { U.toast(e.message); } };
    return;
  }

  const redraw = async () => {
    try { await loadDay(); } catch (e) { U.toast(e.message); return; }
    const d = S.data;
    const mine = d.barbers.find((b) => b.id === me.user.id) || { id: me.user.id, work: null };
    const myAppts = d.appts.filter((a) => a.barberId === me.user.id && a.status !== "cancelado");
    const onChair = myAppts.find((a) => a.status === "em_atendimento");
    const next = d.isToday ? myAppts.find((a) => a.status === "marcado" && toMin(a.end) > d.nowMin) : null;
    const tr = await U.api("GET", "/staff/transfers").catch(() => ({ transfers: [] }));
    U.$app.innerHTML = shell(`${tr.transfers.map((t) => `<div class="alert"><b>${U.esc(t.fromName)} pediu para você atender ${U.esc(t.clientName)}</b><br><small>${dShort(t.date)} às ${t.start} · ${U.esc(t.serviceNames)}</small>
        <div class="toolbar" style="margin:8px 0 0"><button class="btn small" data-tr="${t.date}|${t.id}|1">Aceitar</button><button class="btn small ghost" data-tr="${t.date}|${t.id}|0">Recusar</button></div></div>`).join("")}
      ${drinkAlerts(myAppts)}
      ${dateNav(d)}
      ${onChair ? `<button class="alert green chair" data-appt="${onChair.id}"><b>Na cadeira: ${U.esc(onChair.clientName)}</b><span>${U.esc(onChair.serviceNames)} · toque para finalizar</span></button>`
        : next ? `<div class="alert"><b>Próximo: ${next.start} · ${U.esc(next.clientName)}</b><br><small>${U.esc(next.serviceNames)}</small></div>` : ""}
      <div class="counts"><span><b>${myAppts.length}</b> marcados</span><span><b>${myAppts.filter((a) => a.status === "atendido").length}</b> atendidos</span><span><b>${myAppts.filter((a) => a.status === "falta").length}</b> faltas</span></div>
      <div class="toolbar">
        ${can("encaixar") ? `<button class="btn small" id="enc">+ Encaixar</button>` : ""}
        ${can("fechar") ? `<button class="btn small ghost" id="blk">Fechar horário</button>` : ""}
        ${can("registrar") ? `<button class="btn small ghost" id="done">Registrar atendimento feito</button>` : ""}
      </div>
      ${dayTimeline(mine, d)}`);
    bindDayNav(U.$app, redraw);
    bindDrinkAlerts(U.$app, myAppts, redraw);
    bindTimeline(U.$app, redraw, { ownerMode: false });
    U.$app.querySelectorAll("[data-tr]").forEach((b) => (b.onclick = async () => { const [dd, id, ok] = b.dataset.tr.split("|"); try { await U.api("POST", `/staff/transfer-answer/${dd}/${id}`, { accept: ok === "1" }); U.toast(ok === "1" ? "Aceito: o cliente agora é seu." : "Recusado."); redraw(); } catch (e) { U.toast(e.message); } }));
    const q$ = (id) => U.$app.querySelector(id);
    if (q$("#enc")) q$("#enc").onclick = () => bookSheet({ date: S.date }, redraw, { ownerMode: false });
    if (q$("#blk")) q$("#blk").onclick = () => blockSheet(redraw, { ownerMode: false });
    if (q$("#done")) q$("#done").onclick = () => bookSheet({ date: S.date < d.today ? S.date : d.today }, redraw, { ownerMode: false, done: true });
  };
  S.redraw = redraw; S.mount = U.$app;
  await redraw();
  autoRefresh(redraw);
}

// ---------- DONO: agenda de todos ----------
async function ownerAgenda(el, extraTop = "") {
  S.mode = "owner";
  await loadInfo(true);
  S.date ||= S.info.today;
  const redraw = async () => {
    try { await loadDay(); } catch (e) { U.toast(e.message); return; }
    const d = S.data;
    if (!d.barbers.length) {
      el.innerHTML = `${extraTop}<div class="card"><h3>Ninguém na equipe ainda</h3><p class="note">Cadastre os barbeiros em Equipe › Barbeiros e horários. Se você também corta, ligue “Eu também atendo”.</p>
        <a class="btn" href="/painel/equipe" data-go>Ir para Equipe</a></div>`;
      return;
    }
    if (S.barberFilter && !d.barbers.some((b) => b.id === S.barberFilter)) S.barberFilter = null;
    const shown = S.barberFilter ? d.barbers.filter((b) => b.id === S.barberFilter) : d.barbers;
    const live = d.appts.filter((a) => a.status === "em_atendimento");
    const act = d.appts.filter((a) => a.status !== "cancelado");
    el.innerHTML = `${extraTop}
      ${drinkAlerts(act, true)}
      ${dateNav(d)}
      ${d.isToday ? `<div class="card live"><div class="label">Na cadeira agora</div>${live.length ? live.map((a) => `<button class="live-row" data-appt="${a.id}"><b>${U.esc(a.barberName)}</b><span>${U.esc(a.clientName)} · ${U.esc(a.serviceNames)}</span><small data-since="${a.startedAt}"></small></button>`).join("") : `<p class="note" style="margin:6px 0 0">Ninguém em atendimento.</p>`}</div>` : ""}
      <div class="counts"><span><b>${act.length}</b> marcados</span><span><b>${act.filter((a) => a.status === "atendido").length}</b> atendidos</span><span><b>${act.filter((a) => a.status === "falta").length}</b> faltas</span><span><b>${U.brl(act.filter((a) => a.status === "atendido").reduce((s, a) => s + (a.price || 0), 0))}</b> avulso atendido</span></div>
      <div class="toolbar">
        <button class="chip ${S.barberFilter ? "off" : ""}" data-bf="">Todos</button>
        ${d.barbers.map((b) => `<button class="chip ${S.barberFilter === b.id ? "" : "off"}" data-bf="${b.id}">${U.esc(b.short)}</button>`).join("")}
        <span style="flex:1"></span>
        <button class="btn small" id="enc">+ Encaixar</button>
        <button class="btn small ghost" id="blk">Fechar horário</button>
        <button class="btn small ghost" id="done">Registrar feito</button>
      </div>
      <div class="cols">${shown.map((b) => `<section class="col"><h3>${U.esc(b.short)} <small>${b.work ? `${b.work.start}–${b.work.end}` : "folga"}</small></h3>${dayTimeline(b, d, { compact: shown.length > 2 })}</section>`).join("")}</div>`;
    el.querySelectorAll("[data-bf]").forEach((b) => (b.onclick = () => { S.barberFilter = b.dataset.bf || null; redraw(); }));
    el.querySelectorAll("[data-since]").forEach((s) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(s.dataset.since)) / 60000)); s.textContent = `há ${m} min`; });
    bindDayNav(el, redraw);
    bindDrinkAlerts(el, act, redraw);
    bindTimeline(el, redraw, { ownerMode: true });
    el.querySelector("#enc").onclick = () => bookSheet({ date: S.date, barberId: S.barberFilter || undefined }, redraw, { ownerMode: true });
    el.querySelector("#blk").onclick = () => blockSheet(redraw, { ownerMode: true });
    el.querySelector("#done").onclick = () => bookSheet({ date: S.date < d.today ? S.date : d.today, barberId: S.barberFilter || undefined }, redraw, { ownerMode: true, done: true });
  };
  S.redraw = redraw; S.mount = el;
  await redraw();
  autoRefresh(redraw);
}

// ---------- DONO: equipe ----------
async function ownerTeam(el) {
  clearInterval(S.timer); S.mount = null;
  const draw = async () => {
    const r = await U.api("GET", "/admin/team");
    TEAM_META = { isRecep: !!r.isRecep, permList: r.recepPermList || [] };
    el.innerHTML = `<h2 class="page-h">Barbeiros e horários</h2>
      ${r.isRecep ? "" : `<div class="card"><label class="check"><input type="checkbox" id="ownerB" ${r.ownerBarber ? "checked" : ""}> <b>Eu também atendo</b></label>
        <p class="note" style="margin:4px 0 0">Ligado, você aparece na agenda como barbeiro, com o seu próprio horário.</p></div>`}
      <div class="toolbar"><button class="btn small" id="newB">+ Novo barbeiro</button>${r.isRecep ? "" : `<button class="btn small ghost" id="newR">+ Recepção</button>`}<button class="btn small ghost" id="blkT">Fechar um horário (igreja, folga…)</button></div>
      <div class="list">${r.team.length ? r.team.map((b) => `<button class="item" data-b="${b.id}"><div class="who"><b>${U.esc(b.name)}${b.role === "dono" ? " (você)" : ""}</b>
        <small>${b.salesOnly ? `${b.panel ? "Recepção com painel" : "Recepção: só vendas e comissão"}${b.phoneLabel ? ` · ${U.esc(b.phoneLabel)}` : ""}` : `${U.esc(b.phoneLabel)} · ${[1, 2, 3, 4, 5, 6, 0].filter((d) => b.hours[d]).map((d) => WD3[d]).join(", ") || "sem dias"}${b.role === "barbeiro" && !b.hasPin ? " · ainda não entrou no app" : ""}`}</small></div>
        ${b.active ? "" : `<span class="chip off">Desativado</span>`}</button>`).join("") : `<div class="empty">Nenhum barbeiro cadastrado.</div>`}</div>
      <p class="note">O barbeiro entra com o celular e um código de 4 números, pelo link que você manda no WhatsApp. Ele vê só a agenda dele; nada de faturamento.</p>`;
    el.querySelector("#blkT").onclick = async () => { await loadInfo(true); if (!S.info.barbers.length) return U.toast("Cadastre um barbeiro primeiro."); blockSheet(async () => {}, { ownerMode: true }); };
    if (el.querySelector("#ownerB")) el.querySelector("#ownerB").onchange = async (e) => { try { await U.api("POST", "/admin/team/me", { barber: e.target.checked }); U.toast("Salvo."); draw(); } catch (err) { U.toast(err.message); } };
    el.querySelector("#newB").onclick = () => barberSheet(null, draw);
    if (el.querySelector("#newR")) el.querySelector("#newR").onclick = () => barberSheet({ salesOnly: true, isNew: true, hours: {} }, draw);
    el.querySelectorAll("[data-b]").forEach((b) => (b.onclick = () => barberSheet(r.team.find((x) => x.id === b.dataset.b), draw)));
  };
  await draw();
}

let TEAM_META = { isRecep: false, permList: [] };
function barberSheet(b, after) {
  const so = !!b?.salesOnly;
  if (b?.isNew) b = null;
  const isOwner = b?.role === "dono";
  const sh = U.openSheet(b ? b.name : so ? "Recepção" : "Novo barbeiro", `<form class="form" id="tf">
    ${so && !TEAM_META.isRecep ? `<div class="card" style="margin:0 0 10px"><label class="check"><input type="checkbox" name="panel" ${b?.panel ? "checked" : ""}> <b>Entra no painel (login próprio)</b></label>
      <p class="note" style="margin:4px 0 0">Ligado, a recepção entra com o próprio celular e código de 4 números e vê as telas do painel que você liberar abaixo. As vendas dele já saem com o nome dele em "Quem vendeu". Ele nunca mexe nas próprias permissões nem no seu código.</p>
      <div id="pperms" ${b?.panel ? "" : "hidden"} style="margin-top:8px"><div class="label-s">O que ele pode ver e fazer</div>
        ${TEAM_META.permList.map(([k, label]) => `<label class="check"><input type="checkbox" data-pp="${k}" ${b?.panelPerms ? (b.panelPerms[k] !== false ? "checked" : "") : "checked"}> ${U.esc(label)}</label>`).join("")}
        <p class="note">A Agenda do dia, as Dúvidas e o Trocar meu código ficam sempre liberados.</p></div></div>` : ""}
    ${so ? `<p class="note" style="margin-top:0">Recepção não aparece na agenda nem para o cliente. Serve para escolher em "Quem vendeu" na venda (com o seu login) e para a comissão dela entrar em Pagar barbeiros. Comissão por produto: a mesma de cada produto.</p>` : ""}
    ${b && !isOwner && (!so || b.panel) ? `<button type="button" class="btn block" id="acc">${b.hasPin ? "Mandar link para trocar o código" : "Mandar link de acesso"}</button>` : ""}
    <label>Nome<input name="name" value="${U.esc(b?.name || "")}" required></label>
    ${isOwner ? "" : `<label>Celular (WhatsApp)${so ? ` <span class="hint">opcional</span>` : ""}<input name="phone" type="tel" inputmode="tel" value="${U.esc(b?.phoneLabel || "")}" placeholder="(21) 99999-9999" ${so ? "" : "required"}></label>`}
    ${so ? "" : `<div><div class="label-s">Dias e horário de trabalho</div>${hoursEditor(b?.hours || defaultHours())}</div>`}
    ${b ? `<label>Ordem na agenda<input name="order" type="number" min="0" max="99" value="${b.order ?? 99}"></label>` : ""}
    ${b && !isOwner ? `<label class="check"><input type="checkbox" name="active" ${b.active ? "checked" : ""}> Ativo (desligado = perde o acesso na hora)</label>` : ""}
    <button class="btn block" type="submit">${b ? "Salvar" : so ? "Cadastrar recepção" : "Cadastrar barbeiro"}</button></form>`);
  const f = sh.querySelector("#tf");
  if (!so) bindHours(f);
  if (f.panel) f.panel.onchange = () => (sh.querySelector("#pperms").hidden = !f.panel.checked);
  if (f.phone) f.phone.oninput = () => (f.phone.value = U.maskPhone(f.phone.value));
  const acc = sh.querySelector("#acc");
  if (acc) acc.onclick = async () => {
    try { const r = await U.api("POST", `/admin/team/${b.id}/access`); U.accessSheet(r, b.name); }
    catch (e) { U.toast(e.message); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = so ? { name: f.name.value, salesOnly: true } : { name: f.name.value, hours: readHours(f) };
    if (f.panel) {
      if (f.panel.checked && !String(f.phone?.value || "").trim()) return U.toast("Para entrar no painel, coloque o celular.");
      body.panel = f.panel.checked;
      body.panelPerms = Object.fromEntries([...f.querySelectorAll("[data-pp]")].map((x) => [x.dataset.pp, x.checked]));
    }
    if (f.phone) body.phone = f.phone.value;
    if (f.order) body.order = f.order.value;
    if (f.active) body.active = f.active.checked;
    try {
      if (b) await U.api("PUT", `/admin/team/${b.id}`, body);
      else { const r = await U.api("POST", "/admin/team", body); if (so && !body.panel) { U.toast("Recepção cadastrada."); U.closeSheet(); return after(); } U.toast("Cadastrado. Agora mande o acesso."); await after(); return barberSheet(r.barber, after); }
      U.toast("Salvo."); U.closeSheet(); after();
    } catch (err) { U.toast(err.message); }
  };
}
function defaultHours() { const h = {}; for (let d = 0; d < 7; d++) h[d] = d === 0 ? null : { start: "09:00", end: "19:00", breakStart: "13:00", breakEnd: "14:00" }; return h; }

// ---------- etapas da química (mão na massa x pausa com o produto agindo) ----------
const STEP_TPL = [{ t: "mao", min: 40, label: "Corte e 1ª demão" }, { t: "pausa", min: 30 }, { t: "mao", min: 20, label: "2ª demão" }, { t: "pausa", min: 30 }, { t: "mao", min: 20, label: "Lavar e finalizar" }];
function stepsEditor(steps) {
  const tot = steps.reduce((a, x) => a + (+x.min || 0), 0);
  return `<div class="steps-ed">${steps.map((x, j) => `<div class="step-row ${x.t}" data-j="${j}" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0;padding:8px;border:1px solid var(--field-line);border-radius:10px;${x.t === "pausa" ? "background:repeating-linear-gradient(135deg,transparent 0 8px,rgba(127,127,127,.08) 8px 16px)" : ""}"><b style="min-width:18px">${j + 1}.</b>
      <select data-st="t" style="flex:1;min-width:0"><option value="mao" ${x.t === "mao" ? "selected" : ""}>✋ Mão na massa</option><option value="pausa" ${x.t === "pausa" ? "selected" : ""}>⏳ Pausa (livre)</option></select>
      <input data-st="min" type="number" min="5" max="240" step="5" value="${x.min}" style="width:70px" aria-label="minutos"><small>min</small>
      <input data-st="label" placeholder="${x.t === "mao" ? "ex.: 2ª demão" : "produto agindo"}" value="${U.esc(x.label || "")}" style="flex:1 1 100%;min-width:0;order:9">
      <button type="button" class="btn small ghost" data-sdel="${j}" aria-label="Tirar etapa" ${steps.length <= 1 ? "disabled" : ""}>✕</button></div>`).join("")}
    <div class="toolbar" style="margin:6px 0 0"><button type="button" class="btn small ghost" data-sadd="pausa">+ Pausa</button><button type="button" class="btn small ghost" data-sadd="mao">+ Mão na massa</button><span style="flex:1"></span><small>Total <b>${Math.floor(tot / 60) ? `${Math.floor(tot / 60)}h` : ""}${tot % 60 ? `${tot % 60}min` : ""}</b></small></div>
    <p class="hint" style="margin:4px 0 0">Na pausa o barbeiro fica livre e a agenda aceita outro cliente que caiba inteiro nela. Comece e termine com mão na massa.</p></div>`;
}
function readSteps(box) {
  return [...box.querySelectorAll(".step-row")].map((r) => ({ t: r.querySelector("[data-st=t]").value, min: +r.querySelector("[data-st=min]").value || 0, label: r.querySelector("[data-st=label]").value.trim() || undefined }));
}
/** Liga os botões do editor; onChange(novasEtapas) redesenha. */
function bindSteps(box, onChange) {
  box.querySelectorAll("[data-sdel]").forEach((b) => (b.onclick = () => { const l = readSteps(box); l.splice(+b.dataset.sdel, 1); onChange(l); }));
  box.querySelectorAll("[data-sadd]").forEach((b) => (b.onclick = () => { const l = readSteps(box); l.push({ t: b.dataset.sadd, min: b.dataset.sadd === "pausa" ? 30 : 20 }); onChange(l); }));
  box.querySelectorAll("[data-st=t],[data-st=min]").forEach((i) => (i.onchange = () => onChange(readSteps(box))));
}
/** Trechos ocupados (mão na massa) em minutos absolutos. */
function handsOnAbs(a) {
  const s0 = toMin(a.start);
  if (!a.steps) return [[s0, s0 + a.dur]];
  const out = []; let t = s0;
  for (const x of a.steps) { if (x.t === "mao") out.push([t, t + x.min]); t += x.min; }
  return out;
}
function stepsTimes(a) {
  let t = toMin(a.start);
  return (a.steps || []).map((x) => { const o = { ...x, from: toHHMM(t), to: toHHMM(t + x.min) }; t += x.min; return o; });
}
function stepsSheet(a, redraw, ownerMode) {
  let steps = a.steps ? a.steps.map((x) => ({ ...x })) : [{ t: "mao", min: a.dur }];
  const sh = U.openSheet("Etapas e tempos", `<div id="sbx"></div>`);
  const box = sh.querySelector("#sbx");
  const draw = () => {
    const tot = steps.reduce((x, y) => x + (+y.min || 0), 0);
    box.innerHTML = `<p class="note" style="margin-top:0">${U.esc(a.clientName)} · começa ${a.start}, termina <b>${toHHMM(toMin(a.start) + tot)}</b>. Põe ou tira demão e pausa, e muda o tempo de cada uma. Na pausa a agenda fica livre para outro cliente.</p>
      <div class="steps-box">${stepsEditor(steps)}</div>
      <button class="btn block" id="ssave" style="margin-top:12px">Salvar</button>`;
    bindSteps(box.querySelector(".steps-box"), (l) => { steps = l; draw(); });
    box.querySelector("#ssave").onclick = async (e) => {
      steps = readSteps(box.querySelector(".steps-box"));
      const btn = e.currentTarget; btn.disabled = true;
      try { const r = await U.api("POST", `/agenda/appts/${a.date}/${a.id}/steps`, { steps }); U.toast("Etapas salvas."); await redraw(); apptSheet(r.appt, redraw, { ownerMode }); }
      catch (err) { U.toast(err.message); btn.disabled = false; }
    };
  };
  draw();
}
const stepsText = (steps) => steps.map((x) => `${x.t === "mao" ? "✋" : "⏳"} ${x.label ? `${U.esc(x.label)} ` : ""}${x.min}min`).join(" · ");

// ---------- DONO: serviços e preços ----------
async function ownerServices(el) {
  clearInterval(S.timer); S.mount = null;
  const cfg = await U.api("GET", "/admin/agenda-settings");
  let list = cfg.services.map((s) => ({ ...s }));
  let media = (await U.api("GET", "/admin/media")).map;
  const plans = U.plans().filter((p) => !p.promo);
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Serviços e preços</h2>
      <p class="note" style="margin-top:0">O que você mudar aqui aparece na hora no app do cliente e do barbeiro. Não precisa publicar nada.</p>
      <div class="svc-list">${list.map((s, i) => `<div class="card svc-card" data-i="${i}">
        ${photoBox("svc", s.id, media[`svc-${s.id}`])}
        <div class="form">
          <label>Nome<input data-f="name" value="${U.esc(s.name)}"></label>
          <div class="three">
            <label>Duração (min)<input data-f="dur" type="number" min="5" max="600" step="5" value="${s.dur}" ${s.steps ? "readonly title=\"soma das etapas\"" : ""}></label>
            <label>Preço avulso (R$)<input data-f="price" inputmode="decimal" value="${reais(s.price)}"></label>
            <label>Preço assinante <span class="hint">vazio = igual</span><input data-f="priceSub" inputmode="decimal" value="${s.priceSub !== undefined ? reais(s.priceSub) : ""}"></label>
          </div>
          <div class="hint">Incluído no plano:</div>
          <div class="toolbar" style="margin:0">${plans.map((p) => `<label class="check"><input type="checkbox" data-plan="${p.id}" ${(s.plans || []).includes(p.id) ? "checked" : ""}> ${U.esc(p.name.replace("Plano ", ""))}</label>`).join("")}
            <label class="check"><input type="checkbox" data-f="extra" ${s.extra ? "checked" : ""}> É extra (oferecido junto)</label>
            <label class="check"><input type="checkbox" data-f="active" ${s.active !== false ? "checked" : ""}> Ativo</label></div>
          <label class="check"><input type="checkbox" data-f="haspause" ${s.steps ? "checked" : ""}> Tem pausa (química: luzes, nevou, descoloração…)</label>
          ${s.steps ? `<div class="steps-box" data-sb="${i}">${stepsEditor(s.steps)}</div>` : ""}
        </div></div>`).join("")}</div>
      <div class="toolbar"><button class="btn small ghost" id="add">+ Novo serviço</button><span style="flex:1"></span><button class="btn" id="save">Salvar serviços</button></div>`;
    bindPhotoBoxes(el, U.api, U.toast, (key, v) => { read(); if (v) media[key] = v; else delete media[key]; draw(); });
    el.querySelector("#add").onclick = () => { read(); list.push({ name: "", dur: 30, price: 0, plans: [], active: true }); draw(); };
    el.querySelectorAll("[data-f=haspause]").forEach((c) => (c.onchange = () => { read(); draw(); }));
    el.querySelectorAll("[data-sb]").forEach((box) => bindSteps(box, (l) => { read(); list[+box.dataset.sb].steps = l; list[+box.dataset.sb].dur = l.reduce((a, x) => a + x.min, 0); draw(); }));
    el.querySelector("#save").onclick = async () => {
      read();
      try { const r = await U.api("PUT", "/admin/agenda-settings", { services: list }); list = r.services.map((s) => ({ ...s })); U.toast("Serviços salvos."); draw(); }
      catch (e) { U.toast(e.message); }
    };
  };
  const read = () => {
    list = [...el.querySelectorAll(".svc-card")].map((c) => {
      const s = { ...list[+c.dataset.i] };
      const v = (k) => c.querySelector(`[data-f=${k}]`);
      s.name = v("name").value; s.dur = +v("dur").value; s.price = centavos(v("price").value || "0");
      const ps = v("priceSub").value.trim(); if (ps) s.priceSub = centavos(ps); else delete s.priceSub;
      s.plans = [...c.querySelectorAll("[data-plan]:checked")].map((i) => i.dataset.plan);
      s.extra = v("extra").checked; s.active = v("active").checked;
      const sb = c.querySelector("[data-sb]");
      if (!v("haspause").checked) delete s.steps;
      else { s.steps = sb ? readSteps(sb) : STEP_TPL.map((x) => ({ ...x })); s.dur = s.steps.reduce((a, x) => a + x.min, 0); }
      return s;
    });
  };
  draw();
}

// ---------- DONO: horário da barbearia e regras da agenda ----------
async function ownerShop(el) {
  clearInterval(S.timer); S.mount = null;
  const cfg = await U.api("GET", "/admin/agenda-settings");
  el.innerHTML = `<h2 class="page-h">Horário e regras da agenda</h2>
    <p class="note" style="margin-top:0">É o limite geral. O horário de cada barbeiro fica em Equipe.</p>
    <div class="card" id="shop">${hoursEditor(cfg.shop, { withBreak: false, shopMode: true })}</div>
    <h3 style="margin:18px 0 8px">Feriados e dias fechados</h3>
    <div class="card form" id="closed">
      <p class="note" style="margin:0">A barbearia fica fechada o dia inteiro para todos os barbeiros: o cliente vê "fechado" e não marca. A equipe ainda consegue encaixar, se precisar.</p>
      <div id="cdlist"></div>
      <div class="row" style="gap:8px;align-items:flex-end"><label style="flex:1">Dia<input id="cdd" type="date"></label><label style="flex:1">Motivo (opcional)<input id="cdw" maxlength="40" placeholder="Ex.: Natal"></label></div>
      <button type="button" class="btn ghost block" id="cdadd">+ Fechar este dia</button>
    </div>
    <h3 style="margin:18px 0 8px">Regras da agenda</h3>
    <div class="card form" id="rules">
      <label>Horários aparecem de quanto em quanto tempo<select name="slotMin">${[10, 15, 20, 30, 45, 60].map((n) => `<option value="${n}" ${cfg.slotMin === n ? "selected" : ""}>${n} minutos</option>`).join("")}</select></label>
      <label>App abre para o cliente agendar a partir de <span class="hint">vazio = já aberto. Antes dessa data o cliente só marca horários a partir dela, e o app não manda avisos automáticos.</span><input name="openFrom" type="date" value="${U.esc(cfg.openFrom || "")}"></label>
      <label>Cliente pode marcar com até quantos dias de antecedência<input name="bookAheadDays" type="number" min="1" max="120" value="${cfg.bookAheadDays}"></label>
      <label>Cancelar ou remarcar é livre até quantas horas antes<input name="cancelHours" type="number" min="0" max="48" value="${cfg.cancelHours}"></label>
      <label class="check"><input type="checkbox" name="barberEditsHours" ${cfg.barberEditsHours ? "checked" : ""}> Barbeiro pode ajustar o próprio horário (você recebe aviso)</label>
      <label class="check"><input type="checkbox" name="noShowSpendsWeek" ${cfg.noShowSpendsWeek ? "checked" : ""}> Assinante que falta sem cancelar perde o corte da semana</label>
      <label class="check"><input type="checkbox" name="fcOn" ${cfg.firstCut?.on ? "checked" : ""}> 1º corte de cliente novo com preço especial</label>
      <label>Preço do 1º corte (R$)<input name="fcPrice" inputmode="decimal" value="${((cfg.firstCut?.price ?? 2000) / 100).toFixed(2).replace(".", ",")}"></label>
      <p class="note" style="margin:0">Vale para cliente sem plano, cadastrado a partir de ${U.esc((cfg.firstCut?.since || "2026-12-15").split("-").reverse().join("/"))} e que ainda não foi atendido. Só o corte; barba e outros serviços ficam no preço normal. A comissão é sobre o que o cliente pagou.</p>
    </div>
    <h3 style="margin:18px 0 8px">Pagamento do avulso no app do cliente</h3>
    <div class="card form" id="pay">
      <label class="check"><input type="checkbox" name="pix" ${cfg.payOptions.pix ? "checked" : ""}> Pix antecipado (InfinitePay)</label>
      <label class="check"><input type="checkbox" name="cartao" ${cfg.payOptions.cartao ? "checked" : ""}> Cartão antecipado (InfinitePay)</label>
      <label class="check"><input type="checkbox" name="dinheiro" ${cfg.payOptions.dinheiro ? "checked" : ""}> Dinheiro na barbearia (com “precisa de troco?”)</label>
      <label>Tempo para pagar o Pix/cartão antes de soltar o horário (minutos)<input name="holdMinutes" type="number" min="5" max="60" value="${cfg.holdMinutes}"></label>
      <label class="check"><input type="checkbox" name="allowRefund" ${cfg.allowRefund ? "checked" : ""}> Quem pagou adiantado e cancelou a tempo pode pedir o dinheiro de volta (desligado = só crédito no app)</label>
      <label>Aviso que aparece antes de cancelar <span class="hint">{horas} vira o prazo</span><textarea name="cancelText" style="min-height:90px">${U.esc(cfg.cancelText)}</textarea></label>
    </div>
    <button class="btn block" id="save">Salvar</button>`;
  const shop = el.querySelector("#shop"), rules = el.querySelector("#rules");
  bindHours(shop);
  const closed = { ...(cfg.closedDays || {}) };
  const WDN = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const drawClosed = () => {
    const today = new Date().toISOString().slice(0, 10);
    const ds = Object.keys(closed).filter((d) => d >= today).sort();
    el.querySelector("#cdlist").innerHTML = ds.length ? ds.map((d) => `<div class="row" style="justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)"><span><b>${d.split("-").reverse().join("/")}</b> (${WDN[new Date(d + "T12:00:00Z").getUTCDay()]})${closed[d] ? ` · ${U.esc(closed[d])}` : ""}</span><button type="button" class="btn small ghost" data-cdx="${d}">Abrir de novo</button></div>`).join("") : `<p class="note" style="margin:6px 0">Nenhum dia fechado.</p>`;
    el.querySelectorAll("[data-cdx]").forEach((b) => (b.onclick = () => { delete closed[b.dataset.cdx]; drawClosed(); U.toast("Toque em Salvar para valer."); }));
  };
  drawClosed();
  el.querySelector("#cdadd").onclick = () => {
    const d = el.querySelector("#cdd").value; if (!d) return U.toast("Escolha o dia.");
    closed[d] = el.querySelector("#cdw").value.trim(); el.querySelector("#cdd").value = ""; el.querySelector("#cdw").value = ""; drawClosed(); U.toast("Toque em Salvar para valer.");
  };
  el.querySelector("#save").onclick = async () => {
    const q = (n) => rules.querySelector(`[name=${n}]`);
    try {
      const pq = (n) => el.querySelector(`#pay [name=${n}]`);
      const saved = await U.api("PUT", "/admin/agenda-settings", { closedDays: closed, shop: readHours(shop), slotMin: q("slotMin").value, bookAheadDays: q("bookAheadDays").value, openFrom: q("openFrom").value, cancelHours: q("cancelHours").value, barberEditsHours: q("barberEditsHours").checked,
        noShowSpendsWeek: q("noShowSpendsWeek").checked, firstCut: { on: q("fcOn").checked, price: Math.round((Number(String(q("fcPrice").value).replace(/\./g, "").replace(",", ".")) || 0) * 100) }, payOptions: { pix: pq("pix").checked, cartao: pq("cartao").checked, dinheiro: pq("dinheiro").checked }, holdMinutes: pq("holdMinutes").value, allowRefund: pq("allowRefund").checked, cancelText: pq("cancelText").value });
      if ((saved.onClosed || []).length) { const x = U.openSheet("Tem cliente marcado em dia fechado", `<p class="note">Avise e remarque pelo WhatsApp. Os horários continuam na agenda até você cancelar.</p>${saved.onClosed.map((a) => `<div>${a.date.split("-").reverse().join("/")} ${U.esc(a.start)} · <b>${U.esc(a.clientName)}</b> com ${U.esc(a.barberName)}</div>`).join("")}<button class="btn block" style="margin-top:12px" id="okc">Entendi</button>`); x.querySelector("#okc").onclick = () => U.closeSheet(); }
      else U.toast("Salvo.");
    } catch (e) { U.toast(e.message); }
  };
}

// Recado do dono (aberto pela notificação): ler e tocar "Li"
async function noticePage(shell, id) {
  let r;
  try { r = await U.api("GET", `/team-notice/${encodeURIComponent(id)}`); }
  catch (e) { U.$app.innerHTML = shell(`<div class="alert">${U.esc(e.message)}</div><a class="btn" href="/barbeiro" data-go>Ir para a agenda</a>`); return; }
  const n = r.notice, a = n.action || {};
  const draw = () => {
    U.$app.innerHTML = shell(`<section class="card"><div class="label">Recado da barbearia</div>
      <h2 style="margin:6px 0">${U.esc(n.title)}</h2><p style="white-space:pre-line;margin:0 0 14px">${U.esc(n.text)}</p>
      ${r.read ? `<div class="alert green" style="margin:0 0 10px">✓ Você marcou que leu.</div>` : `<button class="btn block" id="li">Li</button>`}
      ${a.type === "comissao" ? `<a class="btn ghost block" href="/barbeiro/comissao" data-go style="margin-top:8px">Ver minha comissão</a>` : a.type === "link" ? `<a class="btn ghost block" href="${U.esc(a.url)}" target="_blank" rel="noopener" style="margin-top:8px">Abrir o link</a>` : `<a class="btn ghost block" href="/barbeiro" data-go style="margin-top:8px">Ver minha agenda</a>`}
    </section>`);
    const li = document.getElementById("li");
    if (li) li.onclick = async () => { li.disabled = true; try { await U.api("POST", `/team-notice/${n.id}/read`); r.read = true; U.toast("Obrigado!"); draw(); } catch (e) { li.disabled = false; U.toast(e.message); } };
  };
  draw();
}

// ---------- DONO: permissões do barbeiro ----------
async function ownerPerms(el) {
  clearInterval(S.timer); S.mount = null;
  const [cfg, info] = await Promise.all([U.api("GET", "/admin/agenda-settings"), U.api("GET", "/agenda/info")]);
  const perms = { ...info.perms }; delete perms.fiadoAtend;
  let hours = !!cfg.barberEditsHours;
  const fiadoB = new Set(info.fiadoAtendBarbers || cfg.fiadoAtendBarbers || []);
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Permissões do barbeiro</h2>
      <p class="note" style="margin-top:0">O que o barbeiro pode fazer no app dele. Desligou aqui, o botão some no celular dele (e o app também recusa). Vale para todos os barbeiros. Você, como dono, continua podendo tudo.</p>
      <div class="card"><div class="form">
        ${Object.entries(info.permLabels).map(([k, v]) => `<label class="check"><input type="checkbox" data-p="${k}" ${perms[k] ? "checked" : ""}> ${U.esc(v)}</label>`).join("")}
        <label class="check"><input type="checkbox" id="ph" ${hours ? "checked" : ""}> Ajustar o próprio horário de trabalho (você recebe aviso)</label>
      </div></div>
      <div class="card"><div class="label">Pagar junto com o plano (atendimento)</div>
        <p class="note" style="margin:6px 0 8px">Quando o cliente diz que paga depois, quem fecha o horário pode mandar o valor para pagar junto com o plano (vai no Pix do dia 8). Por padrão só você pode. Marque os barbeiros que também podem.</p>
        <div class="form">${info.barbers.length ? info.barbers.map((b) => `<label class="check"><input type="checkbox" data-fb="${b.id}" ${fiadoB.has(b.id) ? "checked" : ""}> ${U.esc(b.name)}</label>`).join("") : `<p class="note">Nenhum barbeiro na equipe.</p>`}</div></div>
      <p class="note">Sempre bloqueado para o barbeiro: ver faturamento, comissão dos colegas, valores que cada cliente paga, mudar preços e serviços, mexer em planos e pagamentos.</p>
      <button class="btn block" id="psave">Salvar permissões</button>`;
    el.querySelectorAll("[data-p]").forEach((x) => (x.onchange = () => { perms[x.dataset.p] = x.checked; }));
    el.querySelector("#ph").onchange = (e) => { hours = e.target.checked; };
    el.querySelectorAll("[data-fb]").forEach((x) => (x.onchange = () => { x.checked ? fiadoB.add(x.dataset.fb) : fiadoB.delete(x.dataset.fb); }));
    el.querySelector("#psave").onclick = async () => {
      try { await U.api("PUT", "/admin/agenda-settings", { perms, barberEditsHours: hours, fiadoAtendBarbers: [...fiadoB] }); U.toast("Permissões salvas. O barbeiro vê a mudança ao abrir o app."); } catch (e) { U.toast(e.message); }
    };
  };
  draw();
}
