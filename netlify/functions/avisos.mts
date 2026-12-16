// Função agendada: lembretes antes do horário (a cada 15 min) e, 1x por dia a partir das 10h,
// aniversários e convites para quem sumiu. A Netlify só roda funções agendadas no app publicado.
import type { Config } from "@netlify/functions";
import { runScheduled } from "../../lib/api.mjs";

export default async () => {
  const r = await runScheduled();
  console.log("avisos", JSON.stringify(r));
};

export const config: Config = { schedule: "*/15 * * * *" };
