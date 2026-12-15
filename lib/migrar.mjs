import { migrateHistory, attendedAppts } from "./historico.mjs";

// Levar cadastros, PONTOS e histórico de cortes da prévia (fase de teste) para o app publicado.
// Na prévia: o dono vê a lista e marca quem é de teste (não levar).
// No app publicado: o dono toca "Trazer" e o app lê o armazenamento da prévia (mesmo site Netlify),
// acha cada cliente pelo celular (ou cria) e lança o saldo de pontos como um crédito só.
// Cada cliente só é trazido uma vez (migrated/<id da prévia>).

/** Lista os clientes da prévia com o saldo de pontos. */
export async function previewClients(prev, pointsBalance, date) {
  const users = (await Promise.all((await prev.list("users/")).map((k) => prev.get(k)))).filter((u) => u && u.role === "cliente" && u.active !== false);
  const out = [];
  for (const u of users) out.push({ id: u.id, name: u.name, phone: u.phone || null, points: await pointsBalance(prev, u.id, date), skip: !!u.noMigrate });
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Traz para o app publicado. deps: { pointsBalance, addPoints, createClient, saveUser, date, t }
 * Retorna { trazidos, pontos, criados, pulados }.
 */
export async function migrate(prod, prev, deps, onlyIds = null) {
  const list = await previewClients(prev, deps.pointsBalance, deps.date);
  const r = { trazidos: 0, pontos: 0, criados: 0, pulados: 0, visitas: 0, fotos: 0, notas: 0 };
  let days = null; // atendimentos da prévia, lidos uma vez só
  for (const c of list) {
    if (c.skip || (onlyIds && !onlyIds.includes(c.id))) { r.pulados++; continue; }
    if (await prod.get(`migrated/${c.id}`)) continue;
    const pu = await prev.get(`users/${c.id}`);
    let u = c.phone ? await prod.get(`users/${(await prod.get(`phones/${c.phone}`))?.id}`) : null;
    if (!u) {
      if (!c.phone) { r.pulados++; continue; } // sem celular não dá para ter certeza de quem é
      u = await deps.createClient(prod, { name: pu.name, phone: pu.phone }, deps.t);
      r.criados++;
    }
    let changed = false;
    if (!u.birthDate && pu.birthDate) { u.birthDate = pu.birthDate; changed = true; }
    if (!u.sex && pu.sex) { u.sex = pu.sex; changed = true; }
    // plano, forma de pagamento, valor próprio e dependentes (só se no oficial ainda não tiver plano)
    if ((!u.plan || u.plan === "nenhum") && pu.plan && pu.plan !== "nenhum") {
      for (const k of ["plan", "method", "price", "startCycle", "planEndsAfter"]) if (pu[k] !== undefined) u[k] = pu[k];
      changed = true; r.planos = (r.planos || 0) + 1;
    }
    if (!(u.dependents || []).length && (pu.dependents || []).length) { u.dependents = pu.dependents; changed = true; }
    if (pu.nameIncomplete && !u.nameIncomplete) { u.nameIncomplete = true; changed = true; }
    if (pu.notes && !u.notes) { u.notes = pu.notes; changed = true; }
    // o código de acesso (4 dígitos) vai junto: o cliente entra no app oficial com o mesmo celular e código
    if (!u.pinHash && pu.pinHash && pu.pinSalt) { u.pinSalt = pu.pinSalt; u.pinHash = pu.pinHash; changed = true; r.codigos = (r.codigos || 0) + 1; }
    if (changed) await deps.saveUser(prod, u);
    if (c.points > 0) { await deps.addPoints(prod, u.id, c.points, "Pontos da fase de teste do app", deps.date); r.pontos += c.points; }
    days ||= await attendedAppts(prev);
    const h = await migrateHistory(prod, prev, c.id, u.id, days);
    r.visitas += h.visitas; r.fotos += h.fotos; r.notas += h.notas;
    await prod.set(`migrated/${c.id}`, { at: new Date().toISOString(), to: u.id, points: c.points });
    r.trazidos++;
  }
  return r;
}

// Configurações e equipe da prévia: serviços, preços, horários, produtos, categorias, custos, comissão e metas,
// mensagens, termos, dúvidas, pontos, presente/desafio, links, fotos; barbeiros e recepção (sem código: recebem link novo).
const OPEN_DEFAULT = "2027-01-01";
const SETTINGS = ["agenda", "products", "prodcats", "materials", "money", "messages", "terms", "faq", "points", "challenge", "links", "cartoes", "media"];
export async function migrateConfig(prod, prev) {
  const r = { config: 0, fotos: 0, equipe: 0, equipeJaTinha: 0 };
  for (const k of SETTINGS) {
    let v = await prev.get(`settings/${k}`);
    // No oficial a agenda pelo app abre em 01/01/2027 (dá para mudar em Horário e regras da agenda).
    if (k === "agenda") v = { ...(v || {}), openFrom: v?.openFrom || OPEN_DEFAULT };
    if (v != null) { await prod.set(`settings/${k}`, v); r.config++; }
  }
  for (const k of await prev.list("media/")) { const v = await prev.get(k); if (v) { await prod.set(k, v); r.fotos++; } }
  for (const k of await prev.list("users/")) {
    const u = await prev.get(k);
    if (!u || u.role !== "barbeiro" || u.active === false) continue;
    const byPhone = u.phone ? await prod.get(`phones/${u.phone}`) : null;
    if (byPhone || (await prod.get(`users/${u.id}`))) { r.equipeJaTinha++; continue; }
    const { pinHash, pinSalt, pinLen, tokenVersion, lastSeen, ...rest } = u;
    await prod.set(`users/${u.id}`, { ...rest, tokenVersion: 0, migratedAt: new Date().toISOString() });
    if (u.phone) await prod.set(`phones/${u.phone}`, { id: u.id });
    if (await prev.get(`team/${u.id}`)) await prod.set(`team/${u.id}`, { id: u.id });
    r.equipe++;
  }
  return r;
}
