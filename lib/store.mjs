// Camada de dados. Hoje usa Netlify Blobs (chave/valor, sem custo extra no plano grátis).
// Tudo passa por aqui para que a troca por Postgres (quando a agenda entrar no app) seja num lugar só.
//
// Chaves:
//   users/<id>                       cliente ou dono
//   phones/<5521999998888>           -> { id }
//   access/<token>                   link de primeiro acesso / redefinir código
//   attempts/<phone>                 tentativas de login (trava após erros)
//   charges/<order_nsu>              link de pagamento criado na InfinitePay
//   charge-by/<userId>/<cycle>       -> { order_nsu } (reaproveita o link do mês)
//   payments/<cycle>/<userId>/<id>   pagamento confirmado (id = transaction_nsu ou manual-...)
//   settings/messages                textos e prazos das mensagens (Painel > Mensagens)
//   webhook-log/<ts>                 registro bruto dos avisos recebidos (auditoria)
// Reservado para a próxima etapa: barbers/<id>, appointments/<data>/<id>.

let backend = null;

function memoryBackend() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async set(k, v) { m.set(k, structuredClone(v)); },
    async del(k) { m.delete(k); },
    async list(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)).sort(); },
    _map: m,
  };
}

async function blobsBackend() {
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name: "queiroz", consistency: "strong" });
  return {
    async get(k) { return s.get(k, { type: "json" }); },
    async set(k, v) { await s.setJSON(k, v); },
    async del(k) { await s.delete(k); },
    async list(prefix) { const { blobs } = await s.list({ prefix }); return blobs.map((b) => b.key).sort(); },
  };
}

export async function db() {
  // Blobs: abre a cada pedido (a credencial da Netlify muda a cada pedido e a antiga expira).
  if (process.env.QUEIROZ_MEMORY_STORE === "1") return (backend ||= memoryBackend());
  return blobsBackend();
}

export function _useMemoryStore() { backend = memoryBackend(); return backend; }
