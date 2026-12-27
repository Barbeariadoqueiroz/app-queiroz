// Camada de dados. Hoje usa Netlify Blobs (chave/valor, sem custo extra no plano grátis).
// Tudo passa por aqui para que a troca por Postgres (quando a agenda entrar no app) seja num lugar só.
//
// Chaves:
//   users/<id>                       cliente ou dono
//   phones/<5521999998888>           -> { id }
//   access/<token>                   link de primeiro acesso / redefinir código
//   attempts/<phone>                 tentativas de login (trava após erros)
//   attempts-ip/<resumo do IP>       tentativas de login por rede
//   meta/last-backup                 quando rodou a última cópia de segurança diária
//   charges/<order_nsu>              link de pagamento criado na InfinitePay
//   charge-by/<userId>/<cycle>       -> { order_nsu } (reaproveita o link do mês)
//   payments/<cycle>/<userId>/<id>   pagamento confirmado (id = transaction_nsu ou manual-...)
//   settings/messages                textos e prazos das mensagens (Painel > Mensagens)
//   webhook-log/<ts>                 registro bruto dos avisos recebidos (auditoria)
//   settings/agenda                  serviços, horário da barbearia, regras da agenda
//   team/<id>                        índice de quem atende (barbeiros e o dono, se atende)
//   days/<AAAA-MM-DD>                agenda do dia inteira: agendamentos e bloqueios (gravação com etag)
//   client-appts/<uid>/<data>/<id>   índice dos agendamentos de cada cliente

let backend = null;

function memoryBackend() {
  const m = new Map();
  const etags = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async set(k, v) { m.set(k, structuredClone(v)); etags.set(k, (etags.get(k) || 0) + 1); },
    async del(k) { m.delete(k); },
    async list(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)).sort(); },
    // Leitura com versão (etag) e gravação condicional, para dois aparelhos não marcarem o mesmo horário.
    async getVersioned(k) { return m.has(k) ? { value: structuredClone(m.get(k)), etag: String(etags.get(k)) } : { value: null, etag: null }; },
    async setIf(k, v, etag) {
      const cur = m.has(k) ? String(etags.get(k)) : null;
      if (cur !== (etag || null)) return false;
      m.set(k, structuredClone(v)); etags.set(k, (etags.get(k) || 0) + 1); return true;
    },
    _map: m,
  };
}

async function blobsBackend(name) {
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return {
    async get(k) { return s.get(k, { type: "json" }); },
    async set(k, v) { await s.setJSON(k, v); },
    async del(k) { await s.delete(k); },
    async list(prefix) { const { blobs } = await s.list({ prefix }); return blobs.map((b) => b.key).sort(); },
    async getVersioned(k) {
      const r = await s.getWithMetadata(k, { type: "json" });
      return r ? { value: r.data, etag: r.etag } : { value: null, etag: null };
    },
    async setIf(k, v, etag) {
      const r = await s.setJSON(k, v, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
      return !!r?.modified;
    },
  };
}

/**
 * Banco de dados. Produção usa o store "queiroz" (dados reais).
 * Prévias (deploy preview / rascunho) usam o store "queiroz-previa", separado: testar a prévia nunca mexe nos dados reais.
 */
export async function db(preview = false) {
  if (process.env.QUEIROZ_MEMORY_STORE === "1") return (backend ||= memoryBackend());
  // Sem guardar entre pedidos: a Netlify troca a credencial do Blobs a cada pedido e a antiga expira
  // ("Failed to decode token: Token expired"). Criar o acesso a cada pedido é barato.
  return blobsBackend(preview ? "queiroz-previa" : "queiroz");
}

export function _useMemoryStore() { backend = memoryBackend(); backupBackend = null; return backend; }

let backupBackend = null;
/** Store separado só para as cópias de segurança (backup diário). */
export async function backupDb() {
  if (process.env.QUEIROZ_MEMORY_STORE === "1") return (backupBackend ||= memoryBackend());
  return blobsBackend("queiroz-backup");
}

/** Lê, altera e grava uma chave com controle de versão. Tenta de novo se outro aparelho gravou no meio. */
export async function mutate(store, key, fn, empty = () => ({})) {
  for (let i = 0; i < 8; i++) {
    const { value, etag } = await store.getVersioned(key);
    const cur = value ?? empty();
    const out = await fn(cur);
    if (await store.setIf(key, cur, etag)) return out;
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 120));
  }
  throw Object.assign(new Error("Muita gente mexendo na agenda ao mesmo tempo. Tente de novo."), { status: 409 });
}
