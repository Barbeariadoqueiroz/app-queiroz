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
  if (process.env.QUEIROZ_MEMORY_STORE === "1") return withUserSnapshots(backend ||= memoryBackend());
  // Sem guardar entre pedidos: a Netlify troca a credencial do Blobs a cada pedido e a antiga expira
  // ("Failed to decode token: Token expired"). Criar o acesso a cada pedido é barato.
  return withUserSnapshots(await blobsBackend(preview ? "queiroz-previa" : "queiroz"));
}

/**
 * Cadastros (users/...) saem da leitura com uma "foto" escondida de como estavam.
 * Na gravação (saveUser) só os campos que este pedido mudou são aplicados sobre a versão mais nova,
 * para um aparelho não apagar o que outro acabou de gravar (ex.: fiado lançado enquanto o cliente abre o app).
 */
export function rememberOriginal(v) {
  if (v && typeof v === "object") Object.defineProperty(v, "__orig", { value: JSON.stringify(v), writable: true, configurable: true, enumerable: false });
  return v;
}
function withUserSnapshots(be) {
  return { ...be, async get(k) { const v = await be.get(k); return k.startsWith("users/") ? rememberOriginal(v) : v; } };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Junta as mudanças de um pedido (mine, comparado com orig) na versão atual (cur).
 * Crédito e saldo do fiado somam a diferença, em vez de sobrescrever.
 */
export function mergeUser(cur, orig, mine) {
  const keys = new Set([...Object.keys(orig), ...Object.keys(mine)]);
  keys.delete("updatedAt");
  for (const k of keys) {
    if (same(orig[k], mine[k])) continue; // este pedido não mexeu
    if (!(k in mine)) { delete cur[k]; continue; }
    if (k === "credit") { cur.credit = Math.max(0, (cur.credit || 0) + ((mine.credit || 0) - (orig.credit || 0))); continue; }
    if (k === "fiado" && orig.fiado && mine.fiado && cur.fiado) {
      const o = orig.fiado, m = mine.fiado, f = { ...cur.fiado };
      for (const sk of new Set([...Object.keys(o), ...Object.keys(m)])) {
        if (sk === "balance" || sk === "items" || same(o[sk], m[sk])) continue;
        if (sk in m) f[sk] = m[sk]; else delete f[sk];
      }
      f.balance = Math.max(0, (cur.fiado.balance || 0) + ((m.balance || 0) - (o.balance || 0)));
      const old = new Set((o.items || []).map((i) => JSON.stringify(i)));
      const added = (m.items || []).filter((i) => !old.has(JSON.stringify(i)));
      f.items = !(m.items || []).length && !f.balance ? [] : [...(cur.fiado.items || []), ...added].slice(-30);
      cur.fiado = f;
      continue;
    }
    cur[k] = mine[k];
  }
  cur.updatedAt = mine.updatedAt;
  return cur;
}

export function _useMemoryStore() { backend = memoryBackend(); backupBackend = null; return backend; }

let backupBackend = null;
/** Store separado só para as cópias de segurança (backup diário). */
export async function backupDb() {
  if (process.env.QUEIROZ_MEMORY_STORE === "1" || backend) return (backupBackend ||= memoryBackend());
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
