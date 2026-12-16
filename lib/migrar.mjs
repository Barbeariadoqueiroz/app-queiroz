import { migrateHistory, attendedAppts } from "./historico.mjs";
import { mutate } from "./store.mjs";

// Levar cadastros, PONTOS e histórico de cortes da prévia (fase de teste) para o app publicado.
// Na prévia: o dono vê a lista e marca quem é de teste (não levar).
// No app publicado: o dono toca "Trazer" e o app lê o armazenamento da prévia (mesmo site Netlify),
// acha cada cliente pelo celular (ou cria) e lança o saldo de pontos como um crédito só.
// Cada cliente só é trazido uma vez (migrated/<id da prévia>).

/** Lista os clientes da prévia com o saldo de pontos. */
export async function previewClients(prev, pointsBalance, date, onlyIds = null) {
  const keys = (await prev.list("users/")).filter((k) => !onlyIds || onlyIds.includes(k.slice(6)));
  const users = (await Promise.all(keys.map((k) => prev.get(k)))).filter((u) => u && u.role === "cliente" && u.active !== false);
  const out = [];
  for (const u of users) out.push({ id: u.id, name: u.name, phone: u.phone || null, points: await pointsBalance(prev, u.id, date), skip: !!u.noMigrate });
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Traz para o app publicado. deps: { pointsBalance, addPoints, createClient, saveUser, date, t }
 * Retorna { trazidos, pontos, criados, pulados }.
 */
export async function migrate(prod, prev, deps, onlyIds = null) {
  const list = await previewClients(prev, deps.pointsBalance, deps.date, onlyIds);
  const owners = await ownerMap(prod, prev);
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
    // o resto da ficha: crédito no app, desconto de indicação, "pagar junto com o plano", cortes do plano próprios,
    // cancelamento agendado, quem fechou, preferências. Ids de outra pessoa são trocados pelos do app oficial.
    for (const k of COPY_IF_EMPTY) if (pu[k] !== undefined && pu[k] !== null && (u[k] === undefined || u[k] === null)) { u[k] = structuredClone(pu[k]); changed = true; }
    if ((pu.credit || 0) > 0 && !(u.credit > 0)) { u.credit = pu.credit; changed = true; }
    if ((pu.planCredit || 0) > 0 && !(u.planCredit > 0)) { u.planCredit = pu.planCredit; u.planCreditItems = pu.planCreditItems || []; changed = true; }
    if (pu.fiado && !u.fiado) { u.fiado = structuredClone(pu.fiado); changed = true; }
    if (pu.price !== undefined && u.price === undefined && u.plan === pu.plan) { u.price = pu.price; changed = true; }
    for (const k of ["closedBy", "createdBy"]) if (pu[k] && !u[k]) { const v = await mapId(prod, owners, pu[k]); if (v) { u[k] = v; changed = true; } }
    if (pu.referredBy && !u.referredBy) { const v = await mapId(prod, owners, pu.referredBy); if (v) { u.referredBy = v; u.referralCounted = !!pu.referralCounted; changed = true; } }
    // código de indicação: o mesmo, para os links já mandados continuarem valendo
    if (pu.refCode && !u.refCode && !(await prod.get(`refcode/${pu.refCode}`))) { u.refCode = pu.refCode; await prod.set(`refcode/${pu.refCode}`, { uid: u.id }); changed = true; }
    if (changed) await deps.saveUser(prod, u);
    if (pu.payerId) r.pagaJunto = (r.pagaJunto || 0) + 1;
    // pontos: só uma vez, mesmo se a migração cair no meio e for tocada de novo
    const ptsDoc = await prod.get(`pts/${u.id}`);
    const jaTem = (ptsDoc?.entries || []).some((e) => e.what === PTS_WHAT);
    if (c.points > 0 && !jaTem) { await deps.addPoints(prod, u.id, c.points, PTS_WHAT, deps.date); r.pontos += c.points; }
    days ||= await attendedAppts(prev);
    const h = await migrateHistory(prod, prev, c.id, u.id, days);
    r.visitas += h.visitas; r.fotos += h.fotos; r.notas += h.notas;
    await prod.set(`migrated/${c.id}`, { at: new Date().toISOString(), to: u.id, points: c.points });
    r.trazidos++;
  }
  // "plano pago junto": liga quem paga quando os dois já estão no app oficial (o 3º passo liga o que faltar)
  const lk = await linkPayers(prod, prev, owners, list.map((c) => c.id)); if (lk) r.pagaJuntoLigados = lk;
  return r;
}

const PTS_WHAT = "Pontos da fase de teste do app";
// campos copiados da prévia quando o oficial ainda não tem
const COPY_IF_EMPTY = ["planCuts", "planCancel", "planEndsAfter", "challengeAnon", "noDrinkOffer", "termsVersion", "termsAcceptedAt", "photoConsent"];

/** Liga "plano pago junto" (payerId) e "quem indicou" dos clientes já trazidos (quando a outra pessoa chegou depois). */
async function linkPayers(prod, prev, owners, ids) {
  let n = 0;
  for (const id of ids) {
    const m = await prod.get(`migrated/${id}`); if (!m) continue;
    const pu = await prev.get(`users/${id}`); if (!pu?.payerId && !pu?.referredBy) continue;
    const u = await prod.get(`users/${m.to}`); if (!u) continue;
    let ch = false;
    if (pu.payerId && !u.payerId) { const payer = await mapId(prod, owners, pu.payerId); if (payer && payer !== u.id) { u.payerId = payer; ch = true; n++; } }
    if (pu.referredBy && !u.referredBy) { const ref = await mapId(prod, owners, pu.referredBy); if (ref && ref !== u.id) { u.referredBy = ref; u.referralCounted = !!pu.referralCounted; ch = true; } }
    if (ch) await prod.set(`users/${u.id}`, u);
  }
  return n;
}

/** Dono da prévia -> dono do oficial (os ids são diferentes). */
async function ownerMap(prod, prev) {
  const a = (await prev.get("meta/owner"))?.id, b = (await prod.get("meta/owner"))?.id;
  return a && b ? { [a]: b } : {};
}
/** Id de uma pessoa da prévia no app oficial: dono, cliente já trazido ou barbeiro (mesmo id). */
async function mapId(prod, owners, id) {
  if (!id || id === "none") return id || null;
  if (owners[id]) return owners[id];
  const m = await prod.get(`migrated/${id}`); if (m?.to) return m.to;
  return (await prod.get(`users/${id}`)) ? id : null;
}

/**
 * Horários marcados na prévia para hoje em diante vão para a agenda do app oficial (depois de trazer os clientes).
 * Pagamento feito na prévia era de teste: o horário chega como "a pagar na barbearia".
 * Retorna { horarios, semCliente, jaTinha, conflitos }.
 */
export async function migrateAppts(prod, prev, date) {
  const owners = await ownerMap(prod, prev);
  const pagaJuntoLigados = await linkPayers(prod, prev, owners, (await prev.list("users/")).map((k) => k.slice(6)));
  const r = { pagaJuntoLigados, horarios: 0, semCliente: 0, semBarbeiro: 0, jaTinha: 0, conflitos: [] };
  for (const k of (await prev.list("days/")).filter((k) => k.slice(5) >= date)) {
    const d = k.slice(5);
    const day = await prev.get(k);
    for (const a of Object.values(day?.appts || {})) {
      if (a.status !== "marcado" && a.status !== "aguardando_pagamento") continue;
      if (await prod.get(`migrated-appt/${a.id}`)) { r.jaTinha++; continue; }
      let clientId = null;
      if (a.clientId) { clientId = (await prod.get(`migrated/${a.clientId}`))?.to || null; if (!clientId) { r.semCliente++; continue; } }
      const barberId = owners[a.barberId] || a.barberId;
      if (!(await prod.get(`team/${barberId}`))) { r.semBarbeiro = (r.semBarbeiro || 0) + 1; continue; } // barbeiro ainda não está na agenda do oficial
      const n = { ...structuredClone(a), clientId, barberId, status: "marcado" };
      delete n.holdUntil; delete n.orderNsu;
      if (n.paid || n.payment === "pix" || n.payment === "cartao" || n.payment === "credito") {
        // pagamento da prévia era simulado: cobra na barbearia
        n.paid = false; n.paidAmount = 0; n.creditUsed = 0; n.toPay = n.price || 0;
        if (n.payment !== "plano") n.payment = (n.price || 0) > 0 ? "dinheiro" : n.payment;
        n.note = [n.note, "Veio da fase de teste: cobrar na barbearia."].filter(Boolean).join(" ").slice(0, 200);
      }
      n.history = [...(n.history || []), { at: new Date().toISOString(), what: "trazido da fase de teste" }];
      const clash = await mutate(prod, `days/${d}`, (pd) => {
        pd.appts ||= {}; pd.blocks ||= {};
        const hit = Object.values(pd.appts).find((x) => x.barberId === barberId && ["marcado", "em_atendimento", "aguardando_pagamento"].includes(x.status) && x.start < n.end && n.start < x.end);
        pd.appts[n.id] = n;
        return hit ? { date: d, start: n.start, clientName: n.clientName, com: hit.clientName } : null;
      }, () => ({ appts: {}, blocks: {} }));
      if (clash) r.conflitos.push(clash);
      if (clientId) await prod.set(`client-appts/${clientId}/${d}/${n.id}`, { date: d, start: n.start });
      await prod.set(`migrated-appt/${a.id}`, { at: new Date().toISOString(), date: d });
      r.horarios++;
    }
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
    if (u.refCode && !(await prod.get(`refcode/${u.refCode}`))) await prod.set(`refcode/${u.refCode}`, { uid: u.id });
    r.equipe++;
  }
  return r;
}
