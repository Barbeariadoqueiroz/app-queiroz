// Service worker simples: guarda a "casca" do app para abrir rápido. Nunca guarda /api.
const CACHE = "queiroz-v91";
const SHELL = ["/", "/style.css?v=14", "/app.js?v=83", "/agenda.js?v=28", "/cliente.js?v=23", "/historico.js?v=2", "/avisos.js?v=3", "/dono-extras.js?v=18", "/barbeiro.js?v=16", "/dono-dinheiro.js?v=22", "/fotos.js?v=3", "/periodo.js?v=1", "/recibo.js?v=3", "/dono-avisos.js?v=9", "/messages.js?v=9", "/img/logo.png", "/img/icon-192.png", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Rede primeiro; se estiver sem internet, usa o que está guardado.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && (e.request.mode === "navigate" || SHELL.includes(url.pathname + url.search))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request.mode === "navigate" ? "/" : e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request.mode === "navigate" ? "/" : e.request))
  );
});

// Avisos no celular (push)
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Barbearia do Queiroz", { body: d.body || "", icon: "/img/icon-192.png", badge: "/img/icon-192.png", tag: d.tag, data: { url: d.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.location.origin)) { c.focus(); return c.navigate(url); }
    return self.clients.openWindow(url);
  }));
});
