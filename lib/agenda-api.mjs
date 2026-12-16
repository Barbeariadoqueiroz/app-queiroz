import { RECEP_PERMS, recepPerms, cleanRecepPerms } from "./recepcao.mjs";
// Rotas da agenda: equipe, horários, serviços, agendamentos e bloqueios.
// Recebe as funções comuns do api.mjs por parâmetro (ctx), para não criar dependência circular.
import { mutate } from "./store.mjs";
import { mediaIndex, withPhotos } from "./media.mjs";
import { couponOff, usableCoupons } from "./campanhas.mjs";
import { notifyAppt } from "./equipe-avisos.mjs";
import { normalizePhone, formatPhone, randomToken, newId } from "./auth.mjs";
import { PLANS, daysLabel } from "./billing.mjs";
import {
  toMin, toHHMM, isHHMM, isDate, addDays, dateOf, dateLabel, weekday, nowMinutesSP, WEEKDAYS,
  defaultBarberHours, mergeAgendaSettings, cleanWeekHours, cleanDayHours, cleanServices,
  freeSlots, conflictFor, sumServices, workHours, quote, planPeriod, weekStart, spendsPlanWeek, minutesUntil, occupies, BARBER_PERMS, permsOf, cleanSteps, defaultAgendaSettings } from "./agenda.mjs";

const ACCESS_DAYS = 7;
const PAYMENTS = ["plano", "pix", "cartao", "dinheiro"];
const STATUS = ["marcado", "em_atendimento", "atendido", "falta", "cancelado"];

export async function getAgendaSettings(store) { return mergeAgendaSettings(await store.get("settings/agenda")); }

async function teamUsers(store) {
  const ids = (await store.list("team/")).map((k) => k.slice(5));
  const users = await Promise.all(ids.map((id) => store.get(`users/${id}`)));
  return users.filter((u) => u && (u.role === "barbeiro" || (u.role === "dono" && u.barber))).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, "pt-BR"));
}

const firstName = (n) => String(n || "").split(" ")[0];

function publicBarber(u, { full = false } = {}) {
  const b = { id: u.id, name: u.name, short: firstName(u.name), role: u.role, active: u.active !== false, hours: u.hours || defaultBarberHours() };
  if (full) Object.assign(b, { phone: u.phone, phoneLabel: formatPhone(u.phone), hasPin: !!u.pinHash, order: u.order ?? 99, salesOnly: !!u.salesOnly, panel: !!(u.salesOnly && u.panel), panelPerms: u.salesOnly && u.panel ? recepPerms(u) : undefined });
  return b;
}

const isStaff = (u) => u.role === "dono" || u.role === "barbeiro";

/** O que cada perfil pode ver de um agendamento. */
function viewAppt(a, viewer) {
  const v = { ...a };
  delete v.history;
  if (viewer.role === "barbeiro" && a.barberId !== viewer.id) {
    // colega: só vê que o horário está ocupado
    return { id: a.id, date: a.date, start: a.start, dur: a.dur, end: a.end, steps: a.steps, barberId: a.barberId, status: a.status, busy: true };
  }
  if (viewer.role === "cliente") { delete v.clientPhone; delete v.createdBy; delete v.note; }
  return v;
}

function now(ctx, req) {
  const t = ctx.today(req);
  let min = nowMinutesSP();
  if (ctx.env("ALLOW_FAKE_DATE") === "1") { const f = req.headers.get("x-agora"); if (isHHMM(f || "")) min = toMin(f); }
  return { date: dateOf(t), min, t };
}

const emptyDay = () => ({ appts: {}, blocks: {} });
const dShortServer = (date) => { const [, m, d] = date.split("-"); return `${d}/${m}`; };

export function agendaRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser, publicBase, createClient, planState, startCheckout } = ctx;
  const bad = (msg, status = 400) => new HttpError(status, msg);
  const guard = (fn) => { try { return fn(); } catch (e) { if (e instanceof HttpError) throw e; throw bad(e.message); } };

  async function requireStaff(req, store) {
    const u = await requireUser(req, store);
    if (!isStaff(u)) throw bad("Sem permissão.", 403);
    return u;
  }

  async function loadDay(store, date) { return (await store.get(`days/${date}`)) || emptyDay(); }

  async function barberOrFail(store, id) {
    const u = await getUser(store, id);
    if (!u || !(u.role === "barbeiro" || (u.role === "dono" && u.barber)) || u.active === false) throw bad("Barbeiro não encontrado.", 404);
    return u;
  }

  function parseServices(settings, ids) {
    if (!Array.isArray(ids)) ids = [ids].filter(Boolean);
    return guard(() => sumServices(settings, ids));
  }

  /** Cria o agendamento dentro da gravação do dia (com etag): dois aparelhos nunca ficam com o mesmo horário. */
  async function bookAppt(store, appt, { allowOverlap = false } = {}) {
    await mutate(store, `days/${appt.date}`, (day) => {
      day.appts ||= {}; day.blocks ||= {};
      if (!allowOverlap) {
        const c = conflictFor(day, appt.barberId, toMin(appt.start), toMin(appt.start) + appt.dur, null, appt.steps);
        if (c) throw bad(c, 409);
      }
      day.appts[appt.id] = appt;
    }, emptyDay);
    if (appt.clientId) await store.set(`client-appts/${appt.clientId}/${appt.date}/${appt.id}`, { date: appt.date, start: appt.start });
    return appt;
  }

  async function updateAppt(store, date, id, fn) {
    return mutate(store, `days/${date}`, (day) => {
      const a = day.appts?.[id];
      if (!a) throw bad("Agendamento não encontrado.", 404);
      fn(a, day);
      return a;
    }, emptyDay);
  }

  /** Libera o celular para um cadastro da equipe: cadastro apagado ou desativado não segura mais o número. */
  async function freePhoneForTeam(store, phone) {
    const rec = await store.get(`phones/${phone}`);
    if (!rec) return;
    const u = rec.id ? await getUser(store, rec.id) : null;
    if (!u) { await store.del(`phones/${phone}`); return; }
    if (u.active === false && u.role !== "dono") {
      u.oldPhone = u.phone; u.phone = null; u.tokenVersion = (u.tokenVersion || 0) + 1;
      await saveUser(store, u); await store.del(`phones/${phone}`); return;
    }
    if (u.role === "cliente") throw bad(`Esse celular é do cliente ${u.name}. Abra a ficha dele em Clientes e toque em Desativar (o histórico fica guardado). Depois cadastre de novo aqui.`, 409);
    throw bad(`${u.name} já usa o celular ${formatPhone(phone)} na equipe.`, 409);
  }

  /** Agendamentos da pessoa (titular ou dependente) na semana da data, lidos dos dias. */
  async function weekApptsFor(store, uid, date, dependentId = null, limit = null) {
    const [ws, we] = planPeriod(date, limit);
    const keys = (await store.list(`client-appts/${uid}/`)).filter((k) => { const d = k.split("/")[2]; return d >= ws && d <= we; });
    const out = [];
    const days = {};
    for (const k of keys) {
      const [, , d, id] = k.split("/");
      days[d] ||= await loadDay(store, d);
      const a = days[d].appts?.[id];
      if (a && (a.dependentId || null) === (dependentId || null)) out.push(a);
    }
    return out;
  }

  async function clientAppts(store, uid) {
    const keys = await store.list(`client-appts/${uid}/`);
    const days = {}; const out = [];
    for (const k of keys.slice(-40)) {
      const [, , d, id] = k.split("/");
      days[d] ||= await loadDay(store, d);
      const a = days[d].appts?.[id];
      if (a) out.push(a);
    }
    return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  /** Dados de plano da pessoa que vai ser atendida (titular ou dependente). */
  // 1º corte de cliente novo: vale se ligado, sem plano, cadastrado desde "since", nunca atendido e sem outro horário ativo com esse preço
  async function firstCutFor(store, settings, u, dependentId, ignore) {
    const fc = { ...defaultAgendaSettings().firstCut, ...(settings.firstCut || {}) };
    if (!fc.on || !u || dependentId || PLANS[u.plan] || u.visits || (u.createdAt || "").slice(0, 10) < fc.since) return null;
    if (u.firstCutAppt && u.firstCutAppt !== ignore) {
      const [d, id] = u.firstCutAppt.split("/"); const a = (await loadDay(store, d)).appts?.[id];
      if (a && a.status !== "cancelado") return null;
    }
    return fc;
  }
  async function whoFor(store, client, dependentId, t) {
    if (!dependentId) {
      const st = await planState(store, client, t);
      return { name: client.name, plan: PLANS[client.plan] ? client.plan : null, planOk: PLANS[client.plan] ? !["pausado", "inativo"].includes(st.state) : false, status: st, dependentId: null, limit: client.planCuts || null };
    }
    const dep = (client.dependents || []).find((d) => d.id === dependentId && d.active !== false);
    if (!dep) throw bad("Dependente não encontrado.", 404);
    const st = await planState(store, { ...client, plan: dep.plan || "nenhum", price: dep.price, startCycle: dep.startCycle || client.startCycle, method: dep.method || client.method, cardFailed: dep.cardFailed || [] }, t, dep.id);
    return { name: dep.name, plan: PLANS[dep.plan] ? dep.plan : null, planOk: PLANS[dep.plan] ? !["pausado", "inativo"].includes(st.state) : false, status: st, dependentId: dep.id };
  }

  /** Pagamento antecipado confirmado pela InfinitePay (chamado pelo webhook/retorno). */
  async function apptPaid(store, charge, check) {
    let conflict = false;
    const a = await mutate(store, `days/${charge.date}`, (day) => {
      const a = day.appts?.[charge.apptId];
      if (!a) return null;
      if (a.paid) return a;
      a.paid = true; a.paidAt = new Date().toISOString(); a.paidAmount = check.paid_amount ?? check.amount ?? charge.amount; a.paidMethod = check.capture_method || a.payment; a.orderNsu = charge.orderNsu;
      if (a.status === "aguardando_pagamento") {
        const other = { ...day, appts: { ...day.appts } }; delete other.appts[a.id];
        if (conflictFor(other, a.barberId, toMin(a.start), toMin(a.start) + a.dur, null, a.steps)) { conflict = true; a.status = "cancelado"; a.cancelReason = "O pagamento chegou depois do prazo e o horário já tinha sido ocupado. O valor virou crédito."; }
        else { a.status = "marcado"; delete a.holdUntil; }
      }
      return a;
    }, emptyDay);
    if (a && !conflict && a.status === "marcado" && a.paidAt && Date.now() - Date.parse(a.paidAt) < 60000) await notifyAppt(store, a, "pagou");
    if (a && conflict && a.clientId) {
      const u = await getUser(store, a.clientId);
      if (u) { u.credit = (u.credit || 0) + (a.paidAmount || 0); await saveUser(store, u); }
    }
    return a;
  }

  const log = (a, who, what) => { a.history ||= []; a.history.push({ at: new Date().toISOString(), by: who.id, byName: firstName(who.name), what }); };

  const route = async function route(req, store, seg) {
    const M = req.method;
    const url = new URL(req.url);
    const q = (k) => url.searchParams.get(k);

    // ---------- dono: configurações da agenda ----------
    if (seg[0] === "admin" && seg[1] === "agenda-settings") {
      await requireUser(req, store, "dono");
      if (M === "GET") return json(await getAgendaSettings(store));
      if (M === "PUT") {
        const b = await body(req);
        const cur = await getAgendaSettings(store);
        const next = { ...cur };
        if (b.services !== undefined) next.services = guard(() => cleanServices(b.services, Object.keys(PLANS)));
        if (b.shop !== undefined) next.shop = guard(() => cleanWeekHours(b.shop, { withBreak: false }));
        for (const [k, min, max] of [["slotMin", 5, 60], ["bookAheadDays", 1, 120], ["cancelHours", 0, 48]]) {
          if (b[k] !== undefined) { const v = Math.round(Number(b[k])); if (!Number.isFinite(v) || v < min || v > max) throw bad(`Valor inválido em ${k}.`); next[k] = v; }
        }
        if (b.barberEditsHours !== undefined) next.barberEditsHours = !!b.barberEditsHours;
        if (b.openFrom !== undefined) { if (b.openFrom && !isDate(b.openFrom)) throw bad("Data de abertura inválida."); next.openFrom = b.openFrom || ""; }
        if (b.closedDays !== undefined) {
          next.closedDays = {};
          for (const [d, why] of Object.entries(b.closedDays || {})) { if (!isDate(d)) throw bad("Data de feriado inválida."); next.closedDays[d] = String(why || "").trim().slice(0, 40); }
          if (Object.keys(next.closedDays).length > 60) throw bad("No máximo 60 dias fechados.");
        }
        if (b.perms !== undefined) { next.perms = {}; for (const k of Object.keys(BARBER_PERMS)) next.perms[k] = b.perms[k] !== false; }
        if (b.fiadoAtendBarbers !== undefined) next.fiadoAtendBarbers = (Array.isArray(b.fiadoAtendBarbers) ? b.fiadoAtendBarbers : []).map(String).filter((x) => /^[\w-]{1,40}$/.test(x)).slice(0, 30);
        for (const k of ["allowRefund", "noShowSpendsWeek"]) if (b[k] !== undefined) next[k] = !!b[k];
        if (b.holdMinutes !== undefined) { const v = Math.round(Number(b.holdMinutes)); if (!(v >= 5 && v <= 60)) throw bad("Tempo para pagar: entre 5 e 60 minutos."); next.holdMinutes = v; }
        if (b.payOptions !== undefined) {
          next.payOptions = { pix: !!b.payOptions.pix, cartao: !!b.payOptions.cartao, dinheiro: !!b.payOptions.dinheiro };
          if (!Object.values(next.payOptions).some(Boolean)) throw bad("Deixe pelo menos uma forma de pagamento ligada.");
        }
        if (b.firstCut !== undefined) {
          const p = Math.round(Number(b.firstCut.price)); if (!(p >= 0 && p <= 100000)) throw bad("Preço do 1º corte inválido.");
          next.firstCut = { ...defaultAgendaSettings().firstCut, ...(cur.firstCut || {}), on: !!b.firstCut.on, price: p };
          if (b.firstCut.since && isDate(b.firstCut.since)) next.firstCut.since = b.firstCut.since;
        }
        if (b.cancelText !== undefined) { const v = String(b.cancelText).trim(); if (v.length < 10) throw bad("Escreva o aviso de cancelamento."); next.cancelText = v.slice(0, 500); }
        next.updatedAt = new Date().toISOString();
        await store.set("settings/agenda", next);
        // feriado com cliente já marcado: o dono precisa avisar e remarcar
        const onClosed = [];
        for (const d of Object.keys(next.closedDays || {})) {
          if (d < now(ctx, req).date || (cur.closedDays || {})[d] !== undefined) continue;
          for (const a of Object.values((await loadDay(store, d)).appts || {})) if (["marcado", "aguardando_pagamento"].includes(a.status)) onClosed.push({ date: d, start: a.start, clientName: a.clientName, barberName: a.barberName });
        }
        return json({ ...next, onClosed });
      }
    }

    // ---------- dono: equipe ----------
    if (seg[0] === "admin" && seg[1] === "team") {
      const owner = await requireUser(req, store, "dono");
      if (M === "GET" && !seg[2]) {
        const list = await teamUsers(store);
        const realOwner = owner.__recep ? await getUser(store, (await store.get("meta/owner"))?.id) : owner;
        return json({ team: list.map((u) => publicBarber(u, { full: true })), ownerBarber: !!realOwner?.barber, ownerId: realOwner?.id, isRecep: !!owner.__recep, recepPermList: RECEP_PERMS });
      }
      if (M === "POST" && seg[2] === "me") {
        const b = await body(req);
        owner.barber = !!b.barber;
        if (owner.barber && !owner.hours) owner.hours = defaultBarberHours();
        await saveUser(store, owner);
        if (owner.barber) await store.set(`team/${owner.id}`, { id: owner.id }); else await store.del(`team/${owner.id}`);
        return json({ ok: true, ownerBarber: owner.barber });
      }
      if (M === "POST" && !seg[2]) {
        const b = await body(req);
        const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
        if (name.length < 2) throw bad("Informe o nome do barbeiro.");
        const phone = b.salesOnly && !String(b.phone || "").trim() ? null : normalizePhone(b.phone);
        if (!phone && !b.salesOnly) throw bad("Celular inválido. Use DDD + número.");
        if (phone) await freePhoneForTeam(store, phone);
        const u = { id: newId(), role: "barbeiro", name, phone, active: true, ...(b.salesOnly ? { salesOnly: true, ...(b.panel && !owner.__recep ? { panel: true, panelPerms: cleanRecepPerms(b.panelPerms) } : {}) } : {}), tokenVersion: 0, hours: b.hours ? guard(() => cleanWeekHours(b.hours)) : defaultBarberHours(), createdAt: new Date().toISOString() };
        await saveUser(store, u);
        if (phone) await store.set(`phones/${phone}`, { id: u.id });
        await store.set(`team/${u.id}`, { id: u.id });
        return json({ barber: publicBarber(u, { full: true }) }, 201);
      }
      if (seg[2]) {
        const u = await getUser(store, seg[2]);
        if (!u || !(u.role === "barbeiro" || u.id === owner.id)) throw bad("Barbeiro não encontrado.", 404);
        if (owner.__recep && (u.panel || u.role !== "barbeiro")) throw bad("Só o dono mexe no cadastro e nas permissões da recepção.", 403);
        if (M === "PUT" && !seg[3]) {
          const b = await body(req);
          if (b.salesOnly !== undefined && u.role === "barbeiro") u.salesOnly = !!b.salesOnly;
          if (u.role === "barbeiro" && u.salesOnly) {
            if (b.panel !== undefined && !!b.panel !== !!u.panel) { u.panel = !!b.panel; u.tokenVersion = (u.tokenVersion || 0) + 1; } // muda o que ele vê: entra de novo
            if (b.panelPerms !== undefined) u.panelPerms = cleanRecepPerms(b.panelPerms);
          }
          if (b.name !== undefined) { const n = String(b.name).trim().replace(/\s+/g, " "); if (n.length < 2) throw bad("Informe o nome."); u.name = n.slice(0, 80); }
          if (b.phone !== undefined && u.role === "barbeiro" && !(u.salesOnly && !String(b.phone || "").trim())) {
            const phone = normalizePhone(b.phone);
            if (!phone) throw bad("Celular inválido. Use DDD + número.");
            if (phone !== u.phone) {
              await freePhoneForTeam(store, phone);
              await store.del(`phones/${u.phone}`); await store.set(`phones/${phone}`, { id: u.id }); u.phone = phone;
            }
          }
          if (b.hours !== undefined) u.hours = guard(() => cleanWeekHours(b.hours));
          if (b.order !== undefined) u.order = Math.max(0, Math.min(99, Math.round(Number(b.order)) || 0));
          if (b.active !== undefined && u.role === "barbeiro") { u.active = !!b.active; if (!u.active) u.tokenVersion = (u.tokenVersion || 0) + 1; }
          await saveUser(store, u);
          return json({ barber: publicBarber(u, { full: true }) });
        }
        if (M === "POST" && seg[3] === "access" && u.role === "barbeiro") {
          const token = randomToken();
          await store.set(`access/${token}`, { uid: u.id, exp: Date.now() + ACCESS_DAYS * 864e5 });
          const link = `${publicBase(req)}/acesso/${token}`;
          const message = u.salesOnly && u.panel
            ? `Olá, ${firstName(u.name)}! Este é o seu acesso ao painel da Barbearia do Queiroz (recepção). Toque no link e crie o seu código de 4 números: ${link}`
            : `Olá, ${firstName(u.name)}! Este é o seu acesso ao app da Barbearia do Queiroz, onde fica a sua agenda. Toque no link e crie o seu código de 4 números: ${link}`;
          return json({ link, message, whatsapp: `https://wa.me/${u.phone}?text=${encodeURIComponent(message)}` });
        }
      }
    }

    if (seg[0] !== "agenda") return null;
    const me = await requireUser(req, store);
    const settings = await getAgendaSettings(store);
    const nw = now(ctx, req);
    const can = (me, k) => { if (me.role === "barbeiro" && !permsOf(settings)[k]) throw bad("O dono desligou essa opção para o barbeiro.", 403); };

    // Serviços, barbeiros e regras (cliente e equipe)
    if (M === "GET" && seg[1] === "info") {
      const team = (await teamUsers(store)).filter((u) => u.active !== false && !u.salesOnly);
      return json({
        services: withPhotos(settings.services.filter((s) => s.active), await mediaIndex(store), "svc"), slotMin: settings.slotMin, bookAheadDays: settings.bookAheadDays, openFrom: settings.openFrom > nw.date ? settings.openFrom : "",
        cancelHours: settings.cancelHours, shop: settings.shop, closedDays: settings.closedDays || {}, barberEditsHours: settings.barberEditsHours, perms: { ...permsOf(settings), fiadoAtend: me.role === "dono" || (settings.fiadoAtendBarbers || []).includes(me.id) }, permLabels: BARBER_PERMS,
        fiadoAtendBarbers: me.role === "dono" ? settings.fiadoAtendBarbers || [] : undefined,
        barbers: team.map((u) => publicBarber(u)), today: nw.date, nowMin: nw.min, weekdays: WEEKDAYS,
      });
    }

    // Horários livres de um dia (para um serviço)
    if (M === "GET" && seg[1] === "slots") {
      const date = q("date");
      if (!isDate(date)) throw bad("Data inválida.");
      const { dur, steps } = parseServices(settings, (q("services") || "").split(",").filter(Boolean));
      const day = await loadDay(store, date);
      let team = (await teamUsers(store)).filter((u) => u.active !== false && !u.salesOnly);
      if (q("barber")) team = team.filter((u) => u.id === q("barber"));
      return json({
        date, label: dateLabel(date), dur,
        barbers: team.map((b) => ({ id: b.id, name: b.name, short: firstName(b.name), works: !!workHours(b, settings, date),
          slots: freeSlots({ day, barber: b, settings, date, dur, steps, nowDate: nw.date, nowMin: nw.min }).map(toHHMM) })),
      });
    }

    // ---------- cliente ----------
    if (me.role === "cliente" && seg[1] === "my") {
      if (!me.birthDate) throw bad("Complete seu cadastro antes de continuar.", 403);
      const t = nw.t;

      // Meus horários, crédito e situação do plano
      if (M === "GET" && !seg[2]) {
        const all = await clientAppts(store, me.id);
        const view = (a) => ({ ...viewAppt(a, me), canChange: ["marcado", "aguardando_pagamento"].includes(a.status) && minutesUntil(a.date, a.start, nw.date, nw.min) > 0,
          inTime: minutesUntil(a.date, a.start, nw.date, nw.min) >= settings.cancelHours * 60 });
        const upcoming = all.filter((a) => ["marcado", "aguardando_pagamento", "em_atendimento"].includes(a.status) && occupies(a) && (a.date > nw.date || (a.date === nw.date && toMin(a.end) > nw.min - 60))).map(view);
        const past = all.filter((a) => !upcoming.some((u) => u.id === a.id)).reverse().slice(0, 15).map(view);
        const fcm = await firstCutFor(store, settings, me, null, null);
        return json({ upcoming, past, openFrom: settings.openFrom > nw.date ? settings.openFrom : "", credit: me.credit || 0, firstCut: fcm ? { svc: fcm.svc, price: fcm.price } : null, dependents: (me.dependents || []).filter((d) => d.active !== false).map((d) => ({ id: d.id, name: d.name, plan: d.plan || "nenhum" })),
          cancelHours: settings.cancelHours, cancelText: settings.cancelText.replace(/\{horas\}/g, settings.cancelHours), allowRefund: settings.allowRefund, payOptions: settings.payOptions });
      }

      // Orçamento: quanto vai custar e o que o plano cobre
      if (M === "GET" && seg[2] === "quote") {
        const date = q("date") || nw.date;
        if (!isDate(date)) throw bad("Data inválida.");
        const ids = (q("services") || "").split(",").filter(Boolean);
        const who = await whoFor(store, me, q("dependent") || null, t);
        const week = await weekApptsFor(store, me.id, date, who.dependentId, who.limit);
        const fcq = await firstCutFor(store, settings, me, who.dependentId, q("replaces"));
        const qt = guard(() => quote({ settings, plan: who.plan, planOk: who.planOk, serviceIds: ids, weekAppts: week, ignoreId: q("replaces"), firstCut: fcq, limit: who.limit, date }));
        const lines = qt.items.filter((i) => !i.covered).map((i) => ({ id: i.id, price: i.price }));
        const coupons = q("replaces") ? [] : usableCoupons(me, nw.date).map((c) => ({ id: c.id, label: c.label, expires: c.expires, off: couponOff(c, "svc", lines, nw.date) })).filter((c) => c.off > 0);
        return json({ ...qt, who: who.name, planState: who.status.state, credit: me.credit || 0, payOptions: settings.payOptions, coupons });
      }

      // Marcar (ou remarcar) horário
      if (M === "POST" && seg[2] === "book") {
        const b = await body(req);
        if (!isDate(b.date) || !isHHMM(b.start || "")) throw bad("Escolha o dia e o horário.");
        if (b.date < nw.date || (b.date === nw.date && toMin(b.start) <= nw.min)) throw bad("Esse horário já passou.");
        if (settings.openFrom && b.date < settings.openFrom) throw bad(`A agenda pelo app abre no dia ${settings.openFrom.split("-").reverse().join("/")}. Escolha um dia a partir dessa data.`);
        const base = settings.openFrom > nw.date ? settings.openFrom : nw.date;
        if (b.date > addDays(base, settings.bookAheadDays)) throw bad(`Dá para marcar com até ${settings.bookAheadDays} dias de antecedência.`);
        if (settings.closedDays?.[b.date] !== undefined) throw bad(`A barbearia está fechada neste dia${settings.closedDays[b.date] ? ` (${settings.closedDays[b.date]})` : ""}. Escolha outro dia.`);
        const sv = parseServices(settings, b.services);
        let old = null;
        if (b.replaces) {
          const [od, oid] = String(b.replaces).split("/");
          old = isDate(od) ? (await loadDay(store, od)).appts?.[oid] : null;
          if (!old || old.clientId !== me.id || !["marcado", "aguardando_pagamento"].includes(old.status)) throw bad("Horário para remarcar não encontrado.", 404);
          if (minutesUntil(old.date, old.start, nw.date, nw.min) < settings.cancelHours * 60) throw bad(`Remarcar só até ${settings.cancelHours}h antes. Fale com a barbearia pelo WhatsApp.`);
        }
        const who = await whoFor(store, me, b.dependentId || null, t);
        const week = await weekApptsFor(store, me.id, b.date, who.dependentId, who.limit);
        const fcb = await firstCutFor(store, settings, me, who.dependentId, old ? `${old.date}/${old.id}` : null);
        const qt = guard(() => quote({ settings, plan: who.plan, planOk: who.planOk, serviceIds: sv.list.map((x) => x.id), weekAppts: week, ignoreId: old?.id, firstCut: fcb, limit: who.limit, date: b.date }));
        // barbeiro: um escolhido ou "qualquer um" (o primeiro com o horário livre)
        const day = await loadDay(store, b.date);
        let team = (await teamUsers(store)).filter((u) => u.active !== false && !u.salesOnly);
        if (b.barberId && b.barberId !== "any") team = team.filter((u) => u.id === b.barberId);
        const barber = team.find((u) => freeSlots({ day, barber: u, settings, date: b.date, dur: sv.dur, steps: sv.steps, nowDate: nw.date, nowMin: nw.min }).map(toHHMM).includes(b.start));
        if (!barber) throw bad("Esse horário acabou de ser ocupado. Escolha outro.", 409);
        // cupom de desconto (de um aviso do dono): só em horário novo, não em remarcação
        let coupon = null, couponOffV = 0;
        if (old?.couponId) { // remarcar leva o cupom junto
          coupon = (me.coupons || []).find((c) => c.id === old.couponId) || { id: old.couponId, label: old.couponLabel };
          couponOffV = Math.min(old.couponOff || 0, qt.total); qt.total -= couponOffV; coupon = { ...coupon, carried: true };
        } else if (b.couponId && !old) {
          coupon = usableCoupons(me, nw.date).find((c) => c.id === b.couponId);
          couponOffV = couponOff(coupon, "svc", qt.items.filter((i) => !i.covered).map((i) => ({ id: i.id, price: i.price })), nw.date);
          if (!couponOffV) throw bad("Esse cupom não vale para este horário.");
          qt.total -= couponOffV;
        }
        // forma de pagamento do que o plano não cobre
        let toPay = qt.total;
        const carried = old && old.paid ? (old.paidAmount || 0) : 0; // remarcar leva junto o que já foi pago
        const creditAvail = (me.credit || 0) + (old?.creditUsed || 0);
        let creditUsed = 0;
        if (carried) toPay = Math.max(0, toPay - carried);
        if (b.useCredit && toPay > 0 && creditAvail > 0) { creditUsed = Math.min(creditAvail, toPay); toPay -= creditUsed; }
        let payment = qt.usesPlan && qt.total === 0 ? "plano" : b.payment;
        if (toPay === 0 && payment !== "plano") payment = carried ? old.payment : "credito";
        else if (toPay > 0) {
          if (!["pix", "cartao", "dinheiro"].includes(payment) || !settings.payOptions[payment]) throw bad("Escolha a forma de pagamento.");
        }
        const advance = toPay > 0 && (payment === "pix" || payment === "cartao");
        const startMin = toMin(b.start);
        const appt = {
          id: newId(), date: b.date, start: b.start, dur: sv.dur, end: toHHMM(startMin + sv.dur), ...(sv.steps ? { steps: sv.steps } : {}),
          barberId: barber.id, barberName: firstName(barber.name),
          clientId: me.id, clientName: who.name, clientPhone: me.phone, dependentId: who.dependentId,
          holderName: who.dependentId ? me.name : null,
          services: sv.list.map((x) => x.id), serviceNames: sv.names, items: qt.items,
          price: qt.total, toPay, creditUsed, usesPlan: qt.usesPlan, payment, couponId: coupon?.id || null, couponOff: couponOffV || 0, couponLabel: coupon?.label || null,
          paid: !!carried && toPay === 0, paidAmount: carried || 0, paidMethod: carried ? old.paidMethod : null,
          troco: payment === "dinheiro" && b.troco ? String(b.troco).slice(0, 20) : null,
          note: b.note ? String(b.note).slice(0, 200) : "",
          status: advance ? "aguardando_pagamento" : "marcado", holdUntil: advance ? Date.now() + settings.holdMinutes * 60000 : undefined,
          createdBy: { id: me.id, role: "cliente", name: firstName(me.name) }, createdAt: new Date().toISOString(),
          replaces: old ? `${old.date}/${old.id}` : null,
        };
        log(appt, me, old ? "remarcou pelo app" : "marcou pelo app");
        await bookAppt(store, appt);
        if (qt.items.some((i) => i.firstCut)) { me.firstCutAppt = `${appt.date}/${appt.id}`; await saveUser(store, me); }
        // crédito: desconta o usado agora (e devolve o que estava no horário antigo)
        const excess = carried > qt.total ? carried - qt.total : 0; // remarcou para algo mais barato: a diferença vira crédito
        if (coupon) { const c = (me.coupons || []).find((x) => x.id === coupon.id); if (c) { c.usedAt ||= new Date().toISOString(); c.usedOn = `appt:${appt.date}/${appt.id}`; } }
        if (creditUsed || old?.creditUsed || excess || coupon) { me.credit = creditAvail - creditUsed + excess; await saveUser(store, me); }
        if (old) {
          await updateAppt(store, old.date, old.id, (a) => { a.status = "cancelado"; a.canceledAt = new Date().toISOString(); a.canceledBy = { id: me.id, role: "cliente", name: firstName(me.name) }; a.cancelReason = "Remarcado"; a.movedTo = `${appt.date}/${appt.id}`; if (a.paid) a.paidMovedTo = appt.id; log(a, me, "remarcou"); });
        }
        // aviso no celular do barbeiro (se o horário precisa de Pix/cartão antes, avisa quando o pagamento chegar)
        if (appt.status === "marcado") {
          if (old && old.barberId !== appt.barberId) await notifyAppt(store, old, "cancelou");
          await notifyAppt(store, appt, old && old.barberId === appt.barberId ? "remarcou" : "marcou");
        }
        let payUrl = null;
        if (advance) {
          try { payUrl = await startCheckout(req, store, { kind: "appt", uid: me.id, date: appt.date, apptId: appt.id, amount: toPay, description: `${sv.names} ${dShortServer(appt.date)} ${appt.start} - Barbearia do Queiroz`, customer: { name: me.name, phone: me.phone } }); }
          catch (e) {
            await updateAppt(store, appt.date, appt.id, (a) => { a.status = "cancelado"; a.cancelReason = "Falha ao abrir o pagamento"; });
            throw bad("Não deu para abrir o pagamento agora. Tente de novo ou escolha pagar na barbearia.", 502);
          }
        }
        return json({ appt: viewAppt(appt, me), payUrl, holdMinutes: settings.holdMinutes }, 201);
      }

      // Pagar de novo um horário que está esperando pagamento
      if (M === "POST" && seg[2] === "pay" && seg[3] && seg[4]) {
        const a = (await loadDay(store, seg[3])).appts?.[seg[4]];
        if (!a || a.clientId !== me.id || a.status !== "aguardando_pagamento" || !occupies(a)) throw bad("Esse horário não está mais guardado. Marque de novo.", 410);
        const payUrl = await startCheckout(req, store, { kind: "appt", uid: me.id, date: a.date, apptId: a.id, amount: a.toPay, description: `${a.serviceNames} ${dShortServer(a.date)} ${a.start} - Barbearia do Queiroz`, customer: { name: me.name, phone: me.phone } });
        return json({ payUrl });
      }

      // Cancelar
      if (M === "POST" && seg[2] === "cancel" && seg[3] && seg[4]) {
        const b = await body(req);
        const inTimeNow = (a) => minutesUntil(a.date, a.start, nw.date, nw.min) >= settings.cancelHours * 60;
        let refund = null, creditBack = 0;
        const a = await updateAppt(store, seg[3], seg[4], (a) => {
          if (a.clientId !== me.id) throw bad("Sem permissão.", 403);
          if (!["marcado", "aguardando_pagamento"].includes(a.status)) throw bad("Esse horário não pode mais ser cancelado.");
          if (minutesUntil(a.date, a.start, nw.date, nw.min) <= 0) throw bad("Esse horário já começou.");
          const inTime = inTimeNow(a);
          a.status = "cancelado"; a.canceledAt = new Date().toISOString(); a.canceledBy = { id: me.id, role: "cliente", name: firstName(me.name) };
          a.cancelReason = inTime ? "Cancelado pelo cliente" : "Cancelado em cima da hora";
          if (!inTime) { a.lateCancel = true; }
          if (inTime) {
            creditBack = a.creditUsed || 0;
            if (a.paid && a.paidAmount) {
              if (b.refund === "devolucao" && settings.allowRefund) { refund = { amount: a.paidAmount, method: a.paidMethod || a.payment }; a.refund = "devolucao"; }
              else { creditBack += a.paidAmount; a.refund = "credito"; }
            }
          }
          log(a, me, inTime ? "cancelou a tempo" : "cancelou em cima da hora");
        });
        // cancelou a tempo: o cupom volta para usar de novo
        const cp = a.couponId && !a.lateCancel ? (me.coupons || []).find((c) => c.id === a.couponId && c.usedOn === `appt:${a.date}/${a.id}`) : null;
        if (cp) { cp.usedAt = null; cp.usedOn = null; }
        if (creditBack || cp) { me.credit = (me.credit || 0) + creditBack; await saveUser(store, me); }
        if (refund) await store.set(`refunds/${a.date}-${a.id}`, { apptKey: `${a.date}/${a.id}`, uid: me.id, name: me.name, phone: me.phone, amount: refund.amount, method: refund.method, orderNsu: a.orderNsu || null, at: new Date().toISOString(), done: false });
        await notifyAppt(store, a, "cancelou");
        return json({ appt: viewAppt(a, me), creditBack, refund: !!refund, credit: me.credit || 0, late: !!a.lateCancel });
      }
    }

    // ---------- daqui para baixo: só equipe ----------
    if (!isStaff(me)) throw bad("Sem permissão.", 403);

    // Agenda de um dia
    if (M === "GET" && seg[1] === "day") {
      const date = q("date") || nw.date;
      if (!isDate(date)) throw bad("Data inválida.");
      const day = await loadDay(store, date);
      const team = (await teamUsers(store)).filter((u) => u.active !== false && !u.salesOnly);
      const barbers = team.map((b) => ({ ...publicBarber(b), work: (() => { const w = workHours(b, settings, date); return w && { start: toHHMM(w.start), end: toHHMM(w.end), breakStart: w.breakStart !== null ? toHHMM(w.breakStart) : null, breakEnd: w.breakEnd !== null ? toHHMM(w.breakEnd) : null }; })() }));
      // Pix antecipado que não foi pago a tempo: aparece como cancelado (o horário já voltou a ficar livre).
      const appts = Object.values(day.appts || {}).map((a) => (a.status === "aguardando_pagamento" && !occupies(a) ? { ...a, status: "cancelado", cancelReason: "Não pagou a tempo" } : a))
        .map((a) => viewAppt(a, me)).sort((a, b) => a.start.localeCompare(b.start));
      const blocks = Object.values(day.blocks || {}).filter((b) => me.role === "dono" || b.barberId === me.id).sort((a, b) => a.start.localeCompare(b.start));
      // etiqueta PIX ATRASADO / plano pausado para a equipe ver na agenda
      const ids = [...new Set(appts.filter((a) => a.clientId && !a.busy && (a.usesPlan || a.payment === "plano")).map((a) => `${a.clientId}|${a.dependentId || ""}`))];
      const states = {};
      await Promise.all(ids.map(async (k) => { const [cid, dep] = k.split("|"); const u = await getUser(store, cid); if (u) states[k] = (await planState(store, u, nw.t, dep || null)).state; }));
      for (const a of appts) { const st = states[`${a.clientId}|${a.dependentId || ""}`]; if (st === "atrasado" || st === "pausado") a.planFlag = st; }
      return json({ date, label: dateLabel(date), today: nw.date, nowMin: nw.min, isToday: date === nw.date, barbers, appts, blocks, me: { id: me.id, role: me.role } });
    }

    // Busca de cliente para encaixe (barbeiro não vê a lista inteira nem o celular completo)
    if (M === "GET" && seg[1] === "clients") {
      const term = String(q("q") || "").trim().toLowerCase();
      const digits = term.replace(/\D/g, "");
      if (term.length < 2) return json({ clients: [] });
      const keys = await store.list("users/");
      const users = (await Promise.all(keys.map((k) => store.get(k)))).filter((u) => u && u.role === "cliente" && u.active !== false);
      const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      const nt = norm(term);
      const found = users.filter((u) => norm(u.name).includes(nt) || (digits.length >= 4 && (u.phone || "").includes(digits))).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")).slice(0, 10);
      return json({ clients: found.map((u) => ({
        id: u.id, name: u.name, plan: u.plan || "nenhum", planName: PLANS[u.plan]?.name || "Sem plano",
        phoneLabel: u.phone ? (me.role === "dono" ? formatPhone(u.phone) : `final ${u.phone.slice(-4)}`) : "sem celular",
      })) });
    }

    // Pré-cadastro rápido pela equipe (celular opcional, ex.: senhor sem WhatsApp)
    if (M === "POST" && seg[1] === "clients") {
      can(me, "cadastrar");
      const b = await body(req);
      // veio indicado por um cliente? (código) → indicação do cliente, não conta na meta do barbeiro
      let ref = null;
      const code = String(b.refCode || "").trim().toUpperCase();
      if (code) { ref = await store.get(`refcode/${code}`); if (!ref) throw bad("Código de indicação não encontrado. Confira com o cliente ou deixe em branco."); }
      const u = await createClient(store, { name: b.name, phone: b.phone || null, allowNoPhone: true, createdBy: me.id }, nw.t);
      if (ref && ref.uid !== u.id) { const fresh = await getUser(store, u.id); fresh.referredBy = ref.uid; await saveUser(store, fresh); }
      return json({ client: { id: u.id, name: u.name, planName: "Sem plano", phoneLabel: u.phone ? formatPhone(u.phone) : "sem celular" } }, 201);
    }

    // Novo agendamento (encaixe) ou atendimento já feito
    if (M === "POST" && seg[1] === "appts" && !seg[2]) {
      const b = await body(req);
      if (!isDate(b.date) || !isHHMM(b.start || "")) throw bad("Escolha o dia e o horário.");
      const barberId = me.role === "barbeiro" ? me.id : (b.barberId || me.id);
      const barber = await barberOrFail(store, barberId);
      const sv = parseServices(settings, b.services);
      if (Array.isArray(b.steps) && b.steps.some((x) => x.t === "pausa")) { try { sv.steps = cleanSteps(b.steps); } catch (e) { throw bad(e.message); } sv.dur = sv.steps.reduce((x, y) => x + y.min, 0); }
      const done = !!b.done;
      can(me, done ? "registrar" : "encaixar"); if (!b.clientId) can(me, "semCadastro");
      if (!done && (b.date < nw.date || (b.date === nw.date && toMin(b.start) + sv.dur <= nw.min))) throw bad("Esse horário já passou. Para algo que já aconteceu, use “Registrar atendimento feito”.");
      let client = null;
      if (b.clientId) {
        client = await getUser(store, b.clientId);
        if (!client || client.role !== "cliente") throw bad("Cliente não encontrado.", 404);
      } else if (!String(b.clientName || "").trim()) throw bad("Escolha o cliente.");
      let payment = PAYMENTS.includes(b.payment) ? b.payment : "dinheiro";
      if (payment === "plano" && (!client || !client.plan || client.plan === "nenhum")) throw bad("Esse cliente não tem plano. Escolha outra forma de pagamento.");
      const pDays = payment === "plano" ? PLANS[client.plan]?.days : null;
      if (pDays && !pDays.includes(weekday(b.date))) throw bad(`O plano de ${firstName(client.name)} vale só de ${daysLabel(pDays)}. Neste dia o corte é avulso: escolha outra forma de pagamento.`);
      // Mesma regra do app do cliente: o plano cobre só o que cobre (serviços do plano, 1 por semana, plano em dia,
      // dias do plano); o resto sai pelo preço (extras com preço de assinante) e é pago na forma escolhida.
      const fc = client ? await firstCutFor(store, settings, client, null, null) : null;
      let qt;
      if (client && PLANS[client.plan]) {
        const who = await whoFor(store, client, null, nw.t);
        const week = await weekApptsFor(store, client.id, b.date, null, who.limit);
        qt = guard(() => quote({ settings, plan: who.plan, planOk: who.planOk, serviceIds: sv.list.map((s) => s.id), weekAppts: week, firstCut: fc, limit: who.limit, date: b.date }));
      } else {
        qt = guard(() => quote({ settings, plan: null, planOk: false, serviceIds: sv.list.map((s) => s.id), firstCut: fc, date: b.date }));
      }
      if (qt.usesPlan && qt.total === 0) payment = "plano";
      else if (payment === "plano") payment = ["pix", "dinheiro", "cartao"].includes(b.payRest) ? b.payRest : "dinheiro";
      const price = qt.total, firstCutOn = qt.items.some((i) => i.firstCut);
      const w = workHours(barber, settings, b.date);
      const startMin = toMin(b.start);
      const outside = !w || startMin < w.start || startMin + sv.dur > w.end;
      const appt = {
        id: newId(), date: b.date, start: b.start, dur: sv.dur, end: toHHMM(startMin + sv.dur), ...(sv.steps ? { steps: sv.steps } : {}),
        barberId: barber.id, barberName: firstName(barber.name),
        clientId: client?.id || null, clientName: client?.name || String(b.clientName).trim().slice(0, 80), clientPhone: client?.phone || null,
        services: sv.list.map((s) => s.id), serviceNames: sv.names,
        items: qt.items, price, usesPlan: qt.usesPlan, payment, ...(firstCutOn ? { firstCut: true } : {}), ...(qt.note ? { planNote: qt.note } : {}),
        troco: payment === "dinheiro" && b.troco ? String(b.troco).slice(0, 20) : null,
        note: b.note ? String(b.note).slice(0, 200) : "",
        status: done ? "atendido" : "marcado", outsideHours: outside,
        createdBy: { id: me.id, role: me.role, name: firstName(me.name) }, createdAt: new Date().toISOString(),
        finishedAt: done ? new Date().toISOString() : null, registeredLater: done,
      };
      log(appt, me, done ? "registrou atendimento feito" : "marcou");
      await bookAppt(store, appt, { allowOverlap: done });
      if (firstCutOn) { const fresh = await getUser(store, client.id); fresh.firstCutAppt = `${appt.date}/${appt.id}`; await saveUser(store, fresh); }
      if (done) await ctx.onApptFinished?.(store, appt);
      return json({ appt: viewAppt(appt, me), note: qt.note || null }, 201);
    }

    // Preço do encaixe antes de salvar (o barbeiro vê o que o plano cobre e quanto cobrar)
    if (M === "GET" && seg[1] === "quote") {
      const u = new URL(req.url);
      const date = u.searchParams.get("date"), cid = u.searchParams.get("clientId");
      if (!isDate(date || "")) throw bad("Escolha o dia.");
      const sv = parseServices(settings, (u.searchParams.get("services") || "").split(",").filter(Boolean));
      const client = cid ? await getUser(store, cid) : null;
      if (!client || client.role !== "cliente") return json({ items: sv.list.map((s) => ({ id: s.id, name: s.name, price: s.price, covered: false })), total: sv.price, usesPlan: false, note: null });
      const fc = await firstCutFor(store, settings, client, null, null);
      if (!PLANS[client.plan]) return json(guard(() => quote({ settings, plan: null, planOk: false, serviceIds: sv.list.map((s) => s.id), firstCut: fc, date })));
      const who = await whoFor(store, client, null, nw.t);
      const week = await weekApptsFor(store, client.id, date, null, who.limit);
      return json(guard(() => quote({ settings, plan: who.plan, planOk: who.planOk, serviceIds: sv.list.map((s) => s.id), weekAppts: week, firstCut: fc, limit: who.limit, date })));
    }

    // Ações sobre um agendamento
    if (M === "POST" && seg[1] === "appts" && seg[2] && seg[3] && seg[4]) {
      const [date, id, action] = [seg[2], seg[3], seg[4]];
      if (!isDate(date)) throw bad("Data inválida.");
      const b = await body(req);
      if (action === "cancel" || action === "noshow") can(me, "cancelar");
      // Pendurar o atendimento no fiado do cliente (na hora de finalizar ou depois de atendido)
      const wantFiado = action === "fiado" || (action === "finish" && b.fiado);
      let fiadoClient = null, fiadoAmount = 0, undoFiado = null;
      if (wantFiado) {
        // padrão: só o dono. O dono libera barbeiros escolhidos em Equipe › Permissões do barbeiro.
        if (me.role !== "dono" && !(settings.fiadoAtendBarbers || []).includes(me.id)) throw bad("Só o dono pode mandar o atendimento para pagar junto com o plano.", 403);
        const cur = (await store.get(`days/${date}`))?.appts?.[id]; if (!cur) throw bad("Agendamento não encontrado.", 404);
        if (!cur.clientId) throw bad("Cliente sem cadastro não pode pagar junto com o plano. Cadastre o cliente (nome e celular) antes.");
        if (cur.fiado) throw bad("Esse atendimento já vai junto com o plano.");
        if (cur.paid) throw bad("Esse atendimento já foi pago.");
        fiadoAmount = cur.toPay ?? cur.price ?? 0;
        if (!(fiadoAmount > 0)) throw bad("Esse atendimento não tem valor a pagar (plano ou crédito).");
        fiadoClient = await getUser(store, cur.clientId); if (!fiadoClient) throw bad("Cliente não encontrado.", 404);
      }
      const a = await updateAppt(store, date, id, (a, day) => {
        if (me.role === "barbeiro" && a.barberId !== me.id) throw bad("Esse cliente é de outro barbeiro.", 403);
        const st = a.status;
        if (action === "steps") {
          // ajustar etapas e tempos (química) deste horário: mais ou menos demãos/pausas, tempo de cada uma
          if (!["marcado", "aguardando_pagamento", "em_atendimento"].includes(st)) throw bad("Esse horário não pode mais ser ajustado.");
          let steps = null;
          if (Array.isArray(b.steps) && b.steps.length) { try { steps = cleanSteps(b.steps); } catch (e) { throw bad(e.message); } }
          const dur = steps ? steps.reduce((x, y) => x + y.min, 0) : Math.round(Number(b.dur || a.dur));
          if (!(dur >= 5 && dur <= 600)) throw bad("Duração inválida.");
          const c = conflictFor(day, a.barberId, toMin(a.start), toMin(a.start) + dur, a.id, steps && steps.some((x) => x.t === "pausa") ? steps : null);
          if (c) throw bad(c === "Esse horário está fechado na agenda do barbeiro." ? c : "Com esses tempos, bate em outro horário da agenda. Ajuste os tempos ou mude o outro cliente.", 409);
          if (steps && steps.some((x) => x.t === "pausa")) a.steps = steps; else delete a.steps;
          a.dur = dur; a.end = toHHMM(toMin(a.start) + dur); log(a, me, "ajustou etapas e tempos");
        } else if (action === "start") {
          if (st !== "marcado") throw bad("Esse atendimento não está marcado.");
          if (date !== nw.date) throw bad("Só dá para iniciar atendimento de hoje.");
          a.status = "em_atendimento"; a.startedAt = new Date().toISOString(); log(a, me, "iniciou");
        } else if (action === "finish") {
          if (st !== "em_atendimento" && st !== "marcado") throw bad("Esse atendimento não pode ser finalizado.");
          a.finishedAt = new Date().toISOString();
          if (st === "em_atendimento" && a.startedAt) a.durationMin = Math.max(1, Math.round((Date.parse(a.finishedAt) - Date.parse(a.startedAt)) / 60000));
          a.status = "atendido"; log(a, me, "finalizou");
          if (wantFiado) { a.fiado = { amount: fiadoAmount, at: new Date().toISOString(), by: firstName(me.name) }; log(a, me, "mandou para pagar junto com o plano"); }
        } else if (action === "fiado") {
          if (st !== "atendido") throw bad("Finalize o atendimento antes.");
          a.fiado = { amount: fiadoAmount, at: new Date().toISOString(), by: firstName(me.name) }; log(a, me, "mandou para pagar junto com o plano");
        } else if (action === "noshow") {
          if (st !== "marcado") throw bad("Só dá para marcar falta em quem está marcado.");
          a.status = "falta"; log(a, me, "marcou falta");
        } else if (action === "cancel") {
          if (st !== "marcado") throw bad("Só dá para cancelar o que ainda está marcado.");
          a.status = "cancelado"; a.canceledAt = new Date().toISOString(); a.canceledBy = { id: me.id, role: me.role, name: firstName(me.name) };
          a.cancelReason = b.reason ? String(b.reason).slice(0, 120) : ""; log(a, me, "cancelou");
        } else if (action === "undo") {
          if (st === "falta" || st === "em_atendimento") { a.status = "marcado"; delete a.startedAt; log(a, me, "desfez"); }
          else if (st === "atendido" && !a.registeredLater) { a.status = a.startedAt ? "em_atendimento" : "marcado"; delete a.finishedAt; delete a.durationMin; if (a.fiado) { undoFiado = a.fiado; delete a.fiado; } log(a, me, "desfez finalizar"); }
          else throw bad("Nada para desfazer.");
        } else throw bad("Ação inválida.", 404);
      });
      if (wantFiado && a.fiado) {
        const u = await getUser(store, a.clientId);
        u.fiado ||= { enabled: false, limit: 3000, balance: 0, items: [] };
        u.fiado.balance = (u.fiado.balance || 0) + a.fiado.amount;
        u.fiado.items = [...(u.fiado.items || []), { date: a.date, what: a.serviceNames, total: a.fiado.amount, apptId: a.id }].slice(-30);
        await saveUser(store, u);
      }
      if (undoFiado && a.clientId) {
        const u = await getUser(store, a.clientId);
        if (u?.fiado) { u.fiado.balance = Math.max(0, (u.fiado.balance || 0) - undoFiado.amount); u.fiado.items = (u.fiado.items || []).filter((i) => i.apptId !== a.id); await saveUser(store, u); }
      }
      if (action === "finish" && a.status === "atendido") await ctx.onApptFinished?.(store, a);
      return json({ appt: viewAppt(a, me) });
    }

    // Fechar horário (igreja, faculdade, folga, almoço)
    if (M === "POST" && seg[1] === "blocks") {
      can(me, "fechar");
      const b = await body(req);
      const barberId = me.role === "barbeiro" ? me.id : (b.barberId || me.id);
      const barber = await barberOrFail(store, barberId);
      if (!isDate(b.date)) throw bad("Escolha o dia.");
      if (b.date < nw.date) throw bad("Esse dia já passou.");
      let start = b.start, end = b.end;
      if (b.allDay) { start = "00:00"; end = "23:59"; }
      if (!isHHMM(start || "") || !isHHMM(end || "") || toMin(end) <= toMin(start)) throw bad("Confira o horário de início e de fim.");
      const repeat = Math.max(1, Math.min(12, Math.round(Number(b.repeatWeeks) || 1)));
      const reason = String(b.reason || "").trim().slice(0, 60) || "Horário fechado";
      const made = [], clashes = [];
      for (let i = 0; i < repeat; i++) {
        const date = addDays(b.date, 7 * i);
        const blk = { id: newId(), barberId: barber.id, date, start, end, reason, allDay: !!b.allDay, by: { id: me.id, role: me.role, name: firstName(me.name) }, at: new Date().toISOString() };
        const clash = await mutate(store, `days/${date}`, (day) => {
          day.blocks ||= {}; day.appts ||= {};
          day.blocks[blk.id] = blk;
          return Object.values(day.appts).filter((a) => a.barberId === barber.id && a.status === "marcado" && toMin(a.start) < toMin(end) && toMin(start) < toMin(a.start) + a.dur).map((a) => ({ date, start: a.start, clientName: a.clientName }));
        }, emptyDay);
        made.push(blk); clashes.push(...clash);
      }
      return json({ blocks: made, clashes }, 201);
    }

    if (M === "DELETE" && seg[1] === "blocks" && seg[2] && seg[3]) {
      await mutate(store, `days/${seg[2]}`, (day) => {
        const blk = day.blocks?.[seg[3]];
        if (!blk) throw bad("Bloqueio não encontrado.", 404);
        if (me.role === "barbeiro" && blk.barberId !== me.id) throw bad("Sem permissão.", 403);
        delete day.blocks[seg[3]];
      }, emptyDay);
      return json({ ok: true });
    }

    // Barbeiro ajusta o próprio horário de trabalho (se o dono permitir); o dono é avisado
    if (seg[1] === "my-hours") {
      const u = me;
      if (!(u.role === "barbeiro" || u.barber)) throw bad("Sem permissão.", 403);
      if (M === "GET") return json({ hours: u.hours || defaultBarberHours(), canEdit: u.role === "dono" || settings.barberEditsHours });
      if (M === "PUT") {
        if (u.role === "barbeiro" && !settings.barberEditsHours) throw bad("O dono desligou a troca de horário pelo barbeiro. Fale com ele.", 403);
        const b = await body(req);
        u.hours = guard(() => cleanWeekHours(b.hours));
        await saveUser(store, u);
        if (u.role === "barbeiro") await store.set(`notices/${new Date().toISOString()}-${randomToken(3)}`, { kind: "horario", uid: u.id, name: u.name, at: new Date().toISOString(), text: `${firstName(u.name)} mudou o próprio horário de trabalho.` });
        return json({ hours: u.hours });
      }
    }

    throw bad("Não encontrado.", 404);
  };
  route.apptPaid = apptPaid;
  /** Quantos cortes do plano o cliente já usou no período (semana, ou mês do plano se o plano dele for por mês). Nunca fala em 5 cortes. */
  route.planUsage = async (store, u, date) => {
    if (!PLANS[u.plan]) return null;
    const limit = u.planCuts || null;
    const settings = await getAgendaSettings(store);
    const spent = (await weekApptsFor(store, u.id, date, null, limit)).filter((a) => spendsPlanWeek(a, settings));
    const ws = weekStart(date);
    return { per: limit?.per || "semana", n: limit?.n || 1, used: spent.length, weekUsed: spent.some((a) => a.date >= ws && a.date <= addDays(ws, 6)) };
  };
  return route;
}
