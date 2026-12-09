// Service worker simples: guarda a "casca" do app para abrir rápido. Nunca guarda /api.
const CACHE = "queiroz-v11";
const SHELL = ["/", "/style.css?v=7", "/app.js?v=9", "/agenda.js?v=2", "/cliente.js?v=1", "/dono-extras.js?v=1", "/barbeiro.js?v=1", "/dono-dinheiro.js?v=1", "/messages.js?v=5", "/img/logo.png", "/img/icon-192.png", "/manifest.webmanifest"];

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
