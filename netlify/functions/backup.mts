// Função agendada: cópia de segurança diária de todos os dados (03h de Brasília = 06h UTC).
// A Netlify só roda funções agendadas no app publicado.
import type { Config } from "@netlify/functions";
import { runDailyBackup } from "../../lib/api.mjs";

export default async () => {
  const r = await runDailyBackup();
  console.log("backup", JSON.stringify(r));
};

export const config: Config = { schedule: "0 6 * * *" };
