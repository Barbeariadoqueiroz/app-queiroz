// Servidor local de teste: banco em memória e InfinitePay simulada. NÃO é usado em produção.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
process.env.SESSION_SECRET ||= "dev-".repeat(10);
process.env.OWNER_SETUP_TOKEN ||= "setup-dev";
process.env.INFINITEPAY_HANDLE ||= "teste-local";
process.env.QUEIROZ_MEMORY_STORE = "1";
process.env.ALLOW_FAKE_DATE = "1";
const { handleApi } = await import("../lib/api.mjs");
const PORT = Number(process.env.PORT || 8888);
const ROOT = path.resolve(import.meta.dirname, "../public");
const HOJE = process.env.HOJE || "";
const paidFake = new Map();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.endsWith("/links")) { const b = JSON.parse(init.body); paidFake.set(b.order_nsu, b); return new Response(JSON.stringify({ url: `http://localhost:${PORT}/fake-checkout?o=${encodeURIComponent(b.order_nsu)}` })); }
  if (u.endsWith("/payment_check")) { const b = JSON.parse(init.body); const ok = paidFake.get(b.order_nsu)?.paid; return new Response(JSON.stringify({ success: true, paid: !!ok, amount: paidFake.get(b.order_nsu)?.items[0].price, paid_amount: paidFake.get(b.order_nsu)?.items[0].price, capture_method: "pix" })); }
  return realFetch(url, init);
};
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/fake-checkout") {
    const o = url.searchParams.get("o"); const b = paidFake.get(o); b.paid = true;
    const tx = "tx-" + Date.now();
    await handleApi(new Request(`http://localhost:${PORT}/api/webhook/infinitepay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order_nsu: o, transaction_nsu: tx, invoice_slug: "slug-" + tx, receipt_url: "https://exemplo/comprovante" }) }));
    res.writeHead(302, { location: `${b.redirect_url}?order_nsu=${encodeURIComponent(o)}&transaction_nsu=${tx}&slug=slug-${tx}&capture_method=pix` }); return res.end();
  }
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const headers = new Headers(req.headers); if (HOJE && !headers.get("x-hoje")) headers.set("x-hoje", HOJE);
    const r = await handleApi(new Request(url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    const h = {}; r.headers.forEach((v, k) => (h[k] = v)); if (h["set-cookie"]) h["set-cookie"] = h["set-cookie"].replace("; Secure", "");
    res.writeHead(r.status, h); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let f = path.join(ROOT, url.pathname);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try { const st = await fs.stat(f); if (st.isDirectory()) throw 0; } catch { f = path.join(ROOT, "index.html"); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); res.end(await fs.readFile(f));
}).listen(PORT, () => console.log("dev em http://localhost:" + PORT));
