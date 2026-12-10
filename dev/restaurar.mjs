// Restaurar um backup (só em emergência, de preferência com ajuda técnica).
//
// Uso:
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node dev/restaurar.mjs <arquivo.json.gz|arquivo.json> <store> --confirmar
//
// <store>: "queiroz-previa" para testar primeiro na prévia; "queiroz" para os dados reais.
// O site ID fica em Netlify > Project configuration > General; o token em User settings > Applications.
// O script só grava as chaves do arquivo por cima; não apaga nada que já exista.
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { getStore } from "@netlify/blobs";
import { restore } from "../lib/backup.mjs";

const [file, name, flag] = process.argv.slice(2);
if (!file || !name || flag !== "--confirmar") {
  console.error("Uso: node dev/restaurar.mjs <arquivo> <queiroz|queiroz-previa> --confirmar");
  process.exit(1);
}
const raw = fs.readFileSync(file);
const snap = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString());
const s = getStore({ name, siteID: process.env.NETLIFY_SITE_ID, token: process.env.NETLIFY_AUTH_TOKEN, consistency: "strong" });
const store = { set: (k, v) => s.setJSON(k, v) };
const n = await restore(store, snap);
console.log(`Restaurado: ${n} registros de ${snap.at} no store "${name}".`);
