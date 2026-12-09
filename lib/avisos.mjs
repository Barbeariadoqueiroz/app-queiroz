// Avisos automáticos (rodam pela função agendada a cada 15 min, só no app publicado):
// 1) lembrete X min antes do horário; 2) 1x por dia, a partir das 10h: aniversário (pontos + aviso)
// e convite para quem sumiu. Tudo só vai para quem ativou os avisos no celular.
import { mutate } from "./store.mjs";
import { addDays, minutesUntil, toMin } from "./agenda.mjs";
import { fill } from "../public/messages.js";

const first = (n) => String(n || "").split(" ")[0];
const WD = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dLabel = (date) => { const [y, m, d] = date.split("-").map(Number); return `${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`; };
const hLabel = (hhmm) => (hhmm.endsWith(":00") ? `${+hhmm.slice(0, 2)}h` : hhmm.replace(":", "h"));
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * deps: { sendPush(store, uid, msg), messages(store), clients(store), saveUser(store,u), addPoints(store,uid,pts,what,date),
 *         birthdayPoints(store), shopName, appUrl }
 * now: { date: "YYYY-MM-DD", min: minutos do dia em São Paulo }
 */
export async function runAvisos(store, now, deps) {
  const out = { lembretes: 0, aniversarios: 0, convites: 0 };
  const msgs = await deps.messages(store);
  const before = msgs.settings.lembreteMinutos || 60;

  // 1) lembrete antes do horário (hoje e amanhã, se o prazo for longo)
  const dates = [now.date]; if (now.min + before >= 1440) dates.push(addDays(now.date, 1));
  for (const date of dates) {
    const day = await store.get(`days/${date}`); if (!day) continue;
    for (const a of Object.values(day.appts || {})) {
      if (a.status !== "marcado" || !a.clientId || a.reminded) continue;
      const left = minutesUntil(date, a.start, now.date, now.min);
      if (left <= 0 || left > before) continue;
      // marca primeiro (evita mandar 2 vezes se duas execuções se cruzarem)
      const mine = await mutate(store, `days/${date}`, (d) => { const x = d.appts?.[a.id]; if (!x || x.reminded) return false; x.reminded = new Date().toISOString(); return true; });
      if (!mine) continue;
      const body = fill(msgs.texts.lembrete_horario, { cliente: first(a.clientName), barbeiro: a.barberName, data: dLabel(date), horario: hLabel(a.start), servico: a.serviceNames, barbearia: deps.shopName });
      out.lembretes += await deps.sendPush(store, a.clientId, { title: "Lembrete do seu horário", body, url: "/app/horarios", tag: `lembrete-${a.id}`, ttl: Math.max(60, left * 60), urgency: "high" });
    }
  }

  // 2) uma vez por dia, a partir das 10h
  if (now.min < 10 * 60) return out;
  const ran = await mutate(store, "jobs/daily", (j) => { if (j.date === now.date) return false; j.date = now.date; j.at = new Date().toISOString(); return true; });
  if (!ran) return out;

  const clients = (await deps.clients(store)).filter((u) => u.active !== false);
  const bonus = await deps.birthdayPoints(store);
  const md = now.date.slice(5);
  const year = now.date.slice(0, 4);
  for (const u of clients) {
    const people = [{ key: u.id, name: u.name, bd: u.birthDate }].concat((u.dependents || []).filter((d) => d.active !== false).map((d) => ({ key: `${u.id}~${d.id}`, name: d.name, bd: d.birthDate, dep: true })));
    for (const p of people) {
      if (!p.bd || p.bd.slice(5) !== md) continue;
      if (await store.get(`bday/${year}/${p.key}`)) continue;
      await store.set(`bday/${year}/${p.key}`, { at: new Date().toISOString() });
      if (bonus > 0) await deps.addPoints(store, u.id, bonus, `Presente de aniversário${p.dep ? ` (${first(p.name)})` : ""}`, now.date);
      const body = fill(msgs.texts.aniversario, { cliente: first(p.name), nome_completo: p.name, pontos: bonus, barbearia: deps.shopName });
      out.aniversarios += await deps.sendPush(store, u.id, { title: "Feliz aniversário! 🎂", body, url: "/app/mais" });
    }
  }

  // convite para quem sumiu
  const sAv = msgs.settings.ausenciaDiasAvulso, sAs = msgs.settings.ausenciaDiasAssinante, rep = msgs.settings.ausenciaRepetirDias || 0;
  for (const u of clients) {
    if (!u.lastVisit) continue;
    const sub = !!(u.plan && u.plan !== "nenhum");
    const limit = sub ? sAs : sAv;
    const days = daysBetween(u.lastVisit, now.date);
    if (days < limit) continue;
    if (u.absenceInvitedAt && u.absenceInvitedAt >= u.lastVisit) {
      if (!rep || daysBetween(u.absenceInvitedAt, now.date) < rep) continue;
    }
    // já tem horário marcado daqui para frente? então não convida
    const future = (await store.list(`client-appts/${u.id}/`)).some((k) => k.split("/")[2] >= now.date);
    if (future) continue;
    const body = fill(msgs.texts[sub ? "ausencia_assinante" : "ausencia_avulso"], { cliente: first(u.name), nome_completo: u.name, dias: days, plano: u.planName || "plano", link: deps.appUrl, barbearia: deps.shopName });
    const n = await deps.sendPush(store, u.id, { title: "Sentimos sua falta", body, url: "/app/agendar" });
    if (n) { u.absenceInvitedAt = now.date; await deps.saveUser(store, u); out.convites += n; }
  }
  return out;
}

/** Aviso logo que o barbeiro finaliza: agradecimento (1ª visita) + pedido de avaliação, numa mensagem só. */
export async function afterFinish(store, a, u, deps) {
  if (!u) return 0;
  const msgs = await deps.messages(store);
  const firstVisit = !u.visits;
  u.visits = (u.visits || 0) + 1;
  if (!u.lastVisit || a.date > u.lastVisit) u.lastVisit = a.date;
  await deps.saveUser(store, u);
  const vars = { cliente: first(a.clientName || u.name), nome_completo: a.clientName || u.name, barbeiro: a.barberName, servico: a.serviceNames, barbearia: deps.shopName };
  const body = fill(msgs.texts[firstVisit ? "agradecimento_primeira" : "pedido_avaliacao"], vars);
  return deps.sendPush(store, u.id, { title: firstVisit ? "Obrigado pela visita!" : "Como foi seu atendimento?", body, url: "/app", tag: `avaliar-${a.id}` });
}
void toMin;
