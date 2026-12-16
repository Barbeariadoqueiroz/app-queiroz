// "Ativar avisos no celular": pede permissão, inscreve no push e manda um aviso de teste.
// iPhone só recebe aviso com o app instalado na Tela de Início (e aberto por ela).
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function pushState() {
  if (!supported()) return isIOS() && !standalone() ? "ios-instalar" : "sem-suporte";
  if (Notification.permission === "denied") return "bloqueado";
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return sub ? "ativo" : "desligado";
}

export async function enablePush(api) {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Você não permitiu os avisos. Dá para liberar nos ajustes do celular.");
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api("GET", "/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
  const r = await api("POST", "/push/subscribe", { subscription: sub.toJSON() });
  await api("POST", "/push/test").catch(() => {});
  return r?.bonus || 0;
}

export async function disablePush(api) {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await api("POST", "/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}

/** Cartão para colocar em qualquer tela. compact = só aparece se ainda não estiver ativo. */
export async function pushCard(el, U, { compact = false } = {}) {
  if (!el) return;
  let st; try { st = await pushState(); } catch { st = "sem-suporte"; }
  if (compact && (st === "ativo" || st === "sem-suporte" || st === "bloqueado" || Date.now() < Number(localStorage.getItem("avisos-adiar-ate") || 0))) { el.innerHTML = ""; return; }
  const txt = {
    ativo: `<p style="margin:6px 0 10px">✓ Avisos ligados neste celular: lembrete antes do horário, pedido de avaliação e novidades.</p><button class="btn small ghost" data-p="off">Desligar avisos</button>`,
    desligado: `<p style="margin:6px 0 10px">Receba lembrete antes do seu horário e aviso quando sair algo para você.</p><div class="toolbar" style="margin:0"><button class="btn small" data-p="on">Ativar avisos</button>${compact ? `<button class="btn small ghost" data-p="later">Agora não</button>` : ""}</div>`,
    bloqueado: `<p style="margin:6px 0 0">Os avisos estão bloqueados neste celular. Para ligar: Ajustes do celular › Notificações › libere para este app (ou para o navegador).</p>`,
    "ios-instalar": `<p style="margin:6px 0 0">No iPhone, os avisos só funcionam com o app na Tela de Início: toque em <b>Compartilhar</b> (quadrado com seta) › <b>Adicionar à Tela de Início</b>. Depois abra o app pelo ícone e ative aqui.</p>`,
    "sem-suporte": `<p style="margin:6px 0 0">Este navegador não recebe avisos. Tente pelo Chrome (Android) ou pelo app instalado na Tela de Início (iPhone).</p>`,
  }[st];
  el.innerHTML = `<section class="card"><div class="label">Avisos no celular</div>${txt}</section>`;
  el.querySelectorAll("[data-p]").forEach((b) => (b.onclick = async () => {
    try {
      if (b.dataset.p === "later") { localStorage.setItem("avisos-adiar-ate", String(Date.now() + 20 * 3600e3)); el.innerHTML = ""; return; }
      b.disabled = true;
      if (b.dataset.p === "on") { const bonus = await enablePush(U.api); U.toast(bonus ? `Avisos ligados! Você ganhou ${bonus} pontos.` : "Avisos ligados. Mandei um de teste."); }
      else { await disablePush(U.api); U.toast("Avisos desligados."); }
      pushCard(el, U, { compact: false });
    } catch (e) { b.disabled = false; U.toast(e.message); }
  }));
}

/**
 * Janela que aparece sozinha ao abrir o app quando os avisos ainda não estão ligados.
 * Não trava o app: "Agora não" esconde por X dias (o dono escolhe em Mensagens; padrão 1 = 1x por dia).
 */
export async function pushPrompt(U, days = 1, text = "", bonus = 0) {
  if (!days || sessionStorage.getItem("avisos-perguntou")) return;
  const until = Number(localStorage.getItem("avisos-adiar-ate") || 0);
  if (Date.now() < until) return;
  let st; try { st = await pushState(); } catch { return; }
  if (st !== "desligado" && st !== "ios-instalar") return;
  if (document.querySelector(".sheet")) return;
  sessionStorage.setItem("avisos-perguntou", "1");
  const body = st === "desligado"
    ? `<p style="margin-top:0;font-size:17px">${(text || "Quer receber avisos da barbearia no celular? Você recebe bônus, cupons de desconto, novidades e o lembrete antes do seu horário.").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}</p>
       <div class="stack"><button class="btn block" data-pp="on">${bonus ? `Sim, quero ganhar ${bonus} pontos` : "Sim, quero receber"}</button><button class="btn ghost block" data-pp="later">Agora não</button></div>`
    : `<p style="margin-top:0;font-size:17px">Para receber os avisos no iPhone, falta um passo:</p>
       <ol style="margin:0 0 14px;padding-left:20px;line-height:1.6"><li>Toque em <b>Compartilhar</b> (o quadrado com a seta, embaixo na tela)</li><li>Toque em <b>Adicionar à Tela de Início</b></li><li>Abra o app pelo ícone novo e toque em <b>Sim, quero receber</b></li></ol>
       <div class="stack"><button class="btn block" data-pp="ok">Entendi</button><button class="btn ghost block" data-pp="later">Agora não</button></div>`;
  const sh = U.openSheet("Avisos no celular", body);
  sh.querySelectorAll("[data-pp]").forEach((b) => (b.onclick = async () => {
    const act = b.dataset.pp;
    if (act === "later" || act === "ok") { localStorage.setItem("avisos-adiar-ate", String(Date.now() + days * 24 * 3600e3 - 4 * 3600e3)); U.closeSheet(); return; }
    b.disabled = true;
    try { const bonus = await enablePush(U.api); U.closeSheet(); U.toast(bonus ? `Avisos ligados! Você ganhou ${bonus} pontos.` : "Avisos ligados. Mandei um de teste."); const c = document.getElementById("pushhere"); if (c) pushCard(c, U, { compact: true }); }
    catch (e) { b.disabled = false; U.toast(e.message); }
  }));
}
