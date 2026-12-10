import crypto from "node:crypto";
import { mutate } from "./store.mjs";

export const SESSION_DAYS = 180;
const COOKIE = "qsess";
// Trava de tentativas: 5 erros em 30 min trava por 30 min; 10 erros no dia trava por 24 h.
// Por aparelho/rede (IP): no máximo 20 erros por hora, para ninguém testar vários celulares em série.
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 30;
const MAX_PER_DAY = 10;
const MAX_PER_IP_HOUR = 20;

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

/** Código para entrar: cliente usa 4 números; dono e barbeiro, 6 (os 4 antigos continuam valendo até trocar). */
export const isPin = (p) => typeof p === "string" && /^(\d{4}|\d{6})$/.test(p);
export const STAFF_PIN_LEN = 6;
export const pinOkFor = (role, p) => typeof p === "string" && (role === "dono" || role === "barbeiro" ? /^\d{6}$/.test(p) : /^\d{4}$/.test(p));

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

// Trava de tentativas de login por celular (e por IP).
// A tentativa é RESERVADA antes de conferir o código, numa gravação com controle de versão:
// assim, mandar muitos pedidos ao mesmo tempo não fura a trava (todos contam).
const HOUR = 3600e3, DAY = 24 * HOUR;

/** Reserva uma tentativa. Devolve false se o celular (ou o IP) está travado. */
export async function reserveAttempt(store, phone, ip = null) {
  const now = Date.now();
  try {
    if (ip) {
      const okIp = await mutate(store, `attempts-ip/${ipKey(ip)}`, (a) => {
        a.fails = (a.fails || []).filter((t) => t > now - HOUR);
        if (a.fails.length >= MAX_PER_IP_HOUR) return false;
        a.fails.push(now); return true;
      });
      if (!okIp) return false;
    }
    return await mutate(store, `attempts/${phone}`, (a) => {
      a.fails = (a.fails || []).filter((t) => t > now - DAY);
      if (a.lockedUntil && a.lockedUntil > now) return false;
      const recent = a.fails.filter((t) => t > now - LOCK_MINUTES * 60000).length;
      if (recent >= MAX_ATTEMPTS) { a.lockedUntil = now + LOCK_MINUTES * 60000; return false; }
      if (a.fails.length >= MAX_PER_DAY) { a.lockedUntil = Math.min(...a.fails) + DAY; return false; }
      a.fails.push(now);
      return true;
    });
  } catch (e) {
    if (e.status === 409) return false; // muita gente tentando ao mesmo tempo: recusa
    throw e;
  }
}

/** Login certo: esquece as tentativas do celular e devolve a do IP. */
export async function clearFailures(store, phone, ip = null) {
  await store.del(`attempts/${phone}`);
  if (ip) {
    try { await mutate(store, `attempts-ip/${ipKey(ip)}`, (a) => { (a.fails ||= []).pop(); }); } catch {}
  }
}

const ipKey = (ip) => crypto.createHash("sha256").update("queiroz-ip:" + ip).digest("hex").slice(0, 32);

/** IP de quem chamou (Netlify). */
export function clientIp(req, context) {
  return context?.ip || req.headers.get("x-nf-client-connection-ip") || null;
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
