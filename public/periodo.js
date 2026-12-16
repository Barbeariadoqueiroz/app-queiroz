// Seletor de período (de / até) com calendário: roda o mês e toca no dia. Atalhos: esta semana, semana passada,
// este mês, mês passado e mês do plano (dia 8 ao dia 7). Abre por cima da tela, sem depender do resto do app.
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`; // m = 1..12
const parse = (s) => s.split("-").map(Number);
const todayISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const addD = (s, n) => { const [y, m, d] = parse(s); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dow = (s) => { const [y, m, d] = parse(s); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const fmtBR = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : "");
const fmtLong = (s) => `${SEM[dow(s)]}, ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

export function shortcuts(t = todayISO()) {
  const [y, m, d] = parse(t);
  const ws = addD(t, -dow(t));
  const pm = m === 1 ? [y - 1, 12] : [y, m - 1];
  const planStart = d >= 8 ? iso(y, m, 8) : iso(pm[0], pm[1], 8);
  return [
    ["Esta semana", ws, t],
    ["Semana passada", addD(ws, -7), addD(ws, -1)],
    ["Este mês", iso(y, m, 1), t],
    ["Mês passado", iso(pm[0], pm[1], 1), iso(pm[0], pm[1], lastDay(pm[0], pm[1]))],
    ["Mês do plano", planStart, t],
  ];
}

/** Botão que mostra o período escolhido. */
export function periodButton(from, to, id = "per") {
  return `<button type="button" class="btn ghost block per-btn" id="${id}">📅 ${fmtBR(from)} a ${fmtBR(to)} <span style="opacity:.6">▾</span></button>`;
}

/** Abre o seletor. onPick(from, to) é chamado ao tocar em Selecionar ou num atalho. */
export function openPeriod({ from, to } = {}, onPick) {
  let a = from || todayISO(), b = to || a, picking = null; // picking: "fim" depois do 1º toque
  let [vy, vm] = parse(a);
  const bg = document.createElement("div"); bg.className = "sheet-bg"; bg.style.zIndex = 40;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.onclick = (e) => { if (e.target === bg) close(); };
  const draw = () => {
    const first = dow(iso(vy, vm, 1)), n = lastDay(vy, vm), t = todayISO();
    const cells = []; for (let i = 0; i < first; i++) cells.push(`<span></span>`);
    for (let d = 1; d <= n; d++) {
      const s = iso(vy, vm, d); const inR = s >= a && s <= b; const edge = s === a || s === b;
      cells.push(`<button type="button" class="per-d ${inR ? "in" : ""} ${edge ? "edge" : ""} ${s === t ? "today" : ""}" data-d="${s}">${d}</button>`);
    }
    bg.innerHTML = `<div class="sheet per-sheet" role="dialog" aria-label="Escolher período">
      <div class="sheet-head"><b>Escolha o período</b><button type="button" data-x aria-label="Fechar">×</button></div>
      <div class="per-sc">${shortcuts().map(([l, f, e]) => `<button type="button" class="per-scb" data-f="${f}" data-e="${e}"><b>${l}</b><small>${fmtBR(f)} a ${fmtBR(e)}</small></button>`).join("")}</div>
      <div class="per-range"><div class="${picking === "fim" ? "" : "on"}"><small>De</small><b>${fmtLong(a)}</b></div><div class="${picking === "fim" ? "on" : ""}"><small>Até</small><b>${fmtLong(b)}</b></div></div>
      <p class="note" style="margin:4px 0 8px">${picking === "fim" ? "Agora toque no último dia." : "Toque no primeiro dia e depois no último."}</p>
      <div class="per-nav"><button type="button" class="btn small ghost" data-nav="-1" aria-label="Mês anterior">‹</button><b>${MESES[vm - 1][0].toUpperCase() + MESES[vm - 1].slice(1)} de ${vy}</b><button type="button" class="btn small ghost" data-nav="1" aria-label="Próximo mês">›</button></div>
      <div class="per-grid">${SEM.map((s) => `<span class="per-h">${s}</span>`).join("")}${cells.join("")}</div>
      <button type="button" class="btn block" data-ok style="margin-top:12px">Selecionar</button></div>`;
    bg.querySelector("[data-x]").onclick = close;
    bg.querySelectorAll("[data-nav]").forEach((x) => (x.onclick = () => { vm += Number(x.dataset.nav); if (vm < 1) { vm = 12; vy--; } if (vm > 12) { vm = 1; vy++; } draw(); }));
    bg.querySelectorAll("[data-d]").forEach((x) => (x.onclick = () => {
      const s = x.dataset.d;
      if (picking !== "fim") { a = s; b = s; picking = "fim"; }
      else { if (s < a) { b = a; a = s; } else b = s; picking = null; }
      draw();
    }));
    bg.querySelectorAll("[data-f]").forEach((x) => (x.onclick = () => { close(); onPick(x.dataset.f, x.dataset.e); }));
    bg.querySelector("[data-ok]").onclick = () => { close(); onPick(a, b); };
  };
  draw();
}

/** Liga o botão (periodButton) ao seletor. */
export function bindPeriod(root, id, get, onPick) {
  const btn = root.querySelector(`#${id}`);
  if (btn) btn.onclick = () => { const { from, to } = get(); openPeriod({ from, to }, onPick); };
}
