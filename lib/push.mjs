// Avisos no celular (Web Push). As chaves VAPID são criadas sozinhas na 1ª vez e guardadas no Blobs
// (settings/vapid), então não precisa criar variável de ambiente na Netlify.
// Inscrições: push/<uid>/<id>. Quem recebe precisa ter tocado em "Ativar avisos" no app.
import * as webpush from "web-push";
import { createHash } from "node:crypto";

const SUBJECT = "mailto:contato@barbeariadoqueiroz.com.br";

export async function vapidKeys(store) {
  const { value, etag } = await store.getVersioned("settings/vapid");
  if (value) return value;
  const k = webpush.generateVAPIDKeys();
  const v = { publicKey: k.publicKey, privateKey: k.privateKey, at: new Date().toISOString() };
  if (await store.setIf("settings/vapid", v, etag)) return v;
  return store.get("settings/vapid"); // outra chamada criou ao mesmo tempo
}

const subId = (endpoint) => createHash("sha256").update(endpoint).digest("hex").slice(0, 24);

export async function saveSubscription(store, uid, sub, ua = "") {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw Object.assign(new Error("Inscrição inválida."), { status: 400 });
  const id = subId(sub.endpoint);
  await store.set(`push/${uid}/${id}`, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, ua: String(ua).slice(0, 120), at: new Date().toISOString() });
  return id;
}

export async function removeSubscription(store, uid, endpoint) {
  if (endpoint) await store.del(`push/${uid}/${subId(endpoint)}`);
  else for (const k of await store.list(`push/${uid}/`)) await store.del(k);
}

export async function hasPush(store, uid) { return (await store.list(`push/${uid}/`)).length > 0; }

/** Manda um aviso para todos os aparelhos da pessoa. Devolve quantos receberam. Apaga inscrição vencida. */
export async function sendPush(store, uid, msg, _send = webpush.sendNotification) {
  const keys = await store.list(`push/${uid}/`);
  if (!keys.length) return 0;
  const v = await vapidKeys(store);
  const payload = JSON.stringify({ title: msg.title || "Barbearia do Queiroz", body: String(msg.body || "").slice(0, 400), url: msg.url || "/", tag: msg.tag || undefined });
  let ok = 0;
  for (const k of keys) {
    const sub = await store.get(k); if (!sub) continue;
    try {
      await _send(sub, payload, { vapidDetails: { subject: SUBJECT, publicKey: v.publicKey, privateKey: v.privateKey }, TTL: msg.ttl ?? 3600 * 6, urgency: msg.urgency || "normal" });
      ok++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await store.del(k);
      else console.error("push", uid, e.statusCode || e.message);
    }
  }
  return ok;
}
