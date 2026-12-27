// App da Barbearia do Queiroz — PWA sem build (JS puro).
import { CODES, TEMPLATES, SETTINGS, MAX_TEXT, fill, exampleVars, defaults as messageDefaults } from "/messages.js?v=9";
import { initAgenda } from "/agenda.js?v=29";
import { initCliente } from "/cliente.js?v=24";
import { initDonoExtras } from "/dono-extras.js?v=19";
import { initBarbeiro } from "/barbeiro.js?v=16";
import { initDonoDinheiro } from "/dono-dinheiro.js?v=23";
import { initDonoAvisos } from "/dono-avisos.js?v=9";
import { initHistorico } from "/historico.js?v=2";

const $app = document.getElementById("app");
const $sheet = document.getElementById("sheet-root");
let CONFIG = { whatsapp: "5521964368195", agendaUrl: null, plans: [] };
// Logo do app: o dono pode trocar (Ajustes › Logo do app). Sem troca, usa a padrão.
const logoSrc = () => (CONFIG.logo?.v ? `/api/media/logo?v=${CONFIG.logo.v}` : "/img/logo.png");
const logoCls = () => (CONFIG.logo?.v && CONFIG.logo.mode !== "invert" ? ` class="${CONFIG.logo.mode === "same" ? "noinvert" : "logo-dark"}"` : "");

// ---------- utilidades ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const cycleLabel = (c) => { const [y, m] = c.split("-").map(Number); return `${MONTHS[m - 1]}/${y}`; };
const addMonths = (c, n) => { const [y, m] = c.split("-").map(Number); const i = y * 12 + m - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const wa = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
const METHOD = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro", outro: "Outro", credit_card: "Cartão" };

// ---------- modo claro / escuro ----------
const SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
const isDark = () => document.documentElement.dataset.theme === "dark";
function themeButton() {
  return `<button type="button" class="theme-btn" data-act="theme" aria-label="${isDark() ? "Mudar para modo claro" : "Mudar para modo escuro"}" title="${isDark() ? "Modo claro" : "Modo escuro"}">${isDark() ? SUN : MOON}</button>`;
}
function applyThemeColor() {
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = isDark() ? "#f6f5f2" : "#0b0b0b";
}
function toggleTheme() {
  const dark = !isDark();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  try { localStorage.setItem("tema", dark ? "escuro" : "claro"); } catch {}
  applyThemeColor();
  document.querySelectorAll("[data-act=theme]").forEach((b) => (b.outerHTML = themeButton()));
}
applyThemeColor();

function maskPhone(v) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : "";
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 3200);
}

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method, credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 410 && data.moved) showMoved(data.moved);
  if (!res.ok) { const e = new Error(data.error || "Algo deu errado. Tente de novo."); e.status = res.status; if (data.moved) e.moved = data.moved; throw e; }
  return data;
}

// Prévia fechada depois de publicar: manda todo mundo para o app novo
function showMoved(url) {
  const safe = /^https:\/\//.test(url) ? url : "/";
  document.getElementById("sheet-root").innerHTML = "";
  document.getElementById("app").innerHTML = `<section class="hero">
    <img src="${logoSrc()}"${logoCls()} alt="Barbearia do Queiroz">
    <h1>O app mudou de endereço</h1>
    <p class="sub">Esta era a versão de teste. Agora a Barbearia do Queiroz está no app novo: entre com o mesmo celular e o mesmo código. Seus pontos e seu plano já estão lá.</p>
    <div style="width:100%;max-width:360px"><a class="btn block" href="${esc(safe)}">Abrir o app novo</a>
    <p class="note" style="text-align:center;margin-top:10px">Depois de abrir, adicione o app novo à tela de início e apague este.</p></div></section>`;
}

function go(path, replace = false) {
  if (replace) history.replaceState({}, "", path); else history.pushState({}, "", path);
  render();
}
window.addEventListener("popstate", render);
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-go]");
  if (a) { e.preventDefault(); go(a.getAttribute("href")); }
});

const STATE_CHIP = {
  em_dia: ["ok", "Em dia"], sem_plano: ["off", "Sem plano"], a_vencer: ["neutral", "Vence dia 8"], vence_hoje: ["neutral", "Vence hoje"],
  atrasado: ["bad", "PIX ATRASADO"], pausado: ["bad", "Plano pausado"], inativo: ["off", "Inativo"],
};
const chip = (state) => { const [cls, txt] = STATE_CHIP[state] || ["neutral", state]; return `<span class="chip ${cls}">${esc(txt)}</span>`; };

function topBar(sub) {
  const base = location.pathname.startsWith("/barbeiro") ? "/barbeiro" : location.pathname.startsWith("/app") ? "/app" : "";
  const help = base ? `<a href="${base}/duvidas" data-go class="help-q" aria-label="Dúvidas" title="Dúvidas">?</a>` : "";
  return `<header class="top"><img src="${logoSrc()}"${logoCls()} alt=""><div class="t"><b>Barbearia do Queiroz</b><span>${esc(sub)}</span></div>${help}${themeButton()}<button data-act="logout">Sair</button></header>`;
}

// Dúvidas (perguntas frequentes) do cliente e do barbeiro; o dono edita em Ajustes › Dúvidas
async function faqPage(shell, target = $app) {
  let items = [];
  try { items = (await api("GET", "/faq")).items; } catch (e) { target.innerHTML = shell(`<div class="alert red">${esc(e.message)}</div>`); return; }
  target.innerHTML = shell(`<h2 style="margin:4px 0 12px">Dúvidas</h2>
    <div class="card faq">${items.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a).replace(/\n/g, "<br>")}</p></details>`).join("") || `<p class="note" style="margin:0">Nenhuma pergunta ainda.</p>`}</div>
    <p class="note">Não achou a resposta?</p>
    <a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, "Olá! Tenho uma dúvida sobre o app.")}">Falar no WhatsApp</a>
    <a class="btn ghost block" style="margin-top:10px" href="${homeFor(ME?.user?.role)}/codigo" data-go>🔒 Trocar meu código</a>`);
}

document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-act=theme]")) { toggleTheme(); return; }
  if (e.target.closest("[data-act=logout]")) { await api("POST", "/logout").catch(() => {}); go("/entrar", true); }
});

const homeFor = (role) => (role === "dono" ? "/painel" : role === "barbeiro" ? "/barbeiro" : "/app");
let ME = null;
const BB = initBarbeiro({ api, esc, brl, toast, openSheet: (...a) => openSheet(...a), closeSheet: () => closeSheet(), me: () => ME?.user || {} });
const HI = initHistorico({ api, esc, toast, openSheet: (...a) => openSheet(...a), closeSheet: () => closeSheet() });
const AG = initAgenda({
  hist: HI, faqPage: (sh) => faqPage(sh),
  sellPage: (...a) => BB.sellPage(...a), sellSheet: (...a) => BB.sellSheet(...a), commissionPage: (...a) => BB.commissionPage(...a), earnTable: (...a) => BB.earnTable(...a),
  api, esc, brl, toast, wa, maskPhone, openSheet: (...a) => openSheet(...a), closeSheet: () => closeSheet(), topBar: (s) => topBar(s),
  $app, me: () => ME?.user || {}, plans: () => CONFIG.plans, accessSheet: (r, n) => accessSheet(r, n),
});

const CL_UI = { faqPage: (sh) => faqPage(sh), api, esc, brl, toast, wa, go: (...a) => go(...a), shopWhatsapp: () => CONFIG.whatsapp, openSheet: (...a) => openSheet(...a), closeSheet: () => closeSheet(), topBar: (s) => topBar(s), $app };
const CL = initCliente(CL_UI);
const DD = initDonoDinheiro({ api, esc, brl, toast, wa, openSheet: (...a) => openSheet(...a), closeSheet: () => closeSheet() });
const DA = initDonoAvisos({ api, esc, brl, toast, wa });
const DX = initDonoExtras({ api, esc, brl, toast, wa, chip: (s) => chip(s), plans: () => CONFIG.plans, openClient: async (id) => { await loadOwner(); const c = OWNER.data.clients.find((x) => x.id === id); if (c) clientSheet(c); } });

// ---------- roteamento ----------
async function render() {
  const p = location.pathname;
  closeSheet();
  try {
    if (p.startsWith("/acesso/")) return renderAccess(decodeURIComponent(p.split("/")[2] || ""));
    if (p.startsWith("/indicacao/")) return renderIndicacao(decodeURIComponent(p.split("/")[2] || ""));
    if (p === "/entrar") return renderLogin();
    if (p === "/retorno") return renderReturn();
    let me;
    try { me = await api("GET", "/me"); } catch (e) { if (e.status === 401) return go("/entrar", true); throw e; }
    ME = me;
    if (me.user.role === "dono" && me.user.needsNewPin) return renderChangePin(me, true);
    if (/^\/(app|barbeiro|painel)\/codigo$/.test(p)) return renderChangePin(me);
    if (me.user.role === "dono") { if (!p.startsWith("/painel")) history.replaceState({}, "", "/painel"); return renderOwner(me); }
    if (me.user.role === "barbeiro") { if (!p.startsWith("/barbeiro")) history.replaceState({}, "", "/barbeiro"); return AG.renderBarber(me); }
    if (!p.startsWith("/app")) history.replaceState({}, "", "/app");
    if (me.needsFullName) return renderFullName(me.user);
    if (me.needsBirthDate) return renderBirth(me.user);
    if (me.needsTerms) return CL.termsGate(me, () => render());
    return renderClient(me);
  } catch (e) {
    if (e.moved) return showMoved(e.moved);
    $app.innerHTML = `<div class="wrap"><div class="alert red">${esc(e.message)}</div><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`;
  }
}

// ---------- entrar ----------
function renderLogin(errorMsg = "") {
  $app.innerHTML = `
  <section class="hero">${themeButton()}
    <img src="${logoSrc()}"${logoCls()} alt="Barbearia do Queiroz">
    <p class="kicker">Seja bem-vindo à</p>
    <h1>Barbearia do Queiroz</h1>
    <p class="sub">Seu plano, seus pagamentos e seus horários na palma da mão.</p>
    <form id="f" novalidate>
      ${errorMsg ? `<div class="err">${esc(errorMsg)}</div>` : ""}
      <label>Celular com DDD<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(21) 99999-9999" required></label>
      <label>Seu código<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" placeholder="4 números (dono: 6)" required></label>
      <button class="btn block" type="submit">Entrar</button>
      ${CONFIG.previewSetup ? `<a class="btn ghost block" href="${esc(CONFIG.previewSetup)}" data-go>Prévia: criar o acesso do dono</a>` : ""}
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <button class="link" type="button" id="help">Primeiro acesso?</button>
        <button class="link" type="button" id="forgot">Esqueci meu código</button>
      </div>
      <button class="btn ghost block" type="button" id="ownerforgot">Sou o dono: esqueci meu código</button>
    </form>
    <div class="help" id="helpbox" hidden>
      O acesso é liberado pela barbearia. Peça o seu link pelo WhatsApp: ele chega no seu celular e você cria o código na hora.
      <div style="margin-top:12px"><a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, "Olá! Quero o link de acesso ao app da Barbearia do Queiroz.")}">Pedir acesso no WhatsApp</a></div>
    </div>
  </section>`;
  const f = document.getElementById("f");
  f.phone.addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  document.getElementById("help").onclick = () => (document.getElementById("helpbox").hidden = false);
  document.getElementById("forgot").onclick = () => renderForgot(f.phone.value);
  document.getElementById("ownerforgot").onclick = () => renderOwnerRecover(f.phone.value);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    try {
      const r = await api("POST", "/login", { phone: f.phone.value, pin: f.pin.value });
      go(homeFor(r.role), true);
    } catch (err) { renderLogin(err.message); }
  };
}

// ---------- conferência mensal dos cartões ----------
// ---------- tarefas a concluir (dono e recepção) ----------
async function ownerTasks(el) {
  const [r] = await Promise.all([api("GET", "/admin/tasks"), loadOwner().catch(() => {})]);
  OWNER.tasks = r;
  const savedTasks = OWNER.tasks; OWNER.tasks = { open: [] }; // os avisos abaixo não repetem as tarefas
  const others = ownerAlerts(); OWNER.tasks = savedTasks;
  el.innerHTML = `<h2 class="page-h">Tarefas a concluir</h2>
    <p class="note" style="margin-top:0">O que precisa ser feito à mão (por você ou pela recepção). Quando terminar, toque em <b>Concluí</b>: fica registrado quem fez e quando.</p>
    <div class="card"><div class="label">A fazer (${r.open.length})</div>
      ${r.open.length ? `<ul class="history">${r.open.map((x) => `<li style="gap:10px"><div style="flex:1">${esc(x.text)}<small style="display:block">${fmtDate(x.at)}${x.byName ? ` · criada por ${esc(x.byName.split(" ")[0])}` : ""}</small></div>
        <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button type="button" class="btn small" data-tdone="${esc(x.id)}">Concluí</button>${x.kind === "manual" ? `<button type="button" class="btn small ghost" data-tdel="${esc(x.id)}">Apagar</button>` : ""}</span></li>`).join("")}</ul>` : `<p class="note" style="margin:0">Nenhuma tarefa agora. 👍</p>`}
      <form id="tnew" class="form" style="margin-top:10px"><label>Nova tarefa<input id="ttext" maxlength="300" placeholder="Ex.: ligar para o fornecedor de bebidas"></label><button class="btn small ghost" type="submit">Adicionar</button></form></div>
    ${others ? `<div class="label" style="margin:14px 0 6px">Também precisa de atenção</div>${others}` : ""}
    ${r.done.length ? `<details class="card"><summary style="cursor:pointer;font-weight:600">Concluídas (${r.done.length})</summary><ul class="history">${r.done.map((x) => `<li style="gap:10px"><div style="flex:1">${esc(x.text)}<small style="display:block;color:var(--green)">✓ ${esc((x.done.byName || "").split(" ")[0])} em ${fmtDate(x.done.at)}</small></div><button type="button" class="btn small ghost" data-tundo="${esc(x.id)}">Desfazer</button></li>`).join("")}</ul></details>` : ""}`;
  const act = async (fn) => { try { await fn(); await ownerTasks(el); } catch (e) { toast(e.message); } };
  el.querySelectorAll("[data-tdone]").forEach((b) => (b.onclick = () => act(() => api("POST", `/admin/tasks/${b.dataset.tdone}/done`, {}))));
  el.querySelectorAll("[data-tundo]").forEach((b) => (b.onclick = () => act(() => api("POST", `/admin/tasks/${b.dataset.tundo}/done`, { undo: true }))));
  el.querySelectorAll("[data-tdel]").forEach((b) => (b.onclick = () => act(() => api("DELETE", `/admin/tasks/${b.dataset.tdel}`))));
  el.querySelector("#tnew").onsubmit = (e) => { e.preventDefault(); const v = el.querySelector("#ttext").value.trim(); if (!v) return toast("Escreva a tarefa."); act(() => api("POST", "/admin/tasks", { text: v })); };
}

async function ownerCards(el) {
  const [r, ch] = await Promise.all([api("GET", "/admin/cartoes"), api("GET", "/admin/challenge").catch(() => null)]);
  const credits = (ch?.credits || []).filter((c) => c.card);
  const nFail = r.clients.filter((c) => c.failed).length;
  el.innerHTML = `<h2 class="page-h">Conferir cartões · ${esc(r.cycleLabel)}</h2>
    <p class="note" style="margin-top:0">A InfinitePay cobra o cartão no dia 8, mas não avisa o app. Todo dia ${r.day}, abra o app da InfinitePay (Planos e Assinaturas), confira <b>um por um</b> e marque o quadrado de quem pagou, ou toque em <b>Recusado</b> se o cartão não passou. A tarefa só fica concluída quando todos estiverem conferidos.</p>
    ${r.done ? `<div class="alert green">✓ Todos conferidos. Último por <b>${esc(r.done.byName)}</b> em ${fmtDate(r.done.at)}.</div>` : r.clients.length ? `<div class="alert">Faltam <b>${r.missing}</b> de ${r.clients.length} para conferir.</div>` : ""}
    <div class="card"><div class="label">${r.clients.length} clientes no cartão${nFail ? ` · ${nFail} recusado${nFail > 1 ? "s" : ""}` : ""}</div>
      ${r.clients.length ? `<ul class="history">${r.clients.map((c) => `<li style="gap:10px"><label class="check" style="margin:0;flex:1;align-items:flex-start"><input type="checkbox" data-ok="${c.id}" ${c.checked && !c.failed ? "checked" : ""} aria-label="Pago: ${esc(c.name)}">
          <div><b>${esc(c.name)}</b><small style="display:block">${esc(c.planName)} · ${esc(c.priceLabel)} · ${esc(c.phoneLabel || "")}${c.endsLabel ? ` · cancelado, vale até ${esc(c.endsLabel)}` : ""}</small>
          <small style="display:block;color:${c.checked ? (c.failed ? "var(--red)" : "var(--green)") : "var(--muted)"}">${c.checked ? `${c.failed ? "✗ Recusado" : "✓ Pago"} · ${esc((c.checked.byName || "").split(" ")[0])} ${fmtDate(c.checked.at)}` : "Falta conferir"}</small></div></label>
        <button type="button" class="chip ${c.failed ? "" : "off"}" data-fail="${c.id}" data-on="${c.failed ? 1 : 0}">Recusado</button></li>`).join("")}</ul>` : `<p class="note" style="margin:0">Nenhum cliente de plano no cartão.</p>`}</div>
    <div class="card"><div class="label">Descontos a dar no cartão (${credits.length})</div>
      ${credits.length ? `<p class="note" style="margin-top:0">Cliente do cartão que ganhou desconto por indicação. O cartão cobra o valor cheio: devolva o desconto (Pix ou estorno parcial na InfinitePay) e toque em Já dei.</p><ul class="history">${credits.map((c) => `<li><div><b>${esc(c.name)}</b></div><span style="display:flex;gap:6px;align-items:center"><b>${brl(c.amount)}</b><button class="btn small ghost" data-cr="${c.uid}">Já dei</button></span></li>`).join("")}</ul>` : `<p class="note" style="margin:0">Nenhum desconto para dar agora.</p>`}</div>
    ${ME?.user?.recep ? "" : `<div class="card" style="margin-top:14px"><label>Dia da tarefa no mês<input id="ccday" type="number" min="1" max="28" value="${r.day}"></label><button class="btn small ghost" id="ccsave" type="button">Salvar dia</button>
      <p class="note" style="margin:6px 0 0">A tarefa aparece no Início a partir desse dia, para você e para a recepção (se liberada), até todos os clientes estarem conferidos.</p></div>`}`;
  const setSt = async (id, bd) => { try { await api("POST", `/admin/cartoes/${id}/status`, bd); OWNER.cards = null; await ownerCards(el); } catch (e) { toast(e.message); } };
  el.querySelectorAll("[data-ok]").forEach((c) => (c.onchange = () => setSt(c.dataset.ok, c.checked ? { failed: false } : { failed: false, checked: false })));
  el.querySelectorAll("[data-fail]").forEach((b) => (b.onclick = () => setSt(b.dataset.fail, b.dataset.on === "1" ? { failed: false, checked: false } : { failed: true })));
  el.querySelectorAll("[data-cr]").forEach((b) => (b.onclick = async () => { try { await api("POST", `/admin/challenge/credit/${b.dataset.cr}`, {}); toast("Marcado como dado."); await ownerCards(el); } catch (e) { toast(e.message); } }));
  const sv = el.querySelector("#ccsave"); if (sv) sv.onclick = async () => { try { await api("PUT", "/admin/cartoes/settings", { day: el.querySelector("#ccday").value }); toast("Salvo."); await ownerCards(el); } catch (e) { toast(e.message); } };
}

// ---------- trocar meu código ----------
function renderChangePin(me, forced = false, err = "") {
  const dono = me.user.role === "dono", n = dono ? 6 : 4, nl = dono ? "4 ou 6" : "4";
  const back = homeFor(me.user.role);
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <h1>${forced ? `Crie seu novo código de ${n} números` : "Trocar meu código"}</h1>
    <p class="sub">${forced ? "Para mais segurança, o código do dono agora tem 6 números. Digite o código que você usa hoje e crie o novo." : `Digite o código atual e escolha um novo de ${nl} números.`} Não mande seu código para ninguém, nem por WhatsApp.</p>
    <form id="f" novalidate>${err ? `<div class="err">${esc(err)}</div>` : ""}
      <label>Código atual<input name="cur" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" required></label>
      <label>Novo código (${nl} números)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${n}" autocomplete="new-password" required></label>
      <label>Repita o novo código<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${n}" autocomplete="new-password" required></label>
      <button class="btn block" type="submit">Salvar novo código</button>
      ${forced ? `<button class="link" type="button" data-act="logout" style="text-align:center">Sair</button>` : `<a class="link" style="text-align:center" href="${back}" data-go>Voltar</a>`}
    </form>
    ${dono && !forced ? `<div class="card" style="margin-top:16px;text-align:left"><b>Não lembra o código atual?</b>
      <p class="sub" style="margin:6px 0 10px">Gere códigos de recuperação novos aqui. Depois, em qualquer aparelho, toque em "Sou o dono: esqueci meu código" e use um deles para criar um código novo. Os códigos antigos deixam de valer.</p>
      <button class="btn block ghost" type="button" id="newrc2">Gerar novos códigos de recuperação</button></div>` : ""}
    </section>`;
  const nrc2 = document.getElementById("newrc2");
  if (nrc2) nrc2.onclick = async () => {
    if (nrc2.dataset.confirm !== "1") { nrc2.dataset.confirm = "1"; nrc2.textContent = "Toque de novo para confirmar"; return; }
    try { const r = await api("POST", "/admin/recovery-codes"); showRecoveryCodes(r.recoveryCodes, () => go(back, true)); } catch (er) { toast(er.message); }
  };
  const f = document.getElementById("f");
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!(dono ? /^(\d{4}|\d{6})$/ : /^\d{4}$/).test(f.pin.value)) return renderChangePin(me, forced, `O novo código precisa ter ${nl} números.`);
    if (f.pin.value !== f.pin2.value) return renderChangePin(me, forced, "Os dois códigos novos não são iguais.");
    try {
      await api("POST", "/me/pin", { current: f.cur.value, pin: f.pin.value });
      toast("Pronto! Código novo salvo.");
      go(back, true);
    } catch (er) { renderChangePin(me, forced, er.message); }
  };
}

// ---------- esqueci meu código ----------
function renderForgot(phone = "", err = "") {
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <h1>Esqueci meu código</h1>
    <p class="sub">Informe seu celular. A barbearia recebe o pedido e manda um link novo pelo WhatsApp para você criar outro código.</p>
    <form id="f" novalidate>${err ? `<div class="err">${esc(err)}</div>` : ""}
      <label>Celular com DDD<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(21) 99999-9999" value="${esc(phone)}" required></label>
      <button class="btn block" type="submit">Pedir código novo</button>
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <a class="link" href="/entrar" data-go>Voltar</a>
        <button class="link" type="button" id="owner">Sou o dono</button>
      </div>
    </form></section>`;
  const f = document.getElementById("f");
  f.phone.addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  document.getElementById("owner").onclick = () => renderOwnerRecover(f.phone.value);
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("POST", "/forgot", { phone: f.phone.value });
      const msg = `Olá! Esqueci meu código do app da Barbearia do Queiroz. Meu celular é ${f.phone.value}. Pode me mandar um link novo?`;
      $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
        <h1>Pedido enviado</h1>
        <p class="sub">Se esse celular tiver cadastro, o pedido já aparece no painel da barbearia. Para ser mais rápido, avise também pelo WhatsApp:</p>
        <div style="width:100%;max-width:360px;display:grid;gap:10px">
          <a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, msg)}">Avisar no WhatsApp</a>
          <a class="link" style="text-align:center" href="/entrar" data-go>Voltar para entrar</a></div></section>`;
    } catch (er) { renderForgot(f.phone.value, er.message); }
  };
}

function renderOwnerRecover(phone = "", err = "") {
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <h1>Recuperar acesso do dono</h1>
    <p class="sub">Use um dos códigos de recuperação que você guardou quando criou o acesso. Cada um vale uma vez.</p>
    <form id="f" novalidate>${err ? `<div class="err">${esc(err)}</div>` : ""}
      <label>Seu celular<input name="phone" type="tel" inputmode="tel" placeholder="(21) 99999-9999" value="${esc(phone)}" required></label>
      <label>Código de recuperação<input name="code" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="9" placeholder="8 letras e números da sua lista" required></label>
      <p class="note" style="margin:-4px 0 0">Use um dos 6 códigos que apareceram quando você criou o acesso de dono <b>neste app</b>. O app oficial e a prévia têm códigos diferentes.</p>
      <label>Novo código (4 ou 6 números)<input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
      <label>Repita o novo código<input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" required></label>
      <button class="btn block" type="submit">Salvar e entrar</button>
      <a class="link" style="text-align:center" href="/entrar" data-go>Voltar</a>
    </form></section>`;
  const f = document.getElementById("f");
  f.phone.addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  // Código de recuperação: maiúsculas e traço automático (ABCD-EFGH). Com ou sem traço, o app aceita.
  f.code.addEventListener("input", (e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); e.target.value = v.length > 4 ? `${v.slice(0, 4)}-${v.slice(4)}` : v; });
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.code.value.replace(/[^A-Z0-9]/gi, "").length !== 8) return renderOwnerRecover(f.phone.value, "O código de recuperação tem 8 letras e números, com um traço no meio.");
    if (f.code.value.toUpperCase().replace(/[^A-Z0-9]/g, "") === "ABCDEF23") return renderOwnerRecover(f.phone.value, "ABCD-EF23 era só um exemplo. Digite um dos códigos da sua lista.");
    if (!/^(\d{4}|\d{6})$/.test(f.pin.value)) return renderOwnerRecover(f.phone.value, "O código do dono precisa ter 4 ou 6 números.");
    if (f.pin.value !== f.pin2.value) return renderOwnerRecover(f.phone.value, "Os dois códigos não são iguais.");
    const btn = f.querySelector("button[type=submit]"); if (btn.disabled) return; btn.disabled = true; btn.textContent = "Conferindo…"; // evita gastar tentativas com toques repetidos
    try {
      const r = await api("POST", "/forgot/owner", { phone: f.phone.value, code: f.code.value, pin: f.pin.value });
      toast(r.recoveryLeft <= 2 ? `Pronto! Restam ${r.recoveryLeft} códigos de recuperação. Gere novos no painel.` : "Pronto! Código novo salvo.");
      go("/painel", true);
    } catch (er) { renderOwnerRecover(f.phone.value, er.message); }
  };
}

function showRecoveryCodes(codes, after) {
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <h1>Guarde estes códigos</h1>
    <p class="sub">Se um dia você esquecer o seu código, entre com um destes. Cada um vale uma vez. Tire um print ou anote num lugar seguro. Eles não aparecem de novo.</p>
    <div class="help" style="font-family:ui-monospace,Menlo,monospace;font-size:20px;letter-spacing:.08em;display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:center">${codes.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
    <div style="width:100%;max-width:360px;display:grid;gap:10px;margin-top:16px">
      <button class="btn block" id="copy" type="button">Copiar códigos</button>
      <button class="link" id="done" type="button">Já guardei, continuar</button></div></section>`;
  document.getElementById("copy").onclick = async () => { try { await navigator.clipboard.writeText(codes.join("\n")); toast("Copiado."); } catch { toast("Não deu para copiar. Tire um print."); } };
  document.getElementById("done").onclick = after;
}

function maskDate(v) {
  const d = v.replace(/\D/g, "").slice(0, 8);
  return d.length <= 2 ? d : d.length <= 4 ? `${d.slice(0, 2)}/${d.slice(2)}` : `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}
const BIRTH_FIELD = `<label>Data de nascimento<input name="birth" type="text" inputmode="numeric" autocomplete="bday" placeholder="dd/mm/aaaa" maxlength="10" required></label>`;

// ---------- completar cadastro (obrigatório) ----------
function renderFullName(user, err = "") {
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <p class="kicker">Seja bem-vindo à</p><h1>Barbearia do Queiroz</h1>
    <p class="sub">Oi, ${esc(user.name.split(" ")[0])}! Para liberar o app, precisamos do seu nome completo (nome e sobrenome).</p>
    <form id="f" novalidate>${err ? `<div class="err">${esc(err)}</div>` : ""}
      <label>Nome completo<input name="name" autocomplete="name" autocapitalize="words" value="${esc(user.name.split(" ").length > 1 ? user.name : "")}" placeholder="Ex.: João da Silva Souza" required></label>
      <button class="btn block" type="submit">Continuar</button></form></section>`;
  const f = document.getElementById("f");
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", "/me/fullname", { name: f.name.value }); render(); }
    catch (er) { renderFullName(user, er.message); }
  };
}

function renderBirth(user, err = "") {
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <p class="kicker">Seja bem-vindo à</p><h1>Barbearia do Queiroz</h1>
    <p class="sub">${esc(user.name.split(" ")[0])}, falta só um dado para liberar o seu acesso ao app.</p>
    <form id="f" novalidate>${err ? `<div class="err">${esc(err)}</div>` : ""}${BIRTH_FIELD}
      <button class="btn block" type="submit">Liberar meu acesso</button></form></section>`;
  const f = document.getElementById("f");
  f.birth.addEventListener("input", (e) => (e.target.value = maskDate(e.target.value)));
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", "/me/birthdate", { birthDate: f.birth.value }); render(); }
    catch (er) { renderBirth(user, er.message); }
  };
}

const DAYS_TXT = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
function daysTxt(days) { const d = [...(days || [])].sort(); const run = d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1); return run ? `de ${DAYS_TXT[d[0]]} a ${DAYS_TXT[d.at(-1)]}` : d.map((x) => DAYS_TXT[x]).join(", ").replace(/, ([^,]*)$/, " e $1"); }
// ---------- Plano de dias (ex.: seg a qua, mais barato, para cliente novo) ----------
async function ownerPlanDays(el) {
  let c; try { c = await api("GET", "/admin/plano-dias"); } catch (e) { el.innerHTML = `<div class="alert red">${esc(e.message)}</div>`; return; }
  const money = (v) => (v / 100).toFixed(2).replace(".", ",");
  el.innerHTML = `<h2 class="page-h">Plano de dias (cliente novo)</h2>
    <p class="note">Um plano mais barato que só vale em alguns dias da semana. Cobre o mesmo que o Plano Corte ou o Plano Completo. Em outro dia, o corte sai pelo preço avulso, e o app avisa antes de confirmar.</p>
    <form class="form card" id="pdf">
      <label class="check"><input type="checkbox" name="enabled" ${c.enabled ? "checked" : ""}> <b>Plano ligado</b> (aparece para os clientes)</label>
      <div class="label" style="margin-top:6px">Dias em que o plano vale</div>
      <div class="toolbar" style="margin:0">${DAYS_TXT.map((d, i) => `<label class="check"><input type="checkbox" name="d${i}" ${c.days.includes(i) ? "checked" : ""}> ${d.slice(0, 3)}</label>`).join("")}</div>
      <div class="two">
        <label>Plano Corte (R$)<input name="corte" inputmode="decimal" value="${money(c.corte)}"></label>
        <label>Plano Completo (R$)<input name="completo" inputmode="decimal" value="${money(c.completo)}"></label>
      </div>
      <label class="check"><input type="checkbox" name="newOnly" ${c.newOnly ? "checked" : ""}> Mostrar só para cliente novo (quem nunca teve plano nem cortou aqui)</label>
      <p class="note" style="margin:0">Você sempre pode colocar qualquer cliente nesse plano pela ficha dele, mesmo quem já é cliente. A comissão segue a regra do plano (valor ÷ 4, ou ÷ 5 no mês em que ele vier 5 vezes).</p>
      <button class="btn block" type="submit">Salvar</button>
    </form>`;
  const f = el.querySelector("#pdf");
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("PUT", "/admin/plano-dias", { enabled: f.enabled.checked, newOnly: f.newOnly.checked, corte: f.corte.value, completo: f.completo.value, days: DAYS_TXT.map((_, i) => i).filter((i) => f[`d${i}`].checked) });
      toast("Salvo."); setTimeout(() => location.reload(), 600);
    } catch (err) { toast(err.message); }
  };
}

// ---------- primeiro acesso ----------
// Link de indicação: o amigo pede para assinar e vira um pedido para o dono, já com quem indicou.
async function renderIndicacao(code) {
  let info; try { info = await api("GET", `/indicacao/${encodeURIComponent(code)}`); } catch { info = { ok: false }; }
  const plans = (CONFIG.plans || []).filter((p) => p.price && (!p.promo || p.offered));
  const draw = (err = "", done = false) => {
    $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
      <h1>${info.ok ? (info.firstCutPrice != null ? `🎁 ${esc(info.name)} deu um presente para você` : `${esc(info.name)} te indicou!`) : "Clube da Barbearia do Queiroz"}</h1>
      <p class="sub">${done ? (done === "corte" ? "Pronto! A barbearia vai chamar você no WhatsApp para marcar seu horário." : "Pronto! A barbearia vai chamar você no WhatsApp para fechar seu plano.") : info.firstCutPrice != null ? `<span style="display:block;font-size:26px;font-weight:800;color:var(--head-ink);margin:6px 0">1º corte ${info.firstCutFull ? `de <s style="opacity:.6">${brl(info.firstCutFull)}</s> ` : ""}por ${brl(info.firstCutPrice)}</span>É um desconto: você paga só ${brl(info.firstCutPrice)} no dia do corte. Depois, se quiser cortar toda semana, assine o clube.` : "Assine o clube e corte toda semana pagando um valor fixo por mês."}</p>
      <div style="width:100%;max-width:360px;display:grid;gap:10px">
      ${done ? `<a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, done === "corte" ? `Olá! Quero marcar um corte. Fui indicado pelo código ${code}.` : `Olá! Quero assinar o clube. Fui indicado pelo código ${code}.`)}">Falar agora no WhatsApp</a>`
        : `        ${info.ok ? `<form id="lf" style="text-align:left">
          <label>Nome completo<input name="name" autocomplete="name" required></label>
          <label>Celular com DDD<input name="phone" type="tel" inputmode="tel" placeholder="(21) 99999-9999" required></label>
          ${err ? `<div class="err">${esc(err)}</div>` : ""}
          <button class="btn block" type="submit" data-k="corte">${info.firstCutPrice != null ? `Quero meu presente: 1º corte por ${brl(info.firstCutPrice)}` : "Quero marcar um corte"}</button>
          <button class="btn block" type="submit" data-k="plano" style="background:transparent;color:var(--head-ink)">Quero assinar o plano</button>
          <p style="margin:0;font-size:13px;color:var(--head-muted);text-align:center">A barbearia chama você no WhatsApp para confirmar. Nada é cobrado agora.</p></form>` + `${plans.length ? `<div class="help" style="display:grid;gap:6px"><div style="font-size:13px">Planos do clube (corte toda semana)</div>${plans.map((p) => `<div style="display:flex;justify-content:space-between"><span>${esc(p.name)}</span><b>${brl(p.price)}/mês</b></div>`).join("")}</div>` : ""}`
        : `<div class="help">Este link de indicação não vale mais. Chame a barbearia no WhatsApp.</div><a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, "Olá! Quero saber do clube.")}">Chamar no WhatsApp</a>`}`}
      </div></section>`;
    const f = $app.querySelector("#lf"); if (!f) return;
    f.phone.oninput = () => { const d = f.phone.value.replace(/\D/g, "").slice(0, 11); f.phone.value = d.length > 7 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d; };
    f.onsubmit = async (e) => {
      e.preventDefault(); const name = f.name.value, phone = f.phone.value; const kind = e.submitter?.dataset.k || "plano";
      try { await api("POST", "/indicacao", { code, name, phone, kind }); draw("", kind); } catch (x) { draw(x.message); const g = $app.querySelector("#lf"); if (g) { g.name.value = name; g.phone.value = phone; } }
    };
  };
  draw();
}

async function renderAccess(token) {
  let info;
  try { info = await api("GET", `/access/${encodeURIComponent(token)}`); } catch { info = { valid: false }; }
  if (!info.valid) {
    $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt=""><h1>Link expirado</h1>
      <p class="sub">Este link já foi usado ou passou da validade.</p>
      <div style="width:100%;max-width:360px;display:grid;gap:10px">
        <a class="btn block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, "Olá! Meu link de acesso ao app expirou, pode me mandar outro?")}">Pedir outro no WhatsApp</a>
        <a class="link" style="text-align:center" href="/entrar" data-go>Já tenho código, quero entrar</a></div></section>`;
    return;
  }
  const draw = (err = "") => {
    $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
      <h1>${info.setup ? "Acesso do dono" : `Olá, ${esc(info.name)}!`}</h1>
      <p class="sub">${info.setup ? "Cadastre seu nome, celular e um código." : info.needsBirthDate ? "Crie um código de 4 números e informe sua data de nascimento para liberar o app." : "Crie um código de 4 números para entrar no app."}</p>
      <form id="f" novalidate>
        ${err ? `<div class="err">${esc(err)}</div>` : ""}
        ${info.setup ? `<label>Seu nome<input name="name" autocomplete="name" required></label>
        <label>Seu celular com DDD<input name="phone" type="tel" inputmode="tel" placeholder="(21) 99999-9999" required></label>` : ""}
        <label>Código (${info.setup ? 6 : 4} números)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${info.setup ? 6 : 4}" autocomplete="new-password" required></label>
        <label>Repita o código<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="${info.setup ? 6 : 4}" autocomplete="new-password" required></label>
        ${info.needsBirthDate ? BIRTH_FIELD : ""}
        ${info.termsVersion ? `<label class="check" style="color:var(--head-soft)"><input type="checkbox" name="terms"> <span>Li e aceito os <a href="#" id="seeterms">Termos de Uso e a Política de Privacidade</a></span></label>` : ""}
        <button class="btn block" type="submit">Salvar e entrar</button>
      </form></section>`;
    const f = document.getElementById("f");
    if (f.phone) f.phone.addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
    if (f.birth) f.birth.addEventListener("input", (e) => (e.target.value = maskDate(e.target.value)));
    const st = document.getElementById("seeterms"); if (st) st.onclick = (e) => { e.preventDefault(); CL.showTermsSheet(); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const need = info.setup ? 6 : 4;
      if (!new RegExp(`^\\d{${need}}$`).test(f.pin.value)) return draw(`O código precisa ter ${need} números.`);
      if (f.pin.value !== f.pin2.value) return draw("Os dois códigos não são iguais.");
      if (f.birth && !/^\d{2}\/\d{2}\/\d{4}$/.test(f.birth.value)) return draw("Informe a data de nascimento (dd/mm/aaaa).");
      if (f.terms && !f.terms.checked) return draw("Para usar o app, aceite os Termos de Uso e a Política de Privacidade.");
      try {
        const r = await api("POST", `/access/${encodeURIComponent(token)}`, { pin: f.pin.value, name: f.name?.value, phone: f.phone?.value, birthDate: f.birth?.value, acceptTerms: !!f.terms?.checked });
        toast("Pronto! Guarde seu código.");
        if (r.recoveryCodes) return showRecoveryCodes(r.recoveryCodes, () => go("/painel", true));
        go(homeFor(r.role), true);
      } catch (err) { draw(err.message); }
    };
  };
  draw();
}

// ---------- cliente ----------
function renderClient(me) {
  const { user: u, status: s, payments } = me;
  const tab = location.pathname.split("/")[2] || "";
  const home = () => {
    if (s.state === "sem_plano") {
      const fi = me.fiado && (me.fiado.enabled || me.fiado.balance) ? `<div class="card"><div class="label">Minha conta na barbearia</div>
      <div class="row"><span>Para pagar junto com o plano</span><b>${brl(me.fiado.balance)}</b></div><div class="row"><span>Limite</span><span>${brl(me.fiado.limit)}</span></div>
      ${(me.fiado.items || []).map((i) => `<div class="row"><span>${esc(i.date.slice(8) + "/" + i.date.slice(5, 7))} · ${esc(i.what)}</span><span>${brl(i.total)}</span></div>`).join("")}
      <p class="note">${isCard ? "Como seu plano é no cartão, esse valor é pago à parte, na barbearia." : "Esse valor vai junto no Pix do plano do dia 8."}</p></div>` : "";
    return `<div class="welcome"><span>Bem-vindo à Barbearia do Queiroz</span><h1>Olá, ${esc(u.name.split(" ")[0])}!</h1></div>
      <div class="card"><div class="label">Clube de assinatura</div><h2 style="margin-top:4px">Corte o mês todo por um valor fixo</h2>
      ${CONFIG.plans.filter((p) => !p.promo || (p.offered && (!p.newOnly || me.isNewClient))).map((p) => `<div class="row"><span>${esc(p.name)}${p.promo ? `<br><small class="muted">vale só ${esc(daysTxt(p.days))}${p.newOnly ? ", para cliente novo" : ""}</small>` : ""}</span><span>${brl(p.price)} / mês</span></div>`).join("")}
      <p class="note">Fale com a barbearia para entrar no clube.</p>
      <a class="btn ghost block" target="_blank" rel="noopener" href="${wa(CONFIG.whatsapp, "Olá! Quero saber mais sobre o clube de assinatura.")}">Quero assinar</a></div>`;
    }
    const isCard = u.method === "cartao";
    const red = ["atrasado", "pausado"].includes(s.state);
    const deps = me.dependents || [];
    const payBtn = me.payTotal
      ? `<button class="btn block" data-act="pay">Pagar plano · ${brl(me.payTotal)}${s.payCycle ? ` (${esc(s.payCycleLabel)})` : ""}</button>${me.payTotal !== (s.payCycle ? u.price : 0) ? `<p class="note">Inclui ${[deps.some((d) => d.payCycle) ? "a mensalidade dos seus dependentes" : "", (me.paidTogether || []).some((x) => x.payCycle) ? `a mensalidade de ${(me.paidTogether || []).filter((x) => x.payCycle).map((x) => x.name.split(" ")[0]).join(", ")}` : "", me.fiado?.balance ? `o que ficou para pagar junto com o plano (${brl(me.fiado.balance)})` : "", me.payDiscount ? `${brl(me.payDiscount)} de desconto por indicação` : ""].filter(Boolean).join(" e ")}.</p>` : ""}
         <p class="note">Abre o pagamento seguro da InfinitePay (Pix ou cartão). A confirmação chega sozinha no app.</p>`
      : "";
    const fi = me.fiado && (me.fiado.enabled || me.fiado.balance) ? `<div class="card"><div class="label">Minha conta na barbearia</div>
      <div class="row"><span>Para pagar junto com o plano</span><b>${brl(me.fiado.balance)}</b></div><div class="row"><span>Limite</span><span>${brl(me.fiado.limit)}</span></div>
      ${(me.fiado.items || []).map((i) => `<div class="row"><span>${esc(i.date.slice(8) + "/" + i.date.slice(5, 7))} · ${esc(i.what)}</span><span>${brl(i.total)}</span></div>`).join("")}
      <p class="note">${isCard ? "Como seu plano é no cartão, esse valor é pago à parte, na barbearia." : "Esse valor vai junto no Pix do plano do dia 8."}</p></div>` : "";
    return `<div class="welcome"><span>Bem-vindo à Barbearia do Queiroz</span><h1>Olá, ${esc(u.name.split(" ")[0])}!</h1></div>
    ${s.warn ? `<div class="alert ${red ? "red" : ""}">${esc(s.warn)}</div>` : ""}
    <div class="card">
      <div class="plan-head"><div><div class="label">Seu plano</div><h2 style="margin-top:4px">${esc(u.planName)}</h2></div>${chip(s.state)}</div>
      <div class="price">${u.courtesy ? "Cortesia da casa" : `${brl(u.price)} <small>/ mês</small>`}</div>
      ${(() => { const pp = CONFIG.plans.find((p) => p.id === u.plan); return pp?.promo ? `<p class="note" style="margin:0">Seu plano vale ${esc(daysTxt(pp.days))}. Em outro dia, o corte sai pelo preço avulso.</p>` : ""; })()}
      ${me.planUsage ? (() => { const pu = me.planUsage;
        if (pu.per === "mes") return `<div class="row"><span>Cortes deste mês do plano</span><b>${Math.min(pu.used, pu.n)} de ${pu.n} usado${pu.n === 1 ? "" : "s"}</b></div>${pu.used < pu.n && pu.weekUsed ? `<p class="note" style="margin:0">O desta semana já foi usado. O próximo pelo plano é na semana que vem.</p>` : ""}`;
        if (pu.n > 1) return `<div class="row"><span>Cortes desta semana</span><b>${Math.min(pu.used, pu.n)} de ${pu.n} usados</b></div>`;
        return `<div class="row"><span>Corte desta semana</span><b>${pu.used ? "já usado" : "disponível ✓"}</b></div>${pu.used ? `<p class="note" style="margin:0">O próximo pelo plano é na semana que vem. Se quiser vir antes, sai pelo preço avulso.</p>` : ""}`;
      })() : ""}
      <div class="row"><span>Forma de pagamento</span><span>${isCard ? "Cartão (automático)" : "Pix"}</span></div>
      <div class="row"><span>${s.payCycle ? "Vencimento" : "Próximo vencimento"}</span><span>${esc(s.nextDueLabel || "")}</span></div>
      ${me.payerName ? `<p class="note">Seu plano é pago junto com o de ${esc(me.payerName)}.</p>` : isCard && !s.payCycle ? `<p class="note">A mensalidade é cobrada no seu cartão todo dia 8 pela InfinitePay.</p>` : ""}
      ${(me.paidTogether || []).map((x) => `<div class="row"><span>${esc(x.name.split(" ")[0])} · pago junto com o seu</span><span>${brl(x.price)} ${chip(x.state)}</span></div>`).join("")}
      ${deps.filter((d) => d.plan !== "nenhum").map((d) => `<div class="row"><span>${esc(d.name.split(" ")[0])} · ${esc(d.planName)}</span><span>${brl(d.price)} ${chip(d.state)}</span></div>`).join("")}
      ${s.state === "pausado" ? `<p class="note">Com o plano pausado, você ainda pode agendar pagando o preço avulso.</p>` : ""}
      ${payBtn ? `<div class="stack" style="margin-top:12px">${payBtn}</div>` : ""}
      ${u.plan && u.plan !== "nenhum" ? (u.planEndsAfter
        ? `<div class="alert" style="margin:12px 0 0">Você cancelou o plano. Ele vale até <b>${esc(u.planEndsLabel)}</b> e depois os cortes são avulsos. <button type="button" class="link" data-act="planundo" style="padding:0">Quero continuar no plano</button></div>`
        : `<button type="button" class="link-btn" data-act="plancancel">Cancelar meu plano</button>`) : ""}
    </div>
    ${fi}
    <details class="card" style="padding:12px 18px"><summary style="cursor:pointer;font-weight:600">Pagamentos da mensalidade</summary>
      ${payments.length ? `<ul class="history">${payments.map((p) => `<li><div><b>${esc(p.cycleLabel)}</b><small>${fmtDate(p.paidAt)} · ${esc(METHOD[p.method] || "Pix")}</small></div>
        <div style="text-align:right">${brl(p.amount)}${p.receiptUrl ? `<small><a href="${esc(p.receiptUrl)}" target="_blank" rel="noopener">comprovante</a></small>` : ""}</div></li>`).join("")}</ul>`
      : `<div class="empty">Nenhum pagamento pelo app ainda.</div>`}
    </details>`;
  };
  CL_UI.bindHome = () => {
    const pc = $app.querySelector("[data-act=plancancel]"), pu = $app.querySelector("[data-act=planundo]");
    const endLbl = (c) => { const [y, m] = c.split("-").map(Number); const n = m === 12 ? [y + 1, 1] : [y, m + 1]; return `07/${String(n[1]).padStart(2, "0")}/${n[0]}`; };
    if (pc) pc.onclick = () => {
      const u = me.user, until = endLbl(me.status.cycle);
      const sh = openSheet("Cancelar meu plano", `<p>Seu plano continua valendo até <b>${until}</b>. Até lá você agenda normalmente pelo plano.</p>
        <p>A partir do dia 8 os cortes passam a ser <b>avulsos</b>${u.method === "cartao" ? " e a barbearia cancela a cobrança do seu cartão" : " e o app não cobra mais a mensalidade"}. Seus pontos e o seu histórico continuam.</p>
        <p class="note">Mudou de ideia? Dá para desfazer aqui mesmo até lá.</p>
        <div class="stack" style="margin-top:12px"><button class="btn block" id="pcok">Cancelar o plano</button><button class="btn ghost block" id="pcno">Voltar, quero continuar</button></div>`);
      sh.querySelector("#pcno").onclick = () => closeSheet();
      sh.querySelector("#pcok").onclick = async (e) => { e.target.disabled = true; try { await api("POST", "/me/plan-cancel", {}); closeSheet(); toast(`Plano cancelado. Vale até ${until}.`); go("/app", true); } catch (err) { toast(err.message); e.target.disabled = false; } };
    };
    if (pu) pu.onclick = async () => { try { await api("POST", "/me/plan-cancel", { undo: true }); toast("Que bom! Seu plano continua."); go("/app", true); } catch (err) { toast(err.message); } };
    const b = $app.querySelector("[data-act=pay]");
    if (b) b.onclick = async () => {
      b.disabled = true; b.textContent = "Abrindo pagamento…";
      try { const r = await api("POST", "/pay"); location.href = r.url; }
      catch (e) { toast(e.message); b.disabled = false; b.textContent = "Pagar plano"; }
    };
  };
  return CL.renderClientApp(me, tab, home);
}

// ---------- volta do pagamento ----------
async function renderReturn() {
  const q = new URLSearchParams(location.search);
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt=""><h1>Conferindo pagamento…</h1><p class="sub">Só um instante.</p></section>`;
  let paid = false, label = "";
  for (let i = 0; i < 4 && !paid; i++) {
    try {
      const r = await api("POST", "/pay/confirm", {
        order_nsu: q.get("order_nsu"), transaction_nsu: q.get("transaction_nsu"), slug: q.get("slug"), receipt_url: q.get("receipt_url"),
      });
      paid = r.paid; label = r.cycleLabel; var kind = r.kind, rr = r;
    } catch (e) { if (e.status === 401) return go("/entrar", true); }
    if (!paid) await new Promise((r) => setTimeout(r, 2500));
  }
  $app.innerHTML = `<section class="hero">${themeButton()}<img src="${logoSrc()}"${logoCls()} alt="">
    <h1>${paid ? "Pagamento confirmado" : "Pagamento em análise"}</h1>
    <p class="sub">${paid ? (kind === "appt" ? (rr.status === "cancelado" ? "O pagamento chegou depois do prazo e o horário já tinha sido ocupado. O valor virou crédito no app para você marcar outro." : `Horário garantido: ${esc(rr.date.split("-").reverse().slice(0, 2).join("/"))} às ${esc(rr.start)}. Obrigado!`) : `Mensalidade de ${esc(label)} paga. Obrigado!`) : "Ainda não recebemos a confirmação da InfinitePay. Assim que chegar, o app atualiza sozinho."}</p>
    <div style="width:100%;max-width:360px"><a class="btn block" href="${kind === "appt" ? "/app/horarios" : "/app"}" data-go>Voltar ao app</a></div></section>`;
}

// ---------- painel do dono ----------
let OWNER = { data: null, filter: "todos", q: "" };
const FILTERS = {
  todos: (c) => c.active,
  assinantes: (c) => c.active && c.plan !== "nenhum",
  sem_plano: (c) => c.active && c.plan === "nenhum",
  cobrar: (c) => c.active && ["a_vencer", "vence_hoje", "atrasado", "pausado"].includes(c.status.state),
  atrasado: (c) => c.status.state === "atrasado",
  pausado: (c) => c.status.state === "pausado",
  em_dia: (c) => c.status.state === "em_dia",
  pix: (c) => c.active && c.method === "pix",
  cartao: (c) => c.active && c.method === "cartao",
  inativo: (c) => !c.active,
  homens: (c) => c.active && c.sex === "M",
  mulheres: (c) => c.active && c.sex === "F",
  semsexo: (c) => c.active && !c.sex,
  usa_app: (c) => c.active && c.hasPin,
  sem_app: (c) => c.active && !c.hasPin,
  avisos: (c) => c.active && c.pushOn,
  cortesia: (c) => c.active && c.courtesy && c.plan !== "nenhum",
};

function fmtSeen(iso) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days <= 0 ? "hoje" : days === 1 ? "ontem" : `há ${days} dias`;
}

async function loadOwner() { [OWNER.data, OWNER.metas, OWNER.leads, OWNER.cards, OWNER.tasks] = await Promise.all([api("GET", "/admin/overview"), api("GET", "/admin/metas-planos").catch(() => null), api("GET", "/admin/leads").then((r) => r.leads).catch(() => []), api("GET", "/admin/cartoes").catch(() => null), api("GET", "/admin/tasks").catch(() => null)]); }
function metaPlanosCard() {
  const m = OWNER.metas; if (!m || !m.target) return "";
  const pct = Math.min(100, Math.round((m.revenue / m.target) * 100));
  return `${(m.alerts || []).map((t) => `<a class="alert red" style="display:block;text-decoration:none" href="/painel/custos" data-go><b>${esc(t)}</b> · toque para ver</a>`).join("")}<details class="card" style="margin-bottom:10px"><summary style="cursor:pointer;list-style:none"><div class="label">Meta de planos</div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin:4px 0"><b style="font-size:18px">${brl(m.revenue)}</b><small>de ${brl(m.target)} por mês · ${m.subs} no plano</small></div>${m.stepLabel ? `<small>Próximo degrau: <b>${esc(m.stepLabel)}</b></small>` : ""}
    <div class="bar"><span style="width:${pct}%"></span></div><small>${m.revenue >= m.target ? "Meta batida!" : `Faltam ${brl(m.target - m.revenue)} (uns ${Math.ceil((m.target - m.revenue) / (m.avgPlan || 11000))} planos)`} · toque para ver por barbeiro</small></summary>
    <div style="margin-top:8px">${(m.steps || []).length > 1 ? `<div class="label-s">Degraus</div>${m.steps.map((x) => `<div class="row"><span>${m.revenue >= x.v ? "✓ " : ""}${esc(x.label || "")}</span><span>${brl(x.v)}</span></div>`).join("")}<div class="label-s" style="margin-top:8px">Clientes novos no plano</div>` : ""}${m.barbers.map((b) => `<div class="row"><span>${esc(b.name)}</span><span><b>${b.done}</b> de ${m.subGoal.n} novos${b.done >= m.subGoal.n ? " ✓" : ""}</span></div>`).join("")}
    <p class="note" style="margin:6px 0 0">Clientes novos no plano do dia ${m.from.slice(8)}/${m.from.slice(5, 7)} ao dia ${m.to.slice(8)}/${m.to.slice(5, 7)} (contam no 1º pagamento). Quem bater ${m.subGoal.n} ganha ${brl(m.subGoal.bonus)}.</p></div></details>`;
}

const OWNER_MENU = [
  ["Dia a dia", [["", "Início"], ["agenda", "Agenda do dia"], ["tarefas", "📋 Tarefas a concluir"], ["ajuda", "❓ Dúvidas: como usar o painel"]]],
  ["Dinheiro", [["resumo", "Resumo do mês (faturamento e meta)"], ["pagar", "Pagar barbeiros e vales"], ["vender", "Registrar venda (bebida/produto)"], ["atendimentos", "Atendimentos (assinantes, avulsos, sem cadastro)"], ["vendas", "Vendas e estoque (geladeira)"], ["custos", "Custos de material e margem"], ["pedidos", "Pedidos da loja (app)"], ["cartoes", "Conferir cartões (InfinitePay)"], ["comissao", "Comissão por barbeiro"]]],
  ["Clientes", [["clientes", "Clientes e mensalidades"], ["avisos", "Avisos e cupons"], ["pessoas", "Aniversários, a receber e repetidos"], ["avaliacoes", "Avaliações"], ["pontos", "Pontos e resgates"], ["presente", "Presente para amigo"], ["desafio", "Desafio do mês"]]],
  ["Equipe", [["equipe", "Barbeiros e horários"], ["permissoes", "Permissões do barbeiro"], ["avisos-equipe", "Avisos para a equipe"]]],
  ["Ajustes", [["servicos", "Serviços e preços"], ["planodias", "Plano de dias (cliente novo)"], ["produtos", "Produtos e estoque"], ["metas", "Comissão e metas"], ["horario", "Horário e regras da agenda"], ["mensagens", "Mensagens"], ["duvidas", "Dúvidas (perguntas frequentes)"], ["codigo", "Trocar meu código"], ["seguranca", "Segurança e backup"], ["logo", "Logo do app"], ["termos", "Termos e privacidade"], ["migrar", "Levar clientes e pontos da fase de teste"]]],
];
const ownerSection = () => location.pathname.split("/")[2] || "";
// Recepção com painel: só vê o que o dono liberou (Agenda do dia, Dúvidas e Trocar meu código sempre)
const ALWAYS = ["", "agenda", "ajuda", "codigo", "tarefas"];
const canSec = (k) => !ME?.user?.recep ? true : k === "logo" || k === "planodias" || k === "seguranca" ? false : k === "resumo" ? ME.user.recepPerms?.lucro !== false : ALWAYS.includes(k) || ME.user.recepPerms?.[k] !== false;
const ownerMenu = () => OWNER_MENU.map(([g, items]) => [g, items.filter(([k]) => canSec(k))]).filter(([, items]) => items.length);

function ownerShell(inner) {
  const sec = ownerSection();
  const d = OWNER.data;
  return `<header class="top"><button class="menu-btn" data-act="menu" aria-label="Abrir menu">☰</button><img src="${logoSrc()}"${logoCls()} alt=""><div class="t"><b>Barbearia do Queiroz</b><span>${ME?.user?.recep ? `Recepção · ${esc((ME.user.name || "").split(" ")[0])}` : "Painel do dono"}${d ? ` · hoje ${esc(d.today)}` : ""}</span></div>${themeButton()}<button data-act="logout">Sair</button></header>
  <div class="owner-layout"><nav class="side" id="side" aria-label="Menu do dono"><div class="side-in">
    ${ownerMenu().map(([g, items]) => `<div class="side-g">${esc(g)}</div>${items.map(([k, label]) => `<a href="/painel${k ? "/" + k : ""}" data-go class="${sec === k ? "on" : ""}">${esc(label)}</a>`).join("")}`).join("")}
  </div></nav><div class="side-bg" data-act="menu-close"></div>
  <div class="owner-main" id="om">${inner}</div></div>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-act=menu]")) document.body.classList.toggle("menu-open");
  else if (e.target.closest("[data-act=menu-close]") || e.target.closest(".side a")) document.body.classList.remove("menu-open");
});

async function renderOwner(me) {
  if (me) OWNER.me = me.user;
  await loadOwner();
  const sec = ownerSection();
  if (sec === "clientes" && canSec("clientes")) {
    const f = new URLSearchParams(location.search).get("f");
    if (f && FILTERS[f]) { OWNER.filter = f; history.replaceState({}, "", location.pathname); }
    return drawOwner();
  }
  $app.innerHTML = ownerShell(`<div class="loading" style="padding:20vh 0">Carregando…</div>`);
  const el = document.getElementById("om");
  if (!canSec(sec)) { el.innerHTML = `<div class="empty">O dono não liberou esta tela para a recepção.</div>`; return; }
  try {
    if (sec === "") {
      el.innerHTML = `${ownerAlerts()}<div id="dash"></div>
        <a class="btn block" style="margin-top:14px" href="/painel/agenda" data-go>Abrir a agenda do dia</a>`;
      return await DD.ownerDash(el.querySelector("#dash"));
    }
    if (sec === "agenda") return await AG.ownerAgenda(el);
    if (sec === "equipe") return await AG.ownerTeam(el);
    if (sec === "permissoes") return await AG.ownerPerms(el);
    if (sec === "vender") return await BB.sellPage(el, { user: ME.user });
    if (sec === "servicos") return await AG.ownerServices(el);
    if (sec === "resumo") return await DD.ownerSummary(el);
    if (sec === "custos") return await DD.ownerCosts(el);
    if (sec === "cartoes") return await ownerCards(el);
    if (sec === "tarefas") return await ownerTasks(el);
    if (sec === "horario") return await AG.ownerShop(el);
    if (sec === "avaliacoes") return await DX.ownerRatings(el);
    if (sec === "pontos") return await DX.ownerPoints(el);
    if (sec === "migrar") return await DX.ownerMigrate(el);
    if (sec === "desafio") return await DX.ownerChallenge(el);
    if (sec === "presente") return await DX.ownerGift(el);
    if (sec === "duvidas") return await DX.ownerFaq(el);
    if (sec === "ajuda") { await faqPage((x) => x, el); if (canSec("duvidas")) el.insertAdjacentHTML("beforeend", `<p class="note" style="margin-top:12px">Para mudar estas perguntas: <a href="/painel/duvidas" data-go>Ajustes › Dúvidas</a>.</p>`); return; }
    if (sec === "termos") return await DX.ownerTerms(el);
    if (sec === "logo") return await DX.ownerLogo(el, () => location.reload());
    if (sec === "planodias") return await ownerPlanDays(el);
    if (sec === "seguranca") return ownerSecurity(el);
    if (sec === "pagar") return await DD.ownerPayouts(el);
    if (sec === "vendas") return await DD.ownerSales(el);
    if (sec === "atendimentos") return await DD.ownerVisits(el);
    if (sec === "pedidos") return await DA.ownerOrders(el);
    if (sec === "avisos") return await DA.ownerCampaigns(el);
    if (sec === "avisos-equipe") return await DA.ownerTeamNotices(el);
    if (sec === "comissao") return await DD.ownerBarberCommission(el, BB.commissionPage);
    if (sec === "produtos") return await DD.ownerProducts(el);
    if (sec === "metas") return await DD.ownerMoney(el);
    if (sec === "pessoas") return DD.ownerPeople(el, OWNER.data, (id) => { const c = OWNER.data.clients.find((x) => x.id === id); if (c) clientSheet(c); });
    if (sec === "mensagens") {
      el.innerHTML = `<h2 class="page-h">Mensagens</h2><p class="note">Textos do WhatsApp e dos avisos, com os códigos {cliente}, {valor} e outros.</p><button class="btn" id="msgs">Editar mensagens</button>
        ${ME?.user?.recep ? "" : `<h3 style="margin:24px 0 8px">Segurança</h3><p class="note">Seus códigos de recuperação: ${OWNER.data.recoveryLeft ?? 0} restantes · <a href="#" id="newrc">gerar novos</a></p>`}`;
      el.querySelector("#msgs").onclick = messagesSheet;
      bindNewRecovery(el);
      return;
    }
    go("/painel", true);
  } catch (e) { el.innerHTML = `<div class="alert red">${esc(e.message)}</div>`; }
}

/** Os avisos entram na tela depois que a agenda carrega (às vezes de novo a cada 2 min),
 *  então os botões são tratados por um único ouvinte no documento, não um por botão. */
let alertsBound = false;
function bindOwnerAlerts() {
  if (alertsBound) return; alertsBound = true;
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-reset-send],[data-reset-skip],[data-refund],[data-notice]");
    if (!b) return;
    if (b.dataset.resetSend) return sendReset(b.dataset.resetSend, b.dataset.role);
    if (b.dataset.resetSkip) { await api("DELETE", `/admin/reset-requests/${b.dataset.resetSkip}`).catch(() => {}); return renderOwner(); }
    if (b.dataset.refund) {
      if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "Toque de novo para confirmar"; return; }
      b.disabled = true;
      try { await api("POST", `/admin/refunds/${encodeURIComponent(b.dataset.refund)}/done`); toast("Marcado como devolvido."); renderOwner(); } catch (e) { b.disabled = false; toast(e.message); }
      return;
    }
    if (b.dataset.notice) { await api("DELETE", `/admin/notices/${encodeURIComponent(b.dataset.notice)}`).catch(() => {}); b.closest(".nrow")?.remove(); }
  });
}

/** Avisos no topo da agenda: quem esqueceu o código e mudanças feitas pelos barbeiros. */
function ownerAlerts() {
  const d = OWNER.data;
  const rr = d.resetRequests || [], nt = d.notices || [], rf = d.refunds || [];
  bindOwnerAlerts();
  const bToday = (d.birthdays || []).filter((x) => x.inDays === 0);
  const extra = `${bToday.length ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/pessoas" data-go>🎂 <b>Aniversário hoje:</b> ${bToday.map((x) => esc(x.name.split(" ")[0])).join(", ")} · toque para ver</a>` : ""}${d.fiadoTotal ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/pessoas" data-go><b>A receber junto com o plano: ${brl(d.fiadoTotal)}</b> (${(d.fiadoOpen || []).length} cliente${(d.fiadoOpen || []).length === 1 ? "" : "s"}) · toque para ver</a>` : ""}${(d.duplicates || []).length ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/pessoas" data-go><b>${d.duplicates.length} ${d.duplicates.length === 1 ? "possível cliente duplicado" : "possíveis clientes duplicados"}</b> · toque para ver</a>` : ""}${d.lowRatings ? `<a class="alert red" style="display:block;text-decoration:none" href="/painel/avaliacoes" data-go><b>${d.lowRatings === 1 ? "1 avaliação baixa" : `${d.lowRatings} avaliações baixas`} (1 ou 2 estrelas)</b> · toque para ver</a>` : ""}${d.redeemPending ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/pontos" data-go><b>${d.redeemPending} resgate${d.redeemPending === 1 ? "" : "s"} de pontos</b> para entregar · toque para ver</a>` : ""}`;
  const ld = OWNER.leads || [];
  const cc = OWNER.cards;
  const cardTask = cc && cc.clients.length ? (cc.done
    ? (cc.due ? `<a class="alert green" style="display:block;text-decoration:none" href="/painel/cartoes" data-go>💳 Cartões de ${esc(cc.cycleLabel)} conferidos por <b>${esc((cc.done.byName || "").split(" ")[0])}</b> em ${fmtDate(cc.done.at)}</a>` : "")
    : cc.due ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/cartoes" data-go>💳 <b>Tarefa do mês: conferir os cartões na InfinitePay</b> (faltam ${cc.missing ?? cc.clients.length} de ${cc.clients.length} de ${esc(cc.cycleLabel)}) · toque para conferir</a>` : "") : "";
  const tk = OWNER.tasks?.open || [];
  const taskLink = tk.length ? `<a class="alert" style="display:block;text-decoration:none" href="/painel/tarefas" data-go>📋 <b>${tk.length} tarefa${tk.length > 1 ? "s" : ""} a concluir</b>: ${esc(tk[0].text.slice(0, 70))}${tk[0].text.length > 70 ? "…" : ""} · toque para ver</a>` : "";
  return `${taskLink}${cardTask}${ld.length ? `<a class="alert green" style="display:block;text-decoration:none" href="/painel/presente" data-go>🎁 <b>${ld.length} pedido${ld.length > 1 ? "s" : ""} pelo link de indicação</b> · toque para ver</a>` : ""}${metaPlanosCard()}${extra}${rf.length ? `<div class="alert red"><b>Devoluções para fazer (${rf.length})</b>
    <p style="margin:4px 0 8px;font-size:14px">O cliente cancelou a tempo e escolheu o dinheiro de volta. Faça o estorno no app da InfinitePay (ou na Conta Web) e depois toque em “Já devolvi”.</p>
    ${rf.map((r) => `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 0"><span style="flex:1;min-width:160px">${esc(r.name)} · <b>${brl(r.amount)}</b> <small>(${esc(r.method === "cartao" || r.method === "credit_card" ? "cartão" : "Pix")}, ${fmtDate(r.at)})</small></span>
      ${r.phone ? `<a class="btn small ghost" target="_blank" rel="noopener" href="${wa(r.phone, `Olá, ${r.name.split(" ")[0]}! Já fizemos a devolução de ${brl(r.amount)} do seu horário cancelado.`)}">Avisar</a>` : ""}
      <button class="btn small" data-refund="${esc(r.key)}">Já devolvi</button></div>`).join("")}</div>` : ""}${rr.length ? `<div class="alert"><b>${rr.length === 1 ? "1 pessoa esqueceu o código" : `${rr.length} pessoas esqueceram o código`}</b>
    <div style="display:grid;gap:8px;margin-top:10px">${rr.map((r) => `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="flex:1;min-width:140px">${esc(r.name)}${r.role === "barbeiro" ? " (barbeiro)" : ""} <small style="color:var(--muted)">${esc(r.phoneLabel)}</small></span>
      <button class="btn small" data-reset-send="${r.id}" data-role="${r.role}">Mandar link novo</button><button class="btn small ghost" data-reset-skip="${r.id}">Ignorar</button></div>`).join("")}</div></div>` : ""}
  ${nt.length ? `<div class="alert">${nt.map((n) => `<div class="nrow" style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:4px 0"><span>${esc(n.text)} <small style="color:var(--muted)">${fmtDate(n.at)}</small></span><button class="btn small ghost" data-notice="${esc(n.key)}">Ok</button></div>`).join("")}</div>` : ""}`;
}

async function sendReset(id, role) {
  const w = window.open("", "_blank");
  try { const r = await api("POST", role === "barbeiro" ? `/admin/team/${id}/access` : `/admin/clients/${id}/access`); if (role === "barbeiro") await api("DELETE", `/admin/reset-requests/${id}`).catch(() => {}); if (w) w.location = r.whatsapp; else location.href = r.whatsapp; await renderOwner(); }
  catch (err) { if (w) w.close(); toast(err.message); }
}

// ---------- segurança e backup (só o dono) ----------
function ownerSecurity(el) {
  const lb = OWNER.data.lastBackup;
  const late = lb && Date.now() - Date.parse(lb.at) > 2 * 864e5;
  const status = lb ? `Última cópia: <b>${esc(new Date(lb.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }))}</b> (${lb.count} registros).${late ? " Já passou mais de 2 dias: baixe uma cópia agora e peça ajuda técnica." : ""}`
    : CONFIG.preview ? "Nesta versão de teste a cópia automática não roda. No app publicado, ela roda todo dia por volta das 3h." : "A primeira cópia automática ainda não rodou. Ela roda todo dia por volta das 3h.";
  el.innerHTML = `<h2 class="page-h">Segurança e backup</h2>
    <div class="alert ${late ? "red" : lb ? "green" : ""}">${status}</div>
    <div class="card"><div class="label">Cópia automática</div>
      <p class="note" style="margin:6px 0 0">O app guarda uma cópia por dia, dos últimos 30 dias: clientes, agenda, pagamentos, comissões, pontos, vendas e ajustes. As fotos não entram.</p></div>
    <div class="card"><div class="label">Baixar uma cópia</div>
      <p class="note" style="margin:6px 0 12px">Faça isso de vez em quando e guarde fora da Netlify, por exemplo no iCloud ou no Google Drive. O arquivo tem dados dos seus clientes: não mande para ninguém.</p>
      <button class="btn block" id="bk" type="button">Preparar cópia</button></div>
    <div class="card"><div class="label">Seu acesso</div>
      <p class="note" style="margin:6px 0 0">Seus códigos de recuperação: ${OWNER.data.recoveryLeft ?? 0} restantes · <a href="#" id="newrc">gerar novos</a></p>
      <p class="note"><a href="/painel/codigo" data-go>Trocar meu código</a></p></div>`;
  bindNewRecovery(el);
  const btn = el.querySelector("#bk");
  let file = null;
  btn.onclick = async () => {
    // 2º toque: no celular abre "salvar/compartilhar" (o iPhone exige um toque depois do arquivo pronto)
    if (file) {
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") toast("Não deu para salvar. Tente de novo."); } return; }
      const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return;
    }
    btn.disabled = true; btn.textContent = "Preparando…";
    try {
      const r = await fetch("/api/admin/backup", { credentials: "same-origin" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Não deu para preparar a cópia.");
      const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "backup-queiroz.json.gz";
      file = new File([await r.blob()], name, { type: "application/gzip" });
      btn.textContent = "Salvar arquivo";
    } catch (e) { btn.textContent = "Preparar cópia"; toast(e.message); }
    btn.disabled = false;
  };
}

function bindNewRecovery(root) {
  const nrc = root.querySelector("#newrc");
  if (nrc) nrc.onclick = async (e) => {
    e.preventDefault();
    if (nrc.dataset.confirm !== "1") { nrc.dataset.confirm = "1"; nrc.textContent = "confirmar? os antigos deixam de valer"; return; }
    try { const r = await api("POST", "/admin/recovery-codes"); showRecoveryCodes(r.recoveryCodes, () => renderOwner()); } catch (err) { toast(err.message); }
  };
}

const MSG_FOR_STATE = { a_vencer: "pix_a_vencer", vence_hoje: "pix_vence_hoje", atrasado: "pix_atrasado", pausado: "pix_pausado" };

function reminderText(c) {
  const id = MSG_FOR_STATE[c.status.state];
  const texts = OWNER.data.messages?.texts || messageDefaults().texts;
  if (!id) return `Olá, ${c.name.split(" ")[0]}! `;
  const cyc = c.status.payCycle || c.status.cycle;
  return fill(texts[id], {
    cliente: c.name.split(" ")[0], nome_completo: c.name, plano: c.planName, valor: brl(c.price),
    vencimento: cyc ? `08/${cyc.slice(5)}/${cyc.slice(0, 4)}` : "", link: `${location.origin}/app`, barbearia: "Barbearia do Queiroz",
  });
}

function drawOwner() {
  const d = OWNER.data, s = d.summary;
  const list = d.clients.filter(FILTERS[OWNER.filter]).filter((c) => {
    if (!OWNER.q) return true;
    const q = OWNER.q.toLowerCase(), digits = OWNER.q.replace(/\D/g, "");
    return c.name.toLowerCase().includes(q) || (digits && (c.phone || "").includes(digits));
  });
  const tile = (key, num, label, red) => `<button class="tile ${red && num ? "red" : ""} ${OWNER.filter === key ? "on" : ""}" data-filter="${key}"><b>${num}</b><span>${label}</span></button>`;
  const cobrar = s.a_vencer + s.vence_hoje + s.atrasado + s.pausado;
  $app.innerHTML = ownerShell(`<div>
    <h2 class="page-h">Clientes e mensalidades</h2>
    <div class="tiles">
      ${tile("assinantes", s.assinantes, "Assinantes")}
      ${tile("em_dia", s.em_dia, "Em dia")}
      ${tile("cobrar", cobrar, "Precisam de lembrete")}
      ${tile("atrasado", s.atrasado, "Atrasados (9 a 11)", true)}
      ${tile("pausado", s.pausado, "Pausados", true)}
      <div class="tile" style="cursor:default"><b style="font-size:20px">${esc(s.recebidoAppLabel)}</b><span>Recebido em ${esc(d.cycleLabel)}</span></div>
    </div>
    <div class="toolbar">
      <input type="search" id="q" placeholder="Buscar nome ou celular" value="${esc(OWNER.q)}">
      <button class="btn small" data-act="new">+ Novo cliente</button>
      <button class="btn small ghost" data-act="import">Importar lista</button>
      <button class="btn small ghost" data-act="messages">Mensagens</button>
      <button class="btn small ghost" data-act="copylist">Copiar esta lista</button>
    </div>
    <div class="toolbar" style="font-size:14px;color:var(--muted)">
      Filtro: <button class="chip ${OWNER.filter === "todos" ? "" : "off"}" data-filter="todos">Todos os clientes (${s.clientes})</button>
      <button class="chip ${OWNER.filter === "assinantes" ? "" : "off"}" data-filter="assinantes">Com plano (${s.assinantes})</button>
      <button class="chip ${OWNER.filter === "sem_plano" ? "" : "off"}" data-filter="sem_plano">Sem plano (${s.sem_plano})</button>
      <button class="chip ${OWNER.filter === "cortesia" ? "" : "off"}" data-filter="cortesia">Cortesia da casa (${d.clients.filter(FILTERS.cortesia).length})</button>
      <button class="chip ${OWNER.filter === "pix" ? "" : "off"}" data-filter="pix">Pix (${s.pix})</button>
      <button class="chip ${OWNER.filter === "cartao" ? "" : "off"}" data-filter="cartao">Cartão (${s.cartao})</button>
      <button class="chip ${OWNER.filter === "inativo" ? "" : "off"}" data-filter="inativo">Inativos (${s.inativo})</button>
      <button class="chip ${OWNER.filter === "homens" ? "" : "off"}" data-filter="homens">Homens (${s.homens})</button>
      <button class="chip ${OWNER.filter === "mulheres" ? "" : "off"}" data-filter="mulheres">Mulheres (${s.mulheres})</button>
      ${s.semSexo ? `<button class="chip ${OWNER.filter === "semsexo" ? "" : "off"}" data-filter="semsexo">Sexo a confirmar (${s.semSexo})</button>` : ""}
      <button class="chip ${OWNER.filter === "usa_app" ? "" : "off"}" data-filter="usa_app">Já usam o app (${d.clients.filter(FILTERS.usa_app).length})</button>
      <button class="chip ${OWNER.filter === "sem_app" ? "" : "off"}" data-filter="sem_app">Ainda não entraram (${d.clients.filter(FILTERS.sem_app).length})</button>
      <button class="chip ${OWNER.filter === "avisos" ? "" : "off"}" data-filter="avisos">Com avisos ligados (${d.clients.filter(FILTERS.avisos).length})</button>
      <span style="margin-left:auto">Previsto/mês: <b>${esc(s.previstoLabel)}</b></span>
    </div>
    ${false ? `<div class="alert" id="resets"><b>${d.resetRequests.length === 1 ? "1 pessoa esqueceu o código" : `${d.resetRequests.length} pessoas esqueceram o código`}</b>
      <div style="display:grid;gap:8px;margin-top:10px">${d.resetRequests.map((r) => `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="flex:1;min-width:140px">${esc(r.name)} <small style="color:var(--muted)">${esc(r.phoneLabel)}</small></span>
        <button class="btn small" data-reset-send="${r.id}">Mandar link novo</button><button class="btn small ghost" data-reset-skip="${r.id}">Ignorar</button></div>`).join("")}</div></div>` : ""}
    ${OWNER.filter === "cobrar" && list.length ? `<div class="alert">Toque em <b>Lembrar</b> para abrir o WhatsApp com a mensagem pronta. Lembretes combinados: dia 5 e dia 8.</div>` : ""}
    <div class="list">
      ${list.length ? list.map((c) => `
        <div class="item" data-id="${c.id}" role="button" tabindex="0">
          <div class="who"><b>${esc(c.name)}</b><small>${esc(c.phoneLabel)} · ${esc(c.planName)}${c.plan !== "nenhum" ? ` · ${c.courtesy ? "cortesia da casa" : c.payerName ? `pago junto com ${esc(c.payerName.split(" ")[0])}` : METHOD[c.method]}` : ""}${c.customPrice ? ` · ${brl(c.price)}` : ""}${c.hasPin ? ` · usa o app${c.pushOn ? " 🔔" : ""}${c.lastSeen ? ` (visto ${fmtSeen(c.lastSeen)})` : ""}` : " · ainda não entrou no app"}</small></div>
          ${OWNER.filter === "cobrar" && c.phone ? `<a class="btn small ghost" target="_blank" rel="noopener" data-stop href="${wa(c.phone, reminderText(c))}">Lembrar</a>` : ""}
          ${chip(c.status.state)}
        </div>`).join("") : `<div class="empty">${d.clients.length ? "Ninguém neste filtro." : "Nenhum assinante ainda. Comece por “Importar lista” ou “+ Novo assinante”."}</div>`}
    </div>
    <p class="note">Seus códigos de recuperação: ${d.recoveryLeft ?? 0} restantes · <a href="#" id="newrc">gerar novos</a></p>
    <p class="note">Cartão: o app considera pago todo mês (a InfinitePay não avisa o app sobre o cartão). Se uma cobrança no cartão falhar, abra o cliente e marque “cartão recusado”.</p>
  </div>`);

  $app.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => { OWNER.filter = OWNER.filter === b.dataset.filter ? "todos" : b.dataset.filter; drawOwner(); }));
  const q = document.getElementById("q");
  q.oninput = () => { OWNER.q = q.value; const pos = q.selectionStart; drawOwner(); const nq = document.getElementById("q"); nq.focus(); nq.setSelectionRange(pos, pos); };
  $app.querySelector("[data-act=new]").onclick = () => clientSheet(null);
  $app.querySelector("[data-act=import]").onclick = importSheet;
  $app.querySelector("[data-act=messages]").onclick = messagesSheet;
  $app.querySelector("[data-act=copylist]").onclick = async () => {
    const txt = list.map((c) => [c.name, c.phoneLabel || "sem celular", c.plan === "nenhum" ? "Sem plano" : (CONFIG.plans.find((p) => p.id === c.plan)?.name || c.plan).replace("Plano ", ""), c.plan === "nenhum" ? "" : c.method === "cartao" ? "Cartão" : "Pix", c.plan !== "nenhum" ? brl(c.price) : ""].filter(Boolean).join("; ")).join("\n");
    try { await navigator.clipboard.writeText(txt); toast(`${list.length} copiados. Cole no WhatsApp ou aqui na conversa.`); }
    catch { const ta = document.createElement("textarea"); ta.value = txt; document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove(); toast(`${list.length} copiados.`); }
  };
  bindNewRecovery($app);
  $app.querySelectorAll("[data-stop]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
  $app.querySelectorAll(".item[data-id]").forEach((el) => {
    const open = () => clientSheet(d.clients.find((c) => c.id === el.dataset.id));
    el.onclick = open; el.onkeydown = (e) => { if (e.key === "Enter") open(); };
  });
}

function openSheet(title, html) {
  $sheet.innerHTML = `<div class="sheet-bg"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="sheet-head"><h2>${esc(title)}</h2><button aria-label="Fechar" data-close>×</button></div>${html}</div></div>`;
  $sheet.querySelector("[data-close]").onclick = closeSheet;
  $sheet.querySelector(".sheet-bg").onclick = (e) => { if (e.target.classList.contains("sheet-bg")) closeSheet(); };
  return $sheet.querySelector(".sheet");
}
function closeSheet() { $sheet.innerHTML = ""; }

/** Link de acesso: copiar (para quem não tem WhatsApp ou para teste) ou mandar no WhatsApp. */
function accessSheet(r, name) {
  const sh = openSheet("Link de acesso", `<p style="margin-top:0">Link de ${esc(name.split(" ")[0])} para criar o código de 4 números. Vale por 7 dias.</p>
    <input id="lk" readonly value="${esc(r.link)}" style="width:100%;border:1px solid var(--field-line);border-radius:10px;padding:11px 12px;font-size:14px;background:var(--surface);color:var(--ink)">
    <div class="stack" style="margin-top:12px"><button class="btn block" id="cp">Copiar link</button>
    <a class="btn ghost block" target="_blank" rel="noopener" href="${esc(r.whatsapp)}">Mandar no WhatsApp</a></div>
    <p class="note">Teste no mesmo celular: copie, toque em Sair, cole o link na barra do navegador e crie o código. Para voltar ao painel, saia e entre com o seu celular.</p>`);
  sh.querySelector("#cp").onclick = async () => {
    const i = sh.querySelector("#lk");
    try { await navigator.clipboard.writeText(r.link); } catch { i.select(); document.execCommand("copy"); }
    toast("Link copiado.");
  };
}

async function refreshOwner() { await loadOwner(); drawOwner(); }

function clientSheet(c) {
  const d = OWNER.data;
  const cycles = [-2, -1, 0, 1, 2].map((n) => addMonths(d.cycle, n));
  const startDefault = c?.startCycle || d.nextCycle;
  const sh = openSheet(c ? c.name : "Novo cliente", `
    ${c ? `<div class="alert ${["atrasado", "pausado"].includes(c.status.state) ? "red" : ""}" style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <span>Situação de ${esc(cycleLabel(c.status.cycle))}</span>${chip(c.status.state)}</div>
      <div class="stack" style="margin-bottom:16px">
        ${c.phone ? "" : `<div class="alert">Cadastrado sem celular. Para essa pessoa usar o app, coloque o celular abaixo.</div>`}
        <button class="btn block" data-act="access" ${c.phone ? "" : "hidden"}>${c.hasPin ? "Mandar link para trocar o código" : "Mandar link de acesso"}</button>
        ${c.phone && ["a_vencer", "vence_hoje", "atrasado", "pausado"].includes(c.status.state) ? `<a class="btn ghost block" target="_blank" rel="noopener" href="${wa(c.phone, reminderText(c))}">Mandar lembrete de pagamento</a>` : ""}
        ${c.plan && c.plan !== "nenhum" ? (c.planEndsAfter ? `<div class="alert"><b>Plano cancelado</b>${c.planCancel?.self ? " pelo cliente" : c.planCancel?.byName ? ` por ${esc(c.planCancel.byName.split(" ")[0])}` : ""}: vale até <b>${esc(c.planEndsLabel)}</b> e no dia 8 vira avulso sozinho.${c.method === "cartao" ? " Lembre-se de cancelar a assinatura na InfinitePay." : ""}
            <div style="margin-top:8px"><button type="button" class="btn small ghost" data-act="planundo">Desfazer cancelamento</button></div></div>`
          : `<button type="button" class="btn ghost block" data-act="planend">Cancelar plano no fim do mês</button>`) : ""}
      </div>` : ""}
    <form class="form" id="cf">
      ${c ? "" : `<p class="note" style="margin:0">Só nome e celular. A data de nascimento o próprio cliente preenche no primeiro acesso.</p>`}
      <label>Nome completo<input name="name" value="${esc(c?.name || "")}" required></label>
      <label class="check"><input type="checkbox" name="nameInc" ${c?.nameIncomplete ? "checked" : ""}> Pedir o nome completo no próximo acesso <span class="hint">(nome de uma palavra só já pede sozinho)</span></label>
      <label>Sexo<select name="sex"><option value="">A confirmar</option><option value="M" ${c?.sex === "M" ? "selected" : ""}>Masculino</option><option value="F" ${c?.sex === "F" ? "selected" : ""}>Feminino</option></select></label>
      <label>Celular (WhatsApp)<input name="phone" type="tel" inputmode="tel" value="${esc(c ? c.phoneLabel : "")}" placeholder="(21) 99999-9999" required></label>
      ${c ? `<div class="row" style="border-top:0;padding:0"><span>Nascimento</span><span>${esc(c.birthLabel || "o cliente ainda não preencheu")}</span></div>` : ""}
      <details ${c ? "open" : ""} style="display:grid;gap:12px"><summary style="cursor:pointer;font-size:14px;font-weight:600;margin-bottom:10px">${c ? "Plano e pagamento" : "Plano e pagamento (padrão: sem plano)"}</summary>
      <div class="form">
      <div class="two">
        <label>Plano<select name="plan"><option value="nenhum" ${!c || c.plan === "nenhum" ? "selected" : ""}>Sem plano</option>${CONFIG.plans.map((p) => `<option value="${p.id}" ${c?.plan === p.id ? "selected" : ""}>${esc(p.name.replace("Plano ", ""))} · ${brl(p.price)}${p.promo && !p.offered ? " (desligado)" : ""}</option>`).join("")}</select></label>
        <label>Paga com<select name="method"><option value="pix" ${c?.method === "pix" ? "selected" : ""}>Pix</option><option value="cartao" ${c?.method === "cartao" ? "selected" : ""}>Cartão (recorrente)</option></select></label>
      </div>
      <div class="two">
        <label>Valor diferente <span class="hint">vazio = preço do plano</span><input name="price" inputmode="decimal" placeholder="ex.: 90,00" value="${c?.customPrice ? (c.customPrice / 100).toFixed(2).replace(".", ",") : ""}"></label>
        <label>1º mês cobrado pelo app<select name="startCycle">${[...new Set([startDefault, ...cycles])].sort().map((cy) => `<option value="${cy}" ${cy === startDefault ? "selected" : ""}>${cycleLabel(cy)} (vence 08)</option>`).join("")}</select></label>
      </div>
      <div class="card" style="margin:0">
        <label>Cortes do plano<select name="cutsMode"><option value="">Padrão (1 corte por semana)</option><option value="x" ${c?.planCuts ? "selected" : ""}>Diferente para este cliente</option></select></label>
        <div id="cutsx" class="two" ${c?.planCuts ? "" : "hidden"} style="margin-top:8px">
          <label>Quantos cortes<input name="cutsN" type="number" inputmode="numeric" min="1" max="10" value="${c?.planCuts?.n || 2}"></label>
          <label>Por<select name="cutsPer"><option value="mes" ${c?.planCuts?.per !== "semana" ? "selected" : ""}>mês (máx. 1 por semana)</option><option value="semana" ${c?.planCuts?.per === "semana" ? "selected" : ""}>semana</option></select></label>
        </div>
        <p class="note" id="cutsinfo" style="margin:6px 0 0"></p>
      </div>
      ${c ? `<label class="check"><input type="checkbox" name="courtesy" ${c.courtesy ? "checked" : ""}> Cortesia da casa <span class="hint">o cliente não paga nada; o barbeiro recebe a comissão pelo valor normal do plano</span></label>` : ""}
      ${c ? `<label>Plano pago junto com <span class="hint">outro cliente paga este plano na cobrança dele</span><select name="payerId"><option value="">Ninguém (ele mesmo paga)</option>${OWNER.data.clients.filter((x) => x.id !== c.id && x.active !== false && x.plan && x.plan !== "nenhum" && !x.payerId).map((x) => `<option value="${x.id}" ${c.payerId === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>` : ""}
      <label>Observações<input name="notes" value="${esc(c?.notes || "")}" maxlength="300"></label>
      </div></details>
      ${c ? `<input type="hidden" name="active" value="${c.active ? "1" : ""}">` : ""}
      <button class="btn block" type="submit">${c ? "Salvar alterações" : "Cadastrar"}</button>
    </form>
    ${c ? `
    ${c.method === "cartao" ? `<div class="card" style="margin-top:16px"><label class="check" style="display:flex;gap:8px;align-items:center">
      <input type="checkbox" id="cardFailed" ${c.cardFailed.includes(d.cycle) ? "checked" : ""}> Cartão recusado em ${esc(d.cycleLabel)}</label>
      <p class="note">Marque só se a InfinitePay avisou que a cobrança no cartão falhou. Aí o cliente passa a ver o botão de pagar no Pix.</p></div>` : ""}
    <div class="section-title"><h3>Registrar pagamento recebido</h3></div>
    <form class="form card" id="pf">
      <p class="note" style="margin:0">Para Pix ou dinheiro recebidos fora do app. Pagamentos feitos pelo app entram sozinhos.</p>
      <div class="two">
        <label>Mês<select name="cycle">${cycles.map((cy) => `<option value="${cy}" ${cy === (c.status.payCycle || d.cycle) ? "selected" : ""}>${cycleLabel(cy)}</option>`).join("")}</select></label>
        <label>Forma<select name="method"><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao">Cartão</option><option value="outro">Outro</option></select></label>
      </div>
      <label>Valor<input name="amount" inputmode="decimal" value="${(c.price / 100).toFixed(2).replace(".", ",")}"></label>
      <button class="btn ghost block" type="submit">Registrar pagamento</button>
    </form>
    <div class="section-title"><h3>Histórico</h3></div>
    <div class="card" style="padding:6px 18px" id="hist"><div class="empty">Carregando…</div></div>
    <div id="chx" style="margin-top:16px"></div>
    <div id="cx"></div><div id="cfi"></div>
    <div class="card" style="margin-top:16px"><div class="label">Cadastro</div>
      <p class="note" style="margin-top:6px">${c.active ? "Desativar tira o cliente das listas e da cobrança, e ele não entra mais no app. O histórico fica guardado e dá para reativar." : "Cliente desativado. Reative para voltar às listas e ao app."}</p>
      <div class="toolbar" style="margin:0"><button class="btn small ${c.active ? "ghost" : ""}" id="deact">${c.active ? "Desativar cliente" : "Reativar cliente"}</button>
      <a class="btn small ghost" href="/painel/avisos?cliente=${c.id}" data-go id="avc">Mandar aviso</a>
      <button class="btn small ghost" id="delc" style="color:var(--red);border-color:var(--red)">Apagar cadastro</button></div>
      <p class="note">Apagar só funciona para cadastro sem nenhum histórico, como um cadastro errado ou de teste.</p></div>` : ""}
  `);

  const cf = sh.querySelector("#cf");
  cf.phone.addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  const cutsInfo = () => {
    const box = sh.querySelector("#cutsx"), info = sh.querySelector("#cutsinfo"); if (!box) return;
    const on = cf.cutsMode.value === "x"; box.hidden = !on;
    const plan = CONFIG.plans.find((p) => p.id === cf.plan.value);
    const price = cf.price.value ? Math.round(Number(cf.price.value.replace(",", ".")) * 100) : plan?.price;
    const n = Math.max(1, parseInt(cf.cutsN.value, 10) || 1);
    if (!plan || !price) { info.textContent = ""; return; }
    const per = on ? (cf.cutsPer.value === "mes" ? n : 4 * n) : 4;
    info.textContent = on ? `Cada corte do plano vale ${brl(Math.round(price / per))} para a comissão (${brl(price)} ÷ ${per}). ${cf.cutsPer.value === "mes" ? `No máximo 1 por semana. Passou de ${n} no mês ou de 1 na semana, o corte sai como avulso.` : `Passou de ${n} na semana, o corte sai como avulso.`}` : `Cada corte do plano vale ${brl(Math.round(price / 4))} para a comissão (${brl(price)} ÷ 4).`;
  };
  ["cutsMode", "cutsN", "cutsPer", "plan", "price"].forEach((n) => cf[n]?.addEventListener("input", cutsInfo));
  ["cutsMode", "cutsPer", "plan"].forEach((n) => cf[n]?.addEventListener("change", cutsInfo));
  cutsInfo();
  cf.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: cf.name.value, phone: cf.phone.value || undefined, plan: cf.plan.value, method: cf.method.value, price: cf.price.value || null, startCycle: cf.startCycle.value, notes: cf.notes.value, sex: cf.sex.value, nameIncomplete: cf.nameInc.checked };
    body.planCuts = cf.cutsMode.value === "x" ? { n: parseInt(cf.cutsN.value, 10), per: cf.cutsPer.value } : null;
    if (cf.payerId) body.payerId = cf.payerId.value || null;
    if (cf.courtesy) body.courtesy = cf.courtesy.checked;
    if (c) body.active = !!cf.active.value;
    try {
      if (c) await api("PUT", `/admin/clients/${c.id}`, body);
      else {
        const r = await api("POST", "/admin/clients", body);
        await refreshOwner();
        toast("Assinante cadastrado.");
        return clientSheet(OWNER.data.clients.find((x) => x.id === r.client.id));
      }
      toast("Salvo."); await refreshOwner(); closeSheet();
    } catch (err) { toast(err.message); }
  };
  if (!c) return;
  HI.historyBlock(sh.querySelector("#chx"), { clientId: c.id, reopen: () => clientSheet(OWNER.data.clients.find((x) => x.id === c.id) || c) });
  DX.clientExtras(c, sh.querySelector("#cx"), async () => { await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id)); });
  DD.clientFiado(c, sh.querySelector("#cfi"), async () => { await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id)); });

  const pe = sh.querySelector("[data-act=planend]"), pu = sh.querySelector("[data-act=planundo]");
  const planEnd = async (b, undo) => {
    if (!undo && b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Toque de novo: o plano vale até o dia 7 e depois vira avulso"; return; }
    try { await api("POST", `/admin/clients/${c.id}/plan-end`, { undo }); toast(undo ? "Cancelamento desfeito." : `Plano cancelado no fim do mês.${c.method === "cartao" ? " Cancele também na InfinitePay." : ""}`); await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id)); } catch (e) { toast(e.message); }
  };
  if (pe) pe.onclick = () => planEnd(pe, false);
  if (pu) pu.onclick = () => planEnd(pu, true);
  sh.querySelector("[data-act=access]").onclick = async () => {
    try { const r = await api("POST", `/admin/clients/${c.id}/access`); accessSheet(r, c.name); }
    catch (err) { toast(err.message); }
  };
  const dz = sh.querySelector("#deact");
  if (dz) dz.onclick = async () => {
    if (c.active && dz.dataset.c !== "1") { dz.dataset.c = "1"; dz.textContent = "Confirmar: desativar"; return; }
    try { await api("PUT", `/admin/clients/${c.id}`, { active: !c.active }); toast(c.active ? "Cliente desativado." : "Cliente reativado."); await refreshOwner(); closeSheet(); }
    catch (err) { toast(err.message); }
  };
  const dl = sh.querySelector("#delc");
  if (dl) dl.onclick = async () => {
    if (dl.dataset.c !== "1") { dl.dataset.c = "1"; dl.textContent = "Confirmar: apagar de vez"; return; }
    try { await api("DELETE", `/admin/clients/${c.id}`); toast("Cadastro apagado."); await refreshOwner(); closeSheet(); }
    catch (err) { toast(err.message); dl.dataset.c = ""; dl.textContent = "Apagar cadastro"; }
  };
  const cfb = sh.querySelector("#cardFailed");
  if (cfb) cfb.onchange = async () => {
    try { await api("POST", `/admin/clients/${c.id}/card-failed`, { cycle: d.cycle, failed: cfb.checked }); toast("Atualizado."); await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id)); }
    catch (err) { toast(err.message); }
  };
  const pf = sh.querySelector("#pf");
  pf.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("POST", `/admin/clients/${c.id}/payments`, { cycle: pf.cycle.value, method: pf.method.value, amount: pf.amount.value });
      toast("Pagamento registrado."); await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id));
    } catch (err) { toast(err.message); }
  };
  api("GET", `/admin/clients/${c.id}/payments`).then(({ payments }) => {
    const h = sh.querySelector("#hist");
    if (!h) return;
    h.innerHTML = payments.length ? `<ul class="history">${payments.map((p) => `<li><div><b>${esc(p.cycleLabel)}</b>
      <small>${fmtDate(p.paidAt)} · ${esc(METHOD[p.method] || p.method || "")} · ${p.source === "manual" ? "registrado à mão" : "pelo app (InfinitePay)"}</small></div>
      <div style="text-align:right">${brl(p.amount)}${p.source === "manual" ? `<small><a href="#" data-del="${esc(p.key)}">apagar</a></small>` : p.receiptUrl ? `<small><a href="${esc(p.receiptUrl)}" target="_blank" rel="noopener">comprovante</a></small>` : ""}</div></li>`).join("")}</ul>`
      : `<div class="empty">Nenhum pagamento registrado.</div>`;
    h.querySelectorAll("[data-del]").forEach((a) => (a.onclick = async (e) => {
      e.preventDefault();
      const [, cycle, , pid] = a.dataset.del.split("/");
      if (a.dataset.confirm !== "1") { a.dataset.confirm = "1"; a.textContent = "confirmar?"; return; }
      try { await api("DELETE", `/admin/clients/${c.id}/payments/${cycle}/${pid}`); toast("Pagamento apagado."); await refreshOwner(); clientSheet(OWNER.data.clients.find((x) => x.id === c.id)); }
      catch (err) { toast(err.message); }
    }));
  }).catch(() => {});
}

function importSheet() {
  const sh = openSheet("Importar assinantes", `
    <form class="form" id="imf">
      <p class="note" style="margin:0">Uma pessoa por linha, separando com ponto e vírgula (ou cole direto de uma planilha):<br>
      <b>Nome; Celular</b> e, se quiser, <b>Sexo (M ou F); Plano; Forma; Valor</b><br>Ex.: <code>João Silva; 21 99999-1111; M</code><br>
      Sem plano informado, entra como cliente sem plano. Depois você marca quem é assinante. Quem entra agora começa a ser cobrado pelo app a partir de ${esc(cycleLabel(OWNER.data.nextCycle))} (vence 08).</p>
      <label>Ou escolha o arquivo da lista (.txt ou .csv)<input type="file" name="file" accept=".txt,.csv,text/plain,text/csv"></label>
      <textarea name="text" placeholder="Nome; Celular; Plano; Forma"></textarea>
      <div class="two"><button class="btn ghost" type="button" data-act="check">Conferir</button><button class="btn" type="submit">Importar</button></div>
      <div id="imr"></div>
    </form>`);
  const f = sh.querySelector("#imf"), out = sh.querySelector("#imr");
  f.file.onchange = async () => { const fl = f.file.files[0]; if (fl) f.text.value = (await fl.text()).replace(/^\uFEFF/, ""); };
  const dupe = (x) => /já cadastrado|já existe alguém/i.test(x.error || "");
  const show = (r, dry) => {
    const upd = r.results.filter((x) => x.ok && x.updated).length;
    const ok = r.results.filter((x) => x.ok && !x.updated).length, bad = r.results.filter((x) => !x.ok && !dupe(x)), dup = r.results.filter((x) => !x.ok && dupe(x));
    const parts = [];
    if (ok) parts.push(dry ? `<b>${ok}</b> novos vão ser cadastrados` : `<b>${ok}</b> novos cadastrados`);
    if (upd) parts.push(dry ? `<b>${upd}</b> já cadastrados vão receber o plano e a forma de pagamento desta lista` : `<b>${upd}</b> já cadastrados receberam o plano e a forma de pagamento`);
    if (dup.length) parts.push(`<b>${dup.length}</b> já estavam cadastrados e ficaram como estão`);
    if (bad.length) parts.push(`<b>${bad.length}</b> com problema (veja abaixo)`);
    const head = !ok && !upd && !bad.length && dup.length ? `Está tudo certo: todos já estavam cadastrados, nada a mudar.` : dry ? "Conferido:" : "Pronto:";
    out.innerHTML = `<div class="alert ${bad.length ? "red" : "green"}">${head}<br>${parts.join("<br>")}</div>
      ${bad.length ? `<ul class="results">${bad.map((x) => `<li class="bad">Linha ${x.line} (${esc(x.name || "?")}): ${esc(x.error)}</li>`).join("")}</ul>` : ""}
      ${dup.length ? `<details><summary class="note">Ver os ignorados</summary><ul class="results">${dup.map((x) => `<li>Linha ${x.line}: ${esc(x.name || "?")}</li>`).join("")}</ul></details>` : ""}`;
  };
  // manda em partes de 25 linhas (lista grande não estoura o tempo do servidor)
  const send = async (dryRun) => {
    const lines = f.text.value.split(/\r?\n/);
    const all = { results: [] };
    for (let i = 0; i < lines.length; i += 25) {
      out.innerHTML = `<div class="loading">${dryRun ? "Conferindo" : "Importando"}… ${Math.min(i + 25, lines.length)} de ${lines.length}</div>`;
      const part = lines.slice(i, i + 25);
      if (!part.join("").trim()) continue;
      const r = await api("POST", "/admin/import", { text: part.join("\n"), dryRun });
      for (const x of r.results) all.results.push({ ...x, line: x.line + i });
    }
    return all;
  };
  sh.querySelector("[data-act=check]").onclick = async () => {
    try { show(await send(true), true); } catch (e) { toast(e.message); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { show(await send(false), false); await refreshOwner(); }
    catch (err) { toast(err.message); }
  };
}

// ---------- mensagens editáveis ----------
function messagesSheet() {
  const cur = OWNER.data.messages || messageDefaults();
  const def = messageDefaults();
  const ex = exampleVars();
  const codeDesc = Object.fromEntries(CODES.map((c) => [c.code, c.desc]));
  const soonTag = ` <em class="soon">· quando a agenda entrar no app</em>`;
  const sh = openSheet("Mensagens", `
    <form class="form" id="msgf">
      <p class="note" style="margin:0">Mude o texto como quiser. Os <b>códigos</b> entre chaves o app troca sozinho para cada cliente: escreva <code>{cliente}</code> e o João recebe “João”. Toque num código para colocar onde está o cursor.</p>
      <h3 class="msg-group">Prazos</h3>
      ${SETTINGS.map((st) => `<label><span>${esc(st.label)}${st.soon ? soonTag : ""}</span>
        <span class="msg-num"><input type="number" inputmode="numeric" name="set_${st.id}" min="${st.min}" max="${st.max}" value="${cur.settings[st.id]}"> ${esc(st.unit)}</span></label>`).join("")}
      ${TEMPLATES.map((g) => `<h3 class="msg-group">${esc(g.group)}</h3>
        ${g.items.map((t) => `<div class="msg-item" data-mid="${t.id}">
          <label><span>${esc(t.title)}${t.soon ? soonTag : ""}</span><small class="note" style="margin:0;font-weight:400">${esc(t.when)}</small>
            <textarea name="txt_${t.id}" maxlength="${MAX_TEXT}" rows="4">${esc(cur.texts[t.id])}</textarea></label>
          <div class="msg-codes">${t.codes.map((c) => `<button type="button" class="chip neutral" data-code="${c}" title="${esc(codeDesc[c])}">${c}</button>`).join("")}</div>
          <div class="msg-preview"><small>Como o cliente vê:</small><div data-prev></div></div>
          <button type="button" class="linkbtn" data-reset>Voltar ao texto padrão</button>
        </div>`).join("")}`).join("")}
      <button class="btn block" type="submit">Salvar mensagens</button>
    </form>`);
  const f = sh.querySelector("#msgf");
  const prev = (item) => {
    const ta = item.querySelector("textarea");
    item.querySelector("[data-prev]").textContent = fill(ta.value, ex);
  };
  sh.querySelectorAll(".msg-item").forEach((item) => {
    const ta = item.querySelector("textarea");
    ta.oninput = () => prev(item);
    prev(item);
    item.querySelectorAll("[data-code]").forEach((b) => (b.onclick = () => {
      const a = ta.selectionStart ?? ta.value.length, z = ta.selectionEnd ?? a;
      ta.value = ta.value.slice(0, a) + b.dataset.code + ta.value.slice(z);
      ta.focus(); ta.setSelectionRange(a + b.dataset.code.length, a + b.dataset.code.length); prev(item);
    }));
    item.querySelector("[data-reset]").onclick = () => { ta.value = def.texts[item.dataset.mid]; prev(item); };
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const texts = {}, settings = {};
    TEMPLATES.forEach((g) => g.items.forEach((t) => (texts[t.id] = f[`txt_${t.id}`].value)));
    SETTINGS.forEach((st) => (settings[st.id] = f[`set_${st.id}`].value));
    try {
      OWNER.data.messages = await api("PUT", "/admin/messages", { texts, settings });
      toast("Mensagens salvas."); closeSheet();
    } catch (err) { toast(err.message); }
  };
}

// ---------- início ----------
(async function start() {
  try { CONFIG = { ...CONFIG, ...(await api("GET", "/config")) }; } catch {}
  if (CONFIG.preview) document.body.insertAdjacentHTML("afterbegin", `<div class="preview-bar">${CONFIG.moved ? "PRÉVIA FECHADA · só consulta · o app novo é o oficial" : "PRÉVIA DE TESTE · dados separados dos reais"}</div>`);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  render();
})();
