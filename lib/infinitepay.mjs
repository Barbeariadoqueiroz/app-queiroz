// Integração com o Checkout Integrado da InfinitePay.
// Docs: https://www.infinitepay.io/checkout-documentacao
// - Criar link: POST /links com handle (InfiniteTag), itens em centavos, order_nsu, redirect_url, webhook_url.
// - O webhook NÃO tem assinatura: todo aviso é conferido em POST /payment_check antes de dar baixa.
// - Sem recorrência: um link por cliente por mês.

const API = "https://api.checkout.infinitepay.io";

function findUrl(obj) {
  if (!obj || typeof obj !== "object") return null;
  for (const k of ["url", "link", "checkout_url", "payment_url", "invoice_url"]) {
    if (typeof obj[k] === "string" && obj[k].startsWith("http")) return obj[k];
  }
  for (const v of Object.values(obj)) {
    if (typeof v === "string" && /^https:\/\/\S*infinite/i.test(v)) return v;
    if (v && typeof v === "object") { const u = findUrl(v); if (u) return u; }
  }
  return null;
}

export async function createCheckoutLink({ handle, apiKey, description, price, orderNsu, redirectUrl, webhookUrl, customer, fetchImpl = fetch }) {
  const body = {
    handle,
    items: [{ description, price, quantity: 1 }],
    order_nsu: orderNsu,
    redirect_url: redirectUrl,
    webhook_url: webhookUrl,
  };
  if (customer) {
    body.customer = {};
    if (customer.name) body.customer.name = customer.name;
    if (customer.phone) body.customer.phone_number = `+${customer.phone}`;
  }
  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    // Com a chave dá para limitar a um pagamento por link.
    headers["X-Api-Key"] = apiKey;
    body.options = { single_payment: true };
  }
  const res = await fetchImpl(`${API}/links`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  const url = findUrl(json) || (text.trim().startsWith("http") ? text.trim() : null);
  if (!res.ok || !url) {
    throw new Error(`InfinitePay /links falhou (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  return { url, raw: json };
}

export async function checkPayment({ handle, apiKey, orderNsu, transactionNsu, slug, fetchImpl = fetch }) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["X-Api-Key"] = apiKey;
  const res = await fetchImpl(`${API}/payment_check`, {
    method: "POST", headers,
    body: JSON.stringify({ handle, order_nsu: orderNsu, transaction_nsu: transactionNsu, slug }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok || !json) throw new Error(`InfinitePay /payment_check falhou (HTTP ${res.status}): ${text.slice(0, 300)}`);
  return json; // { success, paid, amount, paid_amount, installments, capture_method }
}
