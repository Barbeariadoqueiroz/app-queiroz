// Restaurar um backup (só em emergência, de preferência com ajuda técnica).
//
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node dev/restaurar.mjs <origem> <destino> --confirmar
//
// <origem>:  arquivo baixado pelo painel (.json.gz ou .json) ou a data de uma cópia diária (AAAA-MM-DD).
// <destino>: "queiroz-previa" para testar primeiro na prévia; "queiroz" para os dados reais.
// O site ID fica em Netlify > Project configuration > General; o token em User settings > Applications.
// O script só grava os registros da cópia por cima; não apaga nada que já exista.
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { getStore } from "@netlify/blobs";
import { restore } from "../lib/backup.mjs";

const [from, name, flag] = process.argv.slice(2);
if (!from || !["queiroz", "queiroz-previa"].includes(name) || flag !== "--confirmar") {
  console.error("Uso: node dev/restaurar.mjs <arquivo|AAAA-MM-DD> <queiroz|queiroz-previa> --confirmar");
  process.exit(1);
}
const open = (n) => getStore({ name: n, siteID: process.env.NETLIFY_SITE_ID, token: process.env.NETLIFY_AUTH_TOKEN, consistency: "strong" });
let snap;
if (/^\d{4}-\d{2}-\d{2}$/.test(from)) snap = await open("queiroz-backup").get(`diario/${from}`, { type: "json" });
else { const raw = fs.readFileSync(from); snap = JSON.parse((from.endsWith(".gz") ? gunzipSync(raw) : raw).toString()); }
if (!snap) { console.error("Cópia não encontrada."); process.exit(1); }
const s = open(name);
const n = await restore({ set: (k, v) => s.setJSON(k, v) }, snap);
console.log(`Restaurado: ${n} registros de ${snap.at} no store "${name}".`);
