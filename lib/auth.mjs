import crypto from "node:crypto";

export const SESSION_DAYS = 180;
const COOKIE = "qsess";
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 30;

export function env(name) {
  try { if (globalThis.Netlify?.env) return globalThis.Netlify.env.get(name); } catch {}
  return process.env[name];
}

function secret() {
  const s = env("SESSION_SECRET");
  if (!s || s.length < 32) throw new Error("SESSION_SECRET ausente ou curto");
  return s;
}

/** Normaliza celular brasileiro para 55DDDNÚMERO. Devolve null se inválido. */
export function normalizePhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!/^55\d{10,11}$/.test(d)) return null;
  return d;
}

export function formatPhone(p) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(p || "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p || "";
}

export const isPin = (p) => typeof p === "string" && /^(\d{4}|\d{6})$/.test(p);
// dono usa código de 6 números; cliente e barbeiro, de 4
export const pinLenFor = (role) => (role === "dono" ? 6 : 4);
// Dono: 6 números recomendado, mas 4 continua valendo (o dono escolhe; pedido do Filipe 15/12).
export const isPinFor = (role, p) => typeof p === "string" && /^\d+$/.test(p) && (role === "dono" ? p.length === 4 || p.length === 6 : p.length === pinLenFor(role));
export const pinLenLabel = (role) => (role === "dono" ? "4 ou 6" : String(pinLenFor(role)));

export function hashPin(pin, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(pin, salt, 120000, 32, "sha256").toString("hex");
  return { salt, hash };
}

export function checkPin(pin, salt, hash) {
  if (!salt || !hash) return false;
  const h = crypto.pbkdf2Sync(pin, salt, 120000, 32, "sha256");
  const expected = Buffer.from(hash, "hex");
  return expected.length === h.length && crypto.timingSafeEqual(h, expected);
}

const b64 = (buf) => Buffer.from(buf).toString("base64url");

export function signSession(user) {
  const payload = b64(JSON.stringify({ uid: user.id, role: user.role, v: user.tokenVersion || 0, exp: Date.now() + SESSION_DAYS * 864e5 }));
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function readSession(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const good = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}

export function sessionCookie(token, secure = true) {
  const parts = [`${COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${SESSION_DAYS * 86400}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
}

export function tokenFromRequest(req) {
  const c = req.headers.get("cookie") || "";
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(c);
  return m ? m[1] : null;
}

export const randomToken = (bytes = 18) => crypto.randomBytes(bytes).toString("base64url");
export const newId = () => crypto.randomBytes(8).toString("hex");

// Trava de tentativas de login por celular.
export async function isLocked(store, phone) {
  const a = await store.get(`attempts/${phone}`);
  return !!(a && a.lockedUntil && a.lockedUntil > Date.now());
}

export async function registerFailure(store, phone) {
  const a = (await store.get(`attempts/${phone}`)) || { count: 0 };
  a.count += 1;
  if (a.count >= MAX_ATTEMPTS) { a.lockedUntil = Date.now() + LOCK_MINUTES * 60000; a.count = 0; }
  await store.set(`attempts/${phone}`, a);
}

export async function clearFailures(store, phone) {
  await store.del(`attempts/${phone}`);
}

// Códigos de recuperação do dono (uso único). Guardamos só o hash.
const RC_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newRecoveryCodes(n = 6) {
  const codes = [];
  for (let i = 0; i < n; i++) {
    const bytes = crypto.randomBytes(8);
    let s = ""; for (const b of bytes) s += RC_ALPHABET[b % RC_ALPHABET.length];
    codes.push(`${s.slice(0, 4)}-${s.slice(4)}`);
  }
  return codes;
}
export const normalizeRecoveryCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const hashRecoveryCode = (c) => crypto.createHash("sha256").update("queiroz-rc:" + normalizeRecoveryCode(c)).digest("hex");
