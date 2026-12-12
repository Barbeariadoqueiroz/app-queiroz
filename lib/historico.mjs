// Histórico de cortes: fotos e anotação do corte (máquina, altura, como foi feito) e observações da equipe
// sobre o cliente. Qualquer barbeiro vê antes de atender, para manter o mesmo padrão. Sem valores (barbeiro
// não vê financeiro). Foto só com autorização do cliente (LGPD): o cliente liga/desliga no app; o barbeiro
// pode registrar que o cliente autorizou na hora, a não ser que o cliente tenha recusado pelo app.
//
// Dados no Blobs:
//   chist/<clientId>              { items: [{ date, apptId }] }  índice das visitas (atendido)
//   cuts/<clientId>/<date>~<appt> { apptId, date, dependentId, barberId, barberName, note, photos: [id], by, at }
//   cutphotos/<id>                { data: "data:image/jpeg;base64,...", clientId, at }
//   cnotes/<clientId>~<dep>       { items: [{ id, text, byId, by, at }] }
//   user.photoConsent             { yes: true|false, via: "cliente"|"equipe", by, at }
import { mutate } from "./store.mjs";
import { newId } from "./auth.mjs";

const firstName = (n) => String(n || "").split(" ")[0];
const MAX_VISITS = 15;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,/;

/** Índice de visitas do cliente. Na 1ª vez, monta lendo a agenda (atendimentos de antes desta função). */
export async function visitIndex(store, clientId) {
  const idx = await store.get(`chist/${clientId}`);
  if (idx) return idx.items || [];
  const items = [];
  for (const k of await store.list("days/")) {
    const day = await store.get(k);
    for (const a of Object.values(day?.appts || {})) if (a.clientId === clientId && a.status === "atendido") items.push({ date: a.date, apptId: a.id });
  }
  items.sort((x, y) => (x.date < y.date ? -1 : 1));
  await store.set(`chist/${clientId}`, { items: items.slice(-60) });
  return items.slice(-60);
}

/**
 * Leva o histórico de um cliente da prévia (prev) para o app publicado (prod), no dia de publicar.
 * Os atendimentos da prévia viram "fase de teste" (sem valores): data, barbeiro, serviço, anotação e fotos
 * (fotos só se o cliente autorizou). Observações da equipe vão junto. Pode rodar de novo sem duplicar.
 */
export async function migrateHistory(prod, prev, fromId, toId, prevDays) {
  const pu = await prev.get(`users/${fromId}`);
  const consent = !!pu?.photoConsent?.yes;
  const r = { visitas: 0, fotos: 0, notas: 0 };
  const legacy = [];
  for (const a of prevDays.filter((a) => a.clientId === fromId)) {
    const cut = await prev.get(`cuts/${fromId}/${a.date}~${a.id}`);
    const photos = [];
    if (consent) for (const id of cut?.photos || []) {
      const ph = await prev.get(`cutphotos/${id}`);
      if (ph) { await prod.set(`cutphotos/${id}`, { ...ph, clientId: toId }); photos.push(id); r.fotos++; }
    }
    await prod.set(`cuts/${toId}/${a.date}~${a.id}`, { legacy: true, apptId: a.id, date: a.date, clientId: toId, dependentId: a.dependentId || null,
      who: a.dependentId ? a.clientName : null, barberId: null, barberName: a.barberName, serviceNames: a.serviceNames, durationMin: a.durationMin || null,
      note: cut?.note || "", photos, by: cut?.by || null, at: cut?.at || null });
    legacy.push({ date: a.date, apptId: a.id, legacy: true });
    r.visitas++;
  }
  if (legacy.length) {
    const cur = await visitIndex(prod, toId);
    const have = new Set(cur.map((i) => i.apptId));
    const items = [...cur, ...legacy.filter((i) => !have.has(i.apptId))].sort((x, y) => (x.date < y.date ? -1 : 1)).slice(-60);
    await prod.set(`chist/${toId}`, { items });
  }
  // observações: dependentes não vão para o app publicado, então tudo fica na ficha do titular
  const notes = [];
  for (const k of await prev.list(`cnotes/${fromId}~`)) notes.push(...((await prev.get(k))?.items || []));
  if (notes.length) {
    const doc = (await prod.get(`cnotes/${toId}~`)) || { items: [] };
    const have = new Set(doc.items.map((n) => n.id));
    const add = notes.filter((n) => !have.has(n.id)).map((n) => ({ ...n, byId: null }));
    doc.items = [...doc.items, ...add].sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, 50);
    await prod.set(`cnotes/${toId}~`, doc); r.notas += add.length;
  }
  if (pu?.photoConsent) {
    const u = await prod.get(`users/${toId}`);
    if (u && !u.photoConsent) { u.photoConsent = { ...pu.photoConsent }; await prod.set(`users/${toId}`, u); }
  }
  return r;
}

/** Todos os atendimentos finalizados da prévia (lido uma vez só na migração). */
export async function attendedAppts(store) {
  const out = [];
  for (const k of await store.list("days/")) for (const a of Object.values((await store.get(k))?.appts || {})) if (a.clientId && a.status === "atendido") out.push(a);
  return out.sort((x, y) => (x.date < y.date ? -1 : 1));
}

export function historicoRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  const isStaff = (u) => u.role === "dono" || u.role === "barbeiro";

  async function onFinished(store, a) {
    if (!a.clientId) return;
    const had = await store.get(`chist/${a.clientId}`);
    if (!had) { await visitIndex(store, a.clientId); return; } // monta já incluindo este
    await mutate(store, `chist/${a.clientId}`, (doc) => {
      doc.items ||= [];
      if (!doc.items.some((i) => i.apptId === a.id)) doc.items.push({ date: a.date, apptId: a.id });
      doc.items.sort((x, y) => (x.date < y.date ? -1 : 1));
      doc.items = doc.items.slice(-60);
    }, () => ({ items: [] }));
  }

  /** Barbeiro só abre o histórico a partir de um horário dele com esse cliente. Dono abre direto. */
  async function checkAccess(store, me, clientId, ref) {
    if (me.role === "dono") return null;
    const [date, apptId] = String(ref || "").split("~");
    const a = date && apptId ? (await store.get(`days/${date}`))?.appts?.[apptId] : null;
    if (!a || a.clientId !== clientId) throw bad("Abra o histórico pelo horário do cliente na sua agenda.", 403);
    if (a.barberId !== me.id) throw bad("Esse cliente é de outro barbeiro.", 403);
    return a;
  }

  const consentOf = (u) => (u?.photoConsent ? { yes: !!u.photoConsent.yes, via: u.photoConsent.via, by: u.photoConsent.by || null, at: u.photoConsent.at } : null);

  async function history(store, clientId, dep, { owner }) {
    const items = (await visitIndex(store, clientId)).slice().reverse();
    const byDate = {};
    const visits = [];
    for (const it of items) {
      if (visits.length >= MAX_VISITS) break;
      if (it.legacy) {
        const c = await store.get(`cuts/${clientId}/${it.date}~${it.apptId}`);
        if (!c) continue;
        if (dep !== undefined && (c.dependentId || "") !== (dep || "")) continue;
        visits.push({ date: c.date, apptId: c.apptId, legacy: true, who: c.who, barberId: null, barberName: c.barberName, serviceNames: c.serviceNames, durationMin: c.durationMin,
          cut: c.note || c.photos.length ? { note: c.note, photos: c.photos, by: c.by, at: c.at } : null });
        continue;
      }
      byDate[it.date] ||= await store.get(`days/${it.date}`);
      const a = byDate[it.date]?.appts?.[it.apptId];
      if (!a || a.status !== "atendido" || a.clientId !== clientId) continue; // desfeito ou trocado
      if (dep !== undefined && (a.dependentId || "") !== (dep || "")) continue;
      const cut = await store.get(`cuts/${clientId}/${a.date}~${a.id}`);
      visits.push({ date: a.date, apptId: a.id, start: a.start, who: a.dependentId ? a.clientName : null, barberId: a.barberId, barberName: a.barberName,
        serviceNames: a.serviceNames, durationMin: a.durationMin || null,
        cut: cut ? { note: cut.note || "", photos: cut.photos || [], by: cut.by, at: cut.at } : null });
    }
    const notesKey = dep === undefined ? null : `cnotes/${clientId}~${dep || ""}`;
    let notes = [];
    if (notesKey) notes = (await store.get(notesKey))?.items || [];
    else for (const k of await store.list(`cnotes/${clientId}~`)) notes.push(...((await store.get(k))?.items || []));
    notes.sort((x, y) => (x.at < y.at ? 1 : -1));
    const lastCut = visits.find((v) => v.cut && (v.cut.note || v.cut.photos.length)) || null;
    return { visits, notes: notes.slice(0, 20), lastCut };
  }

  const route = async function (req, store, seg) {
    if (seg[0] !== "historico") return null;
    const M = req.method;
    const me = await requireUser(req, store);

    // ---------- cliente: autorização de foto ----------
    if (seg[1] === "consentimento") {
      if (me.role !== "cliente") throw bad("Sem permissão.", 403);
      if (M === "GET") return json({ consent: consentOf(me) });
      if (M === "POST") {
        const b = await body(req);
        const yes = !!b.yes;
        me.photoConsent = { yes, via: "cliente", at: new Date().toISOString() };
        await saveUser(store, me);
        let removed = 0;
        if (!yes) {
          // Tirou a autorização: as fotos já guardadas são apagadas (a anotação escrita fica).
          for (const k of await store.list(`cuts/${me.id}/`)) {
            const c = await store.get(k);
            if (!c?.photos?.length) continue;
            for (const id of c.photos) { await store.del(`cutphotos/${id}`); removed++; }
            c.photos = []; await store.set(k, c);
          }
        }
        return json({ consent: consentOf(me), removed });
      }
    }

    if (!isStaff(me)) throw bad("Sem permissão.", 403);
    const url = new URL(req.url);

    // Foto (miniatura e ampliada)
    if (M === "GET" && seg[1] === "foto" && seg[2]) {
      const p = await store.get(`cutphotos/${seg[2]}`);
      if (!p) throw bad("Foto não encontrada.", 404);
      const [, mime, b64] = /^data:([^;]+);base64,(.*)$/.exec(p.data);
      return new Response(Buffer.from(b64, "base64"), { headers: { "content-type": mime, "cache-control": "private, max-age=86400" } });
    }

    // Histórico do cliente: ?ref=<data>~<horário> (barbeiro) e ?dep=<dependente> (opcional)
    if (M === "GET" && seg[1] === "cliente" && seg[2]) {
      const client = await getUser(store, seg[2]);
      if (!client || client.role !== "cliente") throw bad("Cliente não encontrado.", 404);
      const a = await checkAccess(store, me, client.id, url.searchParams.get("ref"));
      const dep = a ? (a.dependentId || "") : url.searchParams.has("dep") ? url.searchParams.get("dep") : undefined;
      const h = await history(store, client.id, dep, { owner: me.role === "dono" });
      return json({ client: { id: client.id, name: a?.clientName || client.name }, consent: consentOf(client), ...h, meId: me.id, owner: me.role === "dono" });
    }

    // Fotos e anotação de um corte (quem atendeu ou o dono)
    if (M === "POST" && seg[1] === "corte" && seg[2] && seg[3]) {
      const [date, apptId] = [seg[2], seg[3]];
      const a = (await store.get(`days/${date}`))?.appts?.[apptId];
      if (!a) throw bad("Atendimento não encontrado.", 404);
      if (!a.clientId) throw bad("Cliente sem cadastro: o histórico precisa da ficha do cliente.");
      if (a.status !== "atendido") throw bad("Finalize o atendimento antes.");
      if (me.role === "barbeiro" && a.barberId !== me.id) throw bad("Só quem atendeu pode registrar esse corte.", 403);
      const b = await body(req);
      const note = String(b.note || "").trim().slice(0, 500);
      const keep = Array.isArray(b.keep) ? b.keep.map(String) : [];
      const fresh = Array.isArray(b.photos) ? b.photos : [];
      for (const p of fresh) if (typeof p !== "string" || !PHOTO_RE.test(p) || p.length > 700000) throw bad("Foto inválida ou muito grande.");
      const key = `cuts/${a.clientId}/${date}~${apptId}`;
      const cur = (await store.get(key)) || null;
      const kept = (cur?.photos || []).filter((id) => keep.includes(id));
      if (kept.length + fresh.length > 3) throw bad("No máximo 3 fotos por corte.");
      const client = await getUser(store, a.clientId);
      if (fresh.length) {
        const c = client?.photoConsent;
        if (c && c.yes === false && c.via === "cliente") throw bad("O cliente recusou foto pelo app. Dá para salvar só a anotação.", 403);
        if (!c?.yes) {
          if (!b.consent) throw bad("Confirme que o cliente autorizou a foto.");
          client.photoConsent = { yes: true, via: "equipe", by: firstName(me.name), at: new Date().toISOString() };
          await saveUser(store, client);
        }
      }
      if (!note && !kept.length && !fresh.length) {
        for (const id of cur?.photos || []) await store.del(`cutphotos/${id}`);
        await store.del(key);
        return json({ cut: null });
      }
      for (const id of (cur?.photos || []).filter((id) => !kept.includes(id))) await store.del(`cutphotos/${id}`);
      const ids = [...kept];
      for (const p of fresh) { const id = newId(); await store.set(`cutphotos/${id}`, { data: p, clientId: a.clientId, at: new Date().toISOString() }); ids.push(id); }
      const cut = { apptId, date, clientId: a.clientId, dependentId: a.dependentId || null, barberId: a.barberId, barberName: a.barberName,
        serviceNames: a.serviceNames, note, photos: ids, by: firstName(me.name), byId: me.id, at: new Date().toISOString() };
      await store.set(key, cut);
      await onFinished(store, a);
      return json({ cut });
    }

    // Observação da equipe sobre o cliente (ex.: "comentou comigo que achou a nuca alta da última vez")
    if (seg[1] === "nota" && seg[2]) {
      const client = await getUser(store, seg[2]);
      if (!client || client.role !== "cliente") throw bad("Cliente não encontrado.", 404);
      const b = M === "POST" || M === "DELETE" ? await body(req).catch(() => ({})) : {};
      const a = await checkAccess(store, me, client.id, b.ref || url.searchParams.get("ref"));
      const dep = a ? (a.dependentId || "") : String(b.dep || "");
      const key = `cnotes/${client.id}~${dep}`;
      if (M === "POST" && !seg[3]) {
        const text = String(b.text || "").trim().slice(0, 300);
        if (text.length < 2) throw bad("Escreva a observação.");
        const n = { id: newId(), text, byId: me.id, by: firstName(me.name), at: new Date().toISOString() };
        await mutate(store, key, (doc) => { doc.items = [n, ...(doc.items || [])].slice(0, 50); }, () => ({ items: [] }));
        return json({ note: n }, 201);
      }
      if (M === "DELETE" && seg[3]) {
        let gone = false;
        // procura em todos os dependentes quando é o dono (ficha completa)
        const keys = me.role === "dono" ? await store.list(`cnotes/${client.id}~`) : [key];
        for (const k of keys) {
          await mutate(store, k, (doc) => {
            const n = (doc.items || []).find((x) => x.id === seg[3]);
            if (!n) return;
            if (me.role !== "dono" && n.byId !== me.id) throw bad("Só quem escreveu (ou o dono) pode apagar.", 403);
            doc.items = doc.items.filter((x) => x.id !== seg[3]); gone = true;
          }, () => ({ items: [] }));
        }
        if (!gone) throw bad("Observação não encontrada.", 404);
        return json({ ok: true });
      }
    }

    throw bad("Não encontrado.", 404);
  };
  route.onFinished = onFinished;
  return route;
}
