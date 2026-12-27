// Cópia de segurança (backup) dos dados do app.
// - Todo dia de madrugada a função agendada netlify/functions/backup.mts grava uma cópia completa
//   no store "queiroz-backup" (separado dos dados do app) e guarda os últimos 30 dias.
// - O dono pode baixar uma cópia na hora (Ajustes › Segurança e backup). Esse arquivo, guardado fora
//   da Netlify, é o que salva se a conta da Netlify der problema.
// - Para restaurar, veja dev/restaurar.mjs.
// Ficam de fora as fotos (para a cópia caber) e as contagens de tentativas, que não têm valor guardado.
import { gzipSync } from "node:zlib";
import { backupDb } from "./store.mjs";

const SKIP = ["media/", "photos/", "cutphotos/", "attempts/", "attempts-ip/", "forgot-rate/"];
const BATCH = 50;
export const KEEP_DAYS = 30;

/** Lê todas as chaves do store (menos as de SKIP), em lotes paralelos. */
export async function snapshot(store) {
  const keys = (await store.list("")).filter((k) => !SKIP.some((p) => k.startsWith(p)));
  const data = {};
  for (let i = 0; i < keys.length; i += BATCH) {
    const part = keys.slice(i, i + BATCH);
    const vals = await Promise.all(part.map((k) => store.get(k)));
    part.forEach((k, j) => { if (vals[j] !== null && vals[j] !== undefined) data[k] = vals[j]; });
  }
  return { app: "queiroz", version: 1, at: new Date().toISOString(), count: Object.keys(data).length, data };
}

export const gzipJson = (obj) => gzipSync(Buffer.from(JSON.stringify(obj)));

/** Backup diário: grava diario/AAAA-MM-DD no store de backup e apaga os que passaram de 30 dias. */
export async function runBackup(store, date, bstore = null) {
  bstore ||= await backupDb();
  const snap = await snapshot(store);
  // Dados vazios com cópias boas guardadas = algo deu errado: não grava por cima nem apaga as antigas.
  if (!snap.count) throw new Error("Backup cancelado: nenhum registro encontrado.");
  await bstore.set(`diario/${date}`, snap);
  const limit = new Date(Date.parse(date) - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const k of await bstore.list("diario/")) if (k.slice(7) < limit) await bstore.del(k);
  const info = { at: snap.at, date, count: snap.count };
  await store.set("meta/last-backup", info);
  return info;
}

/** Restaura um backup num store (usado pelo dev/restaurar.mjs). Só grava; não apaga o que já existe. */
export async function restore(store, snap) {
  if (!snap || snap.app !== "queiroz" || !snap.data) throw new Error("Arquivo não é um backup do app.");
  const keys = Object.keys(snap.data);
  for (let i = 0; i < keys.length; i += BATCH) {
    await Promise.all(keys.slice(i, i + BATCH).map((k) => store.set(k, snap.data[k])));
  }
  return keys.length;
}
