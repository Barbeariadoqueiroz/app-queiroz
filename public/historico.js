// Histórico de cortes do cliente: último corte (fotos + anotação), visitas anteriores e observações da equipe.
// Aparece no horário do cliente (app do barbeiro e agenda do dono) e na ficha do cliente (dono). Sem valores.
import { shrink } from "/fotos.js?v=3";

let U;
export function initHistorico(ui) { U = ui; return { historyBlock, cutSheet, noteSheet }; }

const dBR = (date) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`;
const ago = (date) => {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const n = Math.round((Date.parse(hoje) - Date.parse(date)) / 864e5);
  return n <= 0 ? "hoje" : n === 1 ? "ontem" : n < 60 ? `há ${n} dias` : `há ${Math.round(n / 30)} meses`;
};
const fotoUrl = (id) => `/api/historico/foto/${encodeURIComponent(id)}`;
const fotos = (ids, big = false) => (ids.length ? `<div class="photos cut-photos${big ? " big" : ""}">${ids.map((id) => `<a class="ph" href="${fotoUrl(id)}" target="_blank" rel="noopener"><img src="${fotoUrl(id)}" alt="Foto do corte" loading="lazy"></a>`).join("")}</div>` : "");

/**
 * Bloco do histórico.
 * opts: { clientId, ref: "<data>~<horário>" (barbeiro), appt (horário aberto, para "Fotos e anotação deste corte"), reopen (reabre a folha de origem) }
 */
async function historyBlock(el, opts) {
  if (!el) return;
  el.innerHTML = `<div class="card hist-card"><div class="label">Histórico do cliente</div><div class="empty">Carregando…</div></div>`;
  let h;
  try {
    const q = opts.ref ? `?ref=${encodeURIComponent(opts.ref)}` : "";
    h = await U.api("GET", `/historico/cliente/${opts.clientId}${q}`);
  } catch (e) { el.innerHTML = `<div class="card hist-card"><div class="label">Histórico do cliente</div><p class="note">${U.esc(e.message)}</p></div>`; return; }
  const a = opts.appt;
  const thisCut = a ? h.visits.find((v) => v.apptId === a.id)?.cut : null;
  const prev = h.visits.filter((v) => !a || v.apptId !== a.id);
  const last = prev.find((v) => v.cut && (v.cut.note || v.cut.photos.length)) || null;
  const others = prev.filter((v) => v !== last);
  const canCut = a && a.status === "atendido" && (h.owner || a.barberId === h.meId);
  const consent = h.consent?.yes ? `<span class="chip ok">Foto autorizada</span>` : h.consent && h.consent.yes === false ? `<span class="chip off">Não quer foto</span>` : "";

  el.innerHTML = `<div class="card hist-card">
    <div class="plan-head"><div class="label">Histórico do cliente</div>${consent}</div>
    ${h.notes.length ? `<div class="hist-notes">${h.notes.map((n) => `<div class="alert hist-note"><b>📌 ${U.esc(n.text)}</b><small>${U.esc(n.by)} · ${dBR(n.at.slice(0, 10))}</small>
      ${h.owner || n.byId === h.meId ? `<button class="link-btn" data-delnote="${n.id}">apagar</button>` : ""}</div>`).join("")}</div>` : ""}
    ${last ? `<div class="hist-last"><div class="label" style="margin-top:6px">Último corte · ${dBR(last.date)} (${ago(last.date)}) com ${U.esc(last.barberName)}</div>
      <div style="font-weight:600;margin:2px 0 6px">${U.esc(last.serviceNames)}${last.who ? ` · ${U.esc(last.who)}` : ""}</div>
      ${last.cut.note ? `<div class="hist-cutnote">${U.esc(last.cut.note)}</div>` : ""}
      ${fotos(last.cut.photos, true)}</div>`
      : `<p class="note" style="margin:6px 0">${h.visits.length ? "Ainda sem foto ou anotação de corte. Ao finalizar, registre como ficou para o próximo barbeiro." : "Primeira vez (ou atendimentos ainda não registrados no app)."}</p>`}
    ${a && thisCut ? `<div class="hist-last"><div class="label" style="margin-top:8px">Este corte (${dBR(a.date)})</div>${thisCut.note ? `<div class="hist-cutnote">${U.esc(thisCut.note)}</div>` : ""}${fotos(thisCut.photos)}</div>` : ""}
    <div class="toolbar" style="margin:10px 0 0">
      ${canCut ? `<button class="btn small" data-hx="cut">${thisCut ? "Editar fotos e anotação" : "📷 Fotos e anotação deste corte"}</button>` : ""}
      <button class="btn small ghost" data-hx="note">+ Observação</button>
    </div>
    ${others.length ? `<details style="margin-top:10px"><summary style="cursor:pointer;font-weight:600">Atendimentos anteriores (${others.length})</summary>
      <ul class="history">${others.map((v) => `<li style="display:block"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${dBR(v.date)}</b>${v.legacy ? " (fase de teste)" : ""} · ${U.esc(v.barberName)}<small>${U.esc(v.serviceNames)}${v.who ? ` · ${U.esc(v.who)}` : ""}${v.durationMin ? ` · ${v.durationMin} min` : ""}</small></div></div>
        ${v.cut?.note ? `<div class="hist-cutnote small">${U.esc(v.cut.note)}</div>` : ""}${v.cut ? fotos(v.cut.photos) : ""}</li>`).join("")}</ul></details>` : ""}
  </div>`;
  // as folhas de foto/observação substituem a folha aberta: depois, reabre a de origem
  const redo = () => (opts.reopen ? opts.reopen() : historyBlock(el, opts));
  const cb = el.querySelector("[data-hx=cut]"); if (cb) cb.onclick = () => cutSheet(a, h, thisCut, redo, opts);
  el.querySelector("[data-hx=note]").onclick = () => noteSheet(h.client, opts, redo);
  el.querySelectorAll("[data-delnote]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.confirm !== "1") { b.dataset.confirm = "1"; b.textContent = "toque de novo para apagar"; return; }
    try { await U.api("DELETE", `/historico/nota/${opts.clientId}/${b.dataset.delnote}`, opts.ref ? { ref: opts.ref } : {}); U.toast("Observação apagada."); redo(); } catch (e) { U.toast(e.message); }
  }));
}

/** Folha para registrar fotos (até 3) e anotação do corte. Abre sozinha depois de Finalizar. */
async function cutSheet(a, h, cur, after, opts = {}) {
  if (!h) {
    try { h = await U.api("GET", `/historico/cliente/${a.clientId}${opts.ref ? `?ref=${encodeURIComponent(opts.ref)}` : ""}`); } catch (e) { U.toast(e.message); return; }
    cur = h.visits.find((v) => v.apptId === a.id)?.cut || null;
  }
  const refused = h.consent && h.consent.yes === false && h.consent.via === "cliente";
  const okFoto = !!h.consent?.yes;
  const st = { keep: [...(cur?.photos || [])], fresh: [], note: cur?.note || "", consent: okFoto };
  const sh = U.openSheet(`Como ficou o corte de ${a.clientName.split(" ")[0]}?`, `<div id="cutbox"></div>`);
  const box = sh.querySelector("#cutbox");
  const draw = () => {
    const n = st.keep.length + st.fresh.length;
    box.innerHTML = `<p class="note" style="margin-top:0">Fica no histórico do cliente para o próximo barbeiro manter o mesmo padrão. Só a equipe vê.</p>
      <label class="form"><span class="hint">Anotação: máquina, altura, tesoura, degradê, o que o cliente pediu</span>
        <textarea id="cn" maxlength="500" rows="4" placeholder="ex.: Degradê navalhado, máquina 0,5 na lateral e 2 em cima. Nuca quadrada. Não gosta da franja curta.">${U.esc(st.note)}</textarea></label>
      ${refused ? `<div class="alert">${U.esc(a.clientName.split(" ")[0])} não quer foto (escolheu no app). Salve só a anotação.</div>` : `
      <div class="label" style="margin-top:10px">Fotos (até 3)</div>
      <div class="photos" style="margin:6px 0">${st.keep.map((id) => `<span class="ph"><img src="${fotoUrl(id)}" alt=""><button type="button" data-rk="${id}" aria-label="Tirar foto">×</button></span>`).join("")}
        ${st.fresh.map((src, i) => `<span class="ph"><img src="${src}" alt=""><button type="button" data-rf="${i}" aria-label="Tirar foto">×</button></span>`).join("")}
        ${n < 3 ? `<label class="ph add">📷 Foto<input type="file" accept="image/*" capture="environment" hidden id="cf"></label><label class="ph add">Galeria<input type="file" accept="image/*" hidden id="cg"></label>` : ""}</div>
      ${okFoto ? `<p class="hint" style="margin:0">Cliente autorizou foto${h.consent.via === "cliente" ? " pelo app" : h.consent.by ? ` (registrado por ${U.esc(h.consent.by)})` : ""}.</p>`
        : `<label class="check card" style="margin-top:6px"><input type="checkbox" id="ck" ${st.consent ? "checked" : ""}> Perguntei e o cliente autorizou a foto do corte (só a equipe vê).</label>`}`}
      <div class="stack" style="margin-top:12px"><button class="btn block" id="sv">Salvar no histórico</button>
      <button class="btn ghost block" id="skip">${cur ? "Fechar" : "Agora não"}</button></div>`;
    const t = box.querySelector("#cn"); t.oninput = () => (st.note = t.value);
    const ck = box.querySelector("#ck"); if (ck) ck.onchange = () => (st.consent = ck.checked);
    box.querySelectorAll("[data-rk]").forEach((b) => (b.onclick = () => { st.keep = st.keep.filter((x) => x !== b.dataset.rk); draw(); }));
    box.querySelectorAll("[data-rf]").forEach((b) => (b.onclick = () => { st.fresh.splice(+b.dataset.rf, 1); draw(); }));
    box.querySelectorAll("#cf, #cg").forEach((inp) => (inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      if (!okFoto && !st.consent) { U.toast("Antes da foto, marque que o cliente autorizou."); inp.value = ""; return; }
      try { st.fresh.push(await shrink(f, 1000)); draw(); } catch (e) { U.toast(e.message); }
    }));
    box.querySelector("#skip").onclick = () => { U.closeSheet(); after?.(); };
    box.querySelector("#sv").onclick = async (e) => {
      const b = e.target; b.disabled = true; b.textContent = "Salvando…";
      try {
        await U.api("POST", `/historico/corte/${a.date}/${a.id}`, { note: st.note, keep: st.keep, photos: st.fresh, consent: st.consent });
        U.toast("Salvo no histórico do cliente."); U.closeSheet(); after?.();
      } catch (err) { U.toast(err.message); b.disabled = false; b.textContent = "Salvar no histórico"; }
    };
  };
  draw();
}

/** Observação da equipe (ex.: reclamação feita fora do app). */
function noteSheet(client, opts, after) {
  const sh = U.openSheet(`Observação sobre ${client.name.split(" ")[0]}`, `
    <p class="note" style="margin-top:0">Aparece em destaque para qualquer barbeiro que for atender, com o seu nome e a data. O cliente não vê.</p>
    <label class="form"><textarea id="nt" maxlength="300" rows="4" placeholder="ex.: Comentou comigo que achou a nuca alta da última vez. Deixar mais baixa."></textarea></label>
    <div class="stack" style="margin-top:10px"><button class="btn block" id="sv">Salvar observação</button></div>`);
  sh.querySelector("#sv").onclick = async (e) => {
    const b = e.target; b.disabled = true;
    try {
      await U.api("POST", `/historico/nota/${opts.clientId}`, { text: sh.querySelector("#nt").value, ...(opts.ref ? { ref: opts.ref } : {}) });
      U.toast("Observação salva."); U.closeSheet(); after?.();
    } catch (err) { U.toast(err.message); b.disabled = false; }
  };
}
