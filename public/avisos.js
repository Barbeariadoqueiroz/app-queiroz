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
  await api("POST", "/push/subscribe", { subscription: sub.toJSON() });
  await api("POST", "/push/test").catch(() => {});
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
  if (compact && (st === "ativo" || st === "sem-suporte" || st === "bloqueado" || localStorage.getItem("avisos-depois"))) { el.innerHTML = ""; return; }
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
      if (b.dataset.p === "later") { localStorage.setItem("avisos-depois", "1"); el.innerHTML = ""; return; }
      b.disabled = true;
      if (b.dataset.p === "on") { await enablePush(U.api); U.toast("Avisos ligados. Mandei um de teste."); }
      else { await disablePush(U.api); U.toast("Avisos desligados."); }
      pushCard(el, U, { compact: false });
    } catch (e) { b.disabled = false; U.toast(e.message); }
  }));
}
