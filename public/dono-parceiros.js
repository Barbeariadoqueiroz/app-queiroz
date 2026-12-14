// Painel do dono: cupons de parceiro. Cria um cupom para um lugar (loja, academia, bar...), gera o QR Code para
// imprimir no cartão e acompanha quantos clientes novos cada parceiro trouxe.
import qrcode from "/vendor/qrcode.js?v=1";
let U;
export function initDonoParceiros(ui) { U = ui; return { ownerPartners }; }

const cents = (v) => Math.round(Number(String(v || "").replace(/\./g, "").replace(",", ".")) * 100) || 0;
const dBR = (d) => (d ? d.split("-").reverse().join("/") : "");
const dt = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const linkOf = (p) => `${location.origin}/c/${p.code}`;

/** Desenha o QR Code num canvas (com margem branca, para qualquer celular ler). */
function qrCanvas(text, px = 640) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, cell = Math.floor(px / (n + quiet * 2)), size = cell * (n + quiet * 2);
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
  return c;
}

/** Imagem pronta para o cartão: QR + nome do parceiro + desconto + código para digitar. */
function cardImage(p) {
  const qr = qrCanvas(linkOf(p), 600);
  const W = 720, H = qr.height + 300;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.fillStyle = "#000"; g.textAlign = "center";
  g.font = "700 40px Inter, system-ui, sans-serif"; g.fillText("Barbearia do Queiroz", W / 2, 64);
  g.font = "500 28px Inter, system-ui, sans-serif"; g.fillText(`Presente de ${p.partner}`, W / 2, 108);
  g.drawImage(qr, (W - qr.width) / 2, 130);
  g.font = "700 32px Inter, system-ui, sans-serif"; g.fillText(p.label, W / 2, qr.height + 180, W - 40);
  g.font = "500 26px Inter, system-ui, sans-serif"; g.fillText(`Aponte a câmera ou digite o código ${p.code}`, W / 2, qr.height + 228, W - 40);
  g.fillText("Só para quem ainda não é cliente", W / 2, qr.height + 268, W - 40);
  return c;
}

function qrSheet(p) {
  const sh = U.openSheet(`QR Code · ${p.partner}`, `<div id="qrbox" style="text-align:center"></div>
    <p class="note" style="text-align:center">Código para digitar: <b>${U.esc(p.code)}</b></p>
    <input id="lk" readonly value="${U.esc(linkOf(p))}" style="width:100%;border:1px solid var(--field-line);border-radius:10px;padding:11px 12px;font-size:14px;background:var(--surface);color:var(--ink)">
    <div style="display:grid;gap:10px;margin-top:12px">
      <a class="btn block" id="dl" download="cupom-${U.esc(p.code)}.png">Baixar imagem para imprimir</a>
      <button class="btn ghost block" id="cp">Copiar link</button>
      <a class="btn ghost block" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${p.label} na Barbearia do Queiroz (presente de ${p.partner}). Faça seu cadastro aqui: ${linkOf(p)}`)}">Mandar o link no WhatsApp</a>
    </div>
    <p class="hint" style="margin-top:10px">Dica: imprima e leia o QR com o seu celular antes de mandar fazer muitos cartões.</p>`);
  const img = cardImage(p);
  const view = document.createElement("img"); view.src = img.toDataURL("image/png"); view.alt = `QR Code do cupom ${p.code}`;
  view.style.cssText = "width:100%;max-width:320px;border-radius:12px;border:1px solid var(--field-line)";
  sh.querySelector("#qrbox").appendChild(view);
  sh.querySelector("#dl").href = view.src;
  sh.querySelector("#cp").onclick = async () => { try { await navigator.clipboard.writeText(linkOf(p)); U.toast("Link copiado."); } catch { sh.querySelector("#lk").select(); } };
}

function peopleSheet(p) {
  U.openSheet(`Quem veio · ${p.partner}`, p.people.length
    ? `<p class="note" style="margin-top:0">${p.people.length} cadastro${p.people.length === 1 ? "" : "s"}, ${p.usedCount} já usou o desconto.</p>
      ${p.people.map((x) => `<div class="row"><span>${U.esc(x.name)}<br><small>cadastrou em ${dt(x.at)}</small></span><small>${x.used ? "✂️ já cortou" : x.expires ? `cupom até ${dBR(x.expires)}` : ""}</small></div>`).join("")}`
    : `<p class="note">Ninguém se cadastrou por este cupom ainda.</p>`);
}

async function ownerPartners(el) {
  const [r, ag] = await Promise.all([U.api("GET", "/admin/promos"), U.api("GET", "/admin/agenda-settings")]);
  const services = ag.services.filter((s) => s.active);
  const corte = services.find((s) => /corte/i.test(s.name));
  const f = { partner: "", code: "", kind: "valor", value: "10", applies: corte ? `svc:${corte.id}` : "servicos", maxUses: "50", until: "", days: "30" };
  /** Quanto o cliente paga com o desconto (atualiza enquanto digita, sem redesenhar a tela). */
  const leftHint = () => {
    const svc = f.applies.startsWith("svc:") ? services.find((s) => `svc:${s.id}` === f.applies) : null;
    const v = f.kind === "pct" ? Number(f.value) || 0 : cents(f.value);
    if (!svc || !v) return "";
    const left = f.kind === "pct" ? svc.price - Math.round((svc.price * Math.min(v, 100)) / 100) : Math.max(0, svc.price - v);
    return `O cliente paga <b>${U.brl(left)}</b> no ${U.esc(svc.name)} (em vez de ${U.brl(svc.price)}).`;
  };
  const draw = () => {
    el.innerHTML = `<h2 class="page-h">Cupons de parceiro (QR Code)</h2>
      <p class="note" style="margin-top:0">Crie um cupom para um lugar parceiro, imprima o QR Code no cartão e deixe lá. Quem ainda não é cliente lê o QR, faz o cadastro sozinho e o desconto já aparece no primeiro agendamento.</p>
      <div class="card"><div class="label">Novo cupom de parceiro</div><div class="form" style="margin-top:8px">
        <label>Parceiro ou lugar<input id="pn" maxlength="40" value="${U.esc(f.partner)}" placeholder="ex.: Loja do João"></label>
        <div class="two"><label>Tipo<select id="pk"><option value="valor" ${f.kind === "valor" ? "selected" : ""}>R$ de desconto</option><option value="pct" ${f.kind === "pct" ? "selected" : ""}>% de desconto</option></select></label>
          <label>${f.kind === "pct" ? "Quantos %" : "Quantos reais"}<input id="pv" inputmode="decimal" value="${U.esc(f.value)}"></label></div>
        <label>Vale em<select id="pa"><option value="servicos" ${f.applies === "servicos" ? "selected" : ""}>Qualquer serviço</option>
          ${services.map((s) => `<option value="svc:${s.id}" ${f.applies === `svc:${s.id}` ? "selected" : ""}>${U.esc(s.name)} (${U.brl(s.price)})</option>`).join("")}</select></label>
        <p class="hint" id="pleft" style="margin:0">${leftHint()}</p>
        <div class="two"><label>Quantas pessoas no máximo<input id="pm" type="number" min="1" max="1000" value="${U.esc(f.maxUses)}"></label>
          <label>Dá para se cadastrar até <span class="hint">vazio = sem data</span><input id="pu" type="date" min="${r.today}" value="${U.esc(f.until)}"></label></div>
        <div class="two"><label>Depois do cadastro, vale por (dias)<input id="pd" type="number" min="1" max="90" value="${U.esc(f.days)}"></label>
          <label>Código <span class="hint">opcional; vazio = o app cria</span><input id="pc" maxlength="16" value="${U.esc(f.code)}" placeholder="ex.: JOAO10" style="text-transform:uppercase"></label></div>
        <p class="hint" style="margin:0">Só vale para celular que nunca foi cadastrado na barbearia, uma vez por pessoa. Não tem confirmação por SMS: por isso o limite de pessoas e a data final ajudam a evitar abuso.</p>
        <button class="btn" id="pcreate">Criar cupom e gerar QR Code</button>
      </div></div>
      <div class="card"><div class="label">Seus cupons de parceiro</div>
        ${r.promos.map((p) => `<div class="row" style="align-items:flex-start;flex-wrap:wrap;gap:8px"><span style="flex:1;min-width:200px"><b>${U.esc(p.partner)}</b> · <code>${U.esc(p.code)}</code><br>
            <small>🎟️ ${U.esc(p.label)} · ${p.uses || 0} de ${p.maxUses} cadastros · ${p.usedCount} já usou${p.until ? ` · até ${dBR(p.until)}` : ""}</small>
            ${p.problem ? `<br><span class="chip ${p.active ? "warn" : "off"}">${p.active ? "Não vale agora" : "Pausado"}</span> <small>${U.esc(p.problem)}</small>` : `<br><span class="chip ok">Valendo</span>`}</span>
          <span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" data-qr="${p.id}">QR Code</button><button class="btn small ghost" data-people="${p.id}">Quem veio (${p.people.length})</button>
            <button class="btn small ghost" data-more="${p.id}">+50 vagas</button><button class="btn small ghost" data-toggle="${p.id}">${p.active ? "Pausar" : "Reativar"}</button></span></div>`).join("") || `<p class="note">Nenhum cupom de parceiro ainda.</p>`}
      </div>`;
    const read = () => {
      const q = (id) => el.querySelector(id).value;
      Object.assign(f, { partner: q("#pn"), kind: q("#pk"), value: q("#pv"), applies: q("#pa"), maxUses: q("#pm"), until: q("#pu"), days: q("#pd"), code: q("#pc") });
    };
    el.querySelectorAll("#pk, #pa").forEach((x) => (x.onchange = () => { read(); draw(); }));
    el.querySelector("#pv").oninput = () => { read(); el.querySelector("#pleft").innerHTML = leftHint(); };
    el.querySelector("#pcreate").onclick = async (e) => {
      read(); const btn = e.currentTarget; btn.disabled = true;
      try {
        const x = await U.api("POST", "/admin/promos", { partner: f.partner, code: f.code, kind: f.kind, value: f.kind === "pct" ? Number(f.value) : cents(f.value), appliesTo: f.applies, maxUses: Number(f.maxUses), until: f.until || null, validDays: Number(f.days) });
        U.toast("Cupom criado.");
        await ownerPartners(el);
        qrSheet(x.promo);
      } catch (err) { btn.disabled = false; U.toast(err.message); }
    };
    const find = (id) => r.promos.find((p) => p.id === id);
    el.querySelectorAll("[data-qr]").forEach((b) => (b.onclick = () => qrSheet(find(b.dataset.qr))));
    el.querySelectorAll("[data-people]").forEach((b) => (b.onclick = () => peopleSheet(find(b.dataset.people))));
    el.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = async () => {
      const p = find(b.dataset.toggle);
      try { await U.api("PATCH", `/admin/promos/${p.id}`, { active: !p.active }); U.toast(p.active ? "Cupom pausado." : "Cupom reativado."); ownerPartners(el); } catch (err) { U.toast(err.message); }
    }));
    el.querySelectorAll("[data-more]").forEach((b) => (b.onclick = async () => {
      const p = find(b.dataset.more);
      try { await U.api("PATCH", `/admin/promos/${p.id}`, { maxUses: Math.min(1000, p.maxUses + 50) }); U.toast("Mais 50 vagas."); ownerPartners(el); } catch (err) { U.toast(err.message); }
    }));
  };
  draw();
}
