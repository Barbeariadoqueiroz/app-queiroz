// Avisos avulsos do dono (campanhas), cupons de desconto, vitrine de produtos e pedidos do cliente.
//
// campaigns/<id>     { id, at, title, text, audience, action: { type: "nada"|"produto"|"loja"|"link"|"google", productId?, url? }, coupon?, sent, opened, activated }
// user.coupons       [{ id (= campanha), label, kind: "pct"|"valor", value, appliesTo, expires, usedAt, usedOn }]
// orders/<id>        { id, at, date, uid, name, phone, items: [{ id, name, price, qty }], subtotal, couponId, couponOff, total, note, status }
// settings/links     { google, googleAfter5 }
import { mutate } from "./store.mjs";
import { newId } from "./auth.mjs";
import { sendPush } from "./push.mjs";
import { mediaIndex } from "./media.mjs";
import { getCats, catOf } from "./categorias.mjs";
import { fiadoStatus, addToPlanBill } from "./fiado.mjs";

const AUD = { todos: "Clientes: todos com avisos ligados", assinantes: "Clientes: só assinantes", avulsos: "Clientes: só quem não tem plano", equipe: "Equipe: todos os barbeiros" };
const isTeamAud = (a) => a === "equipe" || String(a).startsWith("barbeiro:");
const brl = (c) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;

export function couponLabel(c) {
  const v = c.kind === "pct" ? `${c.value}% de desconto` : `${brl(c.value)} de desconto`;
  return c.appliesName ? `${v} em ${c.appliesName}` : v;
}

/** Quanto o cupom desconta. kind = "svc" (agendamento) ou "prod" (pedido); lines = [{ id, price }] (price já × qtd). */
export function couponOff(c, kind, lines, date) {
  if (!c || c.usedAt || (c.expires && c.expires < date)) return 0;
  const a = c.appliesTo || "tudo";
  const ok = (id) => a === "tudo" || (a === "servicos" && kind === "svc") || (a === "produtos" && kind === "prod") || a === `${kind}:${id}`;
  const base = lines.filter((l) => ok(l.id)).reduce((x, l) => x + (l.price || 0), 0);
  if (!base) return 0;
  return c.kind === "pct" ? Math.min(base, Math.round((base * c.value) / 100)) : Math.min(base, c.value);
}

export const usableCoupons = (u, date) => (u.coupons || []).filter((c) => !c.usedAt && (!c.expires || c.expires >= date));

const addDaysISO = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

const allTeam = async (store) => (await Promise.all((await store.list("users/")).map((k) => store.get(k)))).filter((u) => u && (u.role === "barbeiro" || (u.role === "dono" && u.barber)) && u.active !== false);
const allClients = async (store) => (await Promise.all((await store.list("users/")).map((k) => store.get(k)))).filter((u) => u && u.role === "cliente" && u.active !== false);

/** Clientes atendidos (finalizados) num dia. */
async function attendedOn(store, date) {
  const day = await store.get(`days/${date}`);
  return new Set(Object.values(day?.appts || {}).filter((a) => a.status === "atendido" && a.clientId).map((a) => a.clientId));
}
const isDayAud = (a) => /^dia:\d{4}-\d{2}-\d{2}$/.test(String(a));

/** Manda o aviso para quem tem avisos ligados no público escolhido. */
export async function sendCampaign(store, camp) {
  // trava: só um envio por aviso, mesmo com dois disparos ao mesmo tempo
  const go = await mutate(store, `campaigns/${camp.id}`, (c) => { if (c.status === "enviado" || c.status === "cancelado" || c.sending) return false; c.sending = true; c.status = "enviando"; return true; });
  if (!go) return 0;
  const pushUids = new Set((await store.list("push/")).map((k) => k.split("/")[1]));
  const a = camp.audience;
  let target, url;
  if (isTeamAud(a)) {
    const team = (await allTeam(store)).filter((u) => pushUids.has(u.id));
    target = a === "equipe" ? team : team.filter((u) => u.id === a.slice(9));
    const t = camp.action?.type;
    url = `/barbeiro/recado/${camp.id}`; // abre o recado com o botão "Li" (e dali vai para agenda, comissão ou link)
  } else {
    const dayIds = isDayAud(a) ? await attendedOn(store, a.slice(4)) : null;
    target = (await allClients(store)).filter((u) => pushUids.has(u.id) && (dayIds ? dayIds.has(u.id) : a.startsWith("cliente:") ? u.id === a.slice(8) : a === "todos" || (a === "assinantes" ? u.plan && u.plan !== "nenhum" : !u.plan || u.plan === "nenhum")));
    url = `/app/aviso/${camp.id}`;
  }
  let sent = 0;
  for (const u of target) {
    try { const n = await sendPush(store, u.id, { title: camp.title, body: camp.text, url, tag: `camp-${camp.id}`, ttl: 3600 * 48 }); if (n) sent++; } catch (e) { console.error("campanha", u.id, e.message); }
  }
  await mutate(store, `campaigns/${camp.id}`, (c) => { c.sent = sent; c.people = target.length; c.targets = target.map((u) => ({ id: u.id, name: u.name.split(" ")[0] })); c.status = "enviado"; c.sentAt = new Date().toISOString(); c.date = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); delete c.sending; });
  Object.assign(camp, { sent, people: target.length, status: "enviado" });
  return sent;
}

/** Avisos agendados que já passaram da hora (chamado pela função de 15 em 15 min e ao abrir a tela de avisos). */
export async function sendDueCampaigns(store, now = Date.now()) {
  let n = 0;
  for (const k of (await store.list("campaigns/")).slice(-100)) {
    const c = await store.get(k);
    if (c?.status === "agendado" && Date.parse(c.sendAt) <= now) { await sendCampaign(store, c); n++; }
  }
  return n;
}

export function campaignRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser, nowDate, isPreview } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  const getProducts = async (store) => [...((await store.get("settings/products"))?.list || [])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
  const getLinks = async (store) => ({ google: "", googleAfter5: true, ...((await store.get("settings/links")) || {}) });
  const ageOf = (u, date) => (u.birthDate ? (Date.parse(date) - Date.parse(u.birthDate)) / (365.25 * 864e5) : 99);
  const clients = async (store) => (await Promise.all((await store.list("users/")).map((k) => store.get(k)))).filter((u) => u && u.role === "cliente" && u.active !== false);

  return async function route(req, store, seg, M) {
    const date = nowDate(req);
    const q = (k) => new URL(req.url).searchParams.get(k);

    // ---------- dono ----------
    if (seg[0] === "admin" && ["campaigns", "links", "orders"].includes(seg[1])) {
      await requireUser(req, store, "dono");

      if (seg[1] === "links") {
        if (M === "GET") return json(await getLinks(store));
        if (M === "PUT") {
          const b = await body(req); const cur = await getLinks(store);
          if (b.google !== undefined) { const g = String(b.google || "").trim(); if (g && !/^https:\/\/\S+$/.test(g)) throw bad("O link precisa começar com https://"); cur.google = g.slice(0, 500); }
          if (b.googleAfter5 !== undefined) cur.googleAfter5 = !!b.googleAfter5;
          await store.set("settings/links", cur); return json(cur);
        }
      }

      if (seg[1] === "campaigns") {
        if (M === "GET") {
          await sendDueCampaigns(store).catch((e) => console.error("agendados", e));
          const keys = (await store.list("campaigns/")).slice(-50).reverse();
          const list = (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean);
          const cl = await clients(store);
          const pushUids = new Set((await store.list("push/")).map((k) => k.split("/")[1]));
          const withPush = cl.filter((u) => pushUids.has(u.id));
          const counts = { todos: withPush.length, assinantes: withPush.filter((u) => u.plan && u.plan !== "nenhum").length, avulsos: withPush.filter((u) => !u.plan || u.plan === "nenhum").length, semAvisos: cl.length - withPush.length };
          const team = await allTeam(store);
          counts.equipe = team.filter((u) => pushUids.has(u.id)).length;
          const teamList = team.map((u) => ({ id: u.id, name: u.name, push: pushUids.has(u.id) }));
          for (const t of teamList) counts[`barbeiro:${t.id}`] = t.push ? 1 : 0;
          const clientList = cl.map((u) => ({ id: u.id, name: u.name, phone: String(u.phone || "").replace(/\D/g, ""), push: pushUids.has(u.id) })).sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
          const dq = /^\d{4}-\d{2}-\d{2}$/.test(q("dia") || "") ? q("dia") : date;
          const att = await attendedOn(store, dq);
          counts[`dia:${dq}`] = withPush.filter((u) => att.has(u.id)).length; counts.diaTotal = att.size;
          return json({ campaigns: list, counts, audiences: AUD, team: teamList, clients: clientList, today: date, dia: dq });
        }
        if (M === "POST") {
          const b = await body(req);
          const title = String(b.title || "").trim().slice(0, 60);
          const text = String(b.text || "").trim().slice(0, 300);
          if (title.length < 2) throw bad("Escreva o título do aviso.");
          if (text.length < 2) throw bad("Escreva o texto do aviso.");
          let audience = AUD[b.audience] ? b.audience : "todos";
          if (String(b.audience).startsWith("cliente:")) {
            const cu = await getUser(store, String(b.audience).slice(8)); if (!cu || cu.role !== "cliente") throw bad("Escolha o cliente.");
            audience = `cliente:${cu.id}`;
          }
          if (isDayAud(b.audience)) audience = String(b.audience);
          if (String(b.audience).startsWith("barbeiro:")) {
            const bar = (await allTeam(store)).find((u) => u.id === String(b.audience).slice(9)); if (!bar) throw bad("Barbeiro não encontrado.");
            audience = `barbeiro:${bar.id}`;
          }
          const team = isTeamAud(audience);
          const types = team ? ["nada", "comissao", "link"] : ["nada", "agendar", "produto", "loja", "link", "google"];
          const type = types.includes(b.action?.type) ? b.action.type : "nada";
          if (team && b.coupon) throw bad("Cupom é só para clientes.");
          const action = { type };
          const products = await getProducts(store);
          if (type === "produto") {
            const p = products.find((x) => x.id === b.action.productId && x.active); if (!p) throw bad("Escolha o produto.");
            action.productId = p.id; action.productName = p.name;
          }
          if (type === "link") { const u = String(b.action.url || "").trim(); if (!/^https:\/\/\S+$/.test(u)) throw bad("O link precisa começar com https://"); action.url = u.slice(0, 500); }
          if (type === "google") { const l = await getLinks(store); if (!l.google) throw bad("Salve primeiro o link de avaliação do Google (logo abaixo)."); action.url = l.google; }
          let coupon = null;
          if (b.coupon) {
            const kind = b.coupon.kind === "valor" ? "valor" : "pct";
            const value = Math.round(Number(b.coupon.value));
            if (kind === "pct" && !(value >= 1 && value <= 100)) throw bad("Desconto de 1% a 100%.");
            if (kind === "valor" && !(value >= 100)) throw bad("Desconto mínimo de R$ 1,00.");
            const days = Math.round(Number(b.coupon.validDays || 7)); if (!(days >= 1 && days <= 90)) throw bad("Validade de 1 a 90 dias.");
            const at = String(b.coupon.appliesTo || "tudo");
            let appliesName = null;
            if (at.startsWith("prod:")) { const p = products.find((x) => x.id === at.slice(5)); if (!p) throw bad("Produto do cupom não encontrado."); appliesName = p.name; }
            else if (at.startsWith("svc:")) { const sv = ((await store.get("settings/agenda"))?.services || []).find((x) => x.id === at.slice(4)); appliesName = sv?.name || at.slice(4); }
            else if (at === "servicos") appliesName = "serviços"; else if (at === "produtos") appliesName = "produtos";
            else if (at !== "tudo") throw bad("Escolha onde o cupom vale.");
            coupon = { kind, value, validDays: days, appliesTo: at, appliesName };
            coupon.label = couponLabel(coupon);
          }
          // agendar: "AAAA-MM-DDTHH:MM" no horário de Brasília (sem horário de verão: UTC−3)
          let sendAt = null;
          if (b.sendAt) {
            if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.sendAt)) throw bad("Data e hora do envio inválidas.");
            const ms = Date.parse(`${b.sendAt}:00-03:00`);
            if (!(ms > Date.now() + 60000)) throw bad("Escolha uma data e hora no futuro (ou envie agora).");
            if (ms > Date.now() + 60 * 864e5) throw bad("Dá para agendar com até 60 dias.");
            sendAt = new Date(ms).toISOString();
          }
          const camp = { id: `${Date.now().toString(36)}${newId().slice(0, 4)}`, at: new Date().toISOString(), date, title, text, audience, action, coupon, sent: 0, people: 0, opened: 0, activated: 0,
            status: sendAt ? "agendado" : "enviando", sendAt, sendAtLocal: b.sendAt || null };
          await store.set(`campaigns/${camp.id}`, camp);
          if (!sendAt) await sendCampaign(store, camp);
          return json({ campaign: camp }, 201);
        }
        if (M === "DELETE" && seg[2]) {
          const c = await store.get(`campaigns/${seg[2]}`); if (!c) throw bad("Aviso não encontrado.", 404);
          if (c.status !== "agendado") throw bad("Esse aviso já foi enviado.");
          c.status = "cancelado"; await store.set(`campaigns/${c.id}`, c);
          return json({ ok: true });
        }
      }

      if (seg[1] === "orders") {
        if (M === "GET") {
          const keys = (await store.list("orders/")).slice(-80).reverse();
          return json({ orders: (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean) });
        }
        if (M === "POST" && seg[2]) {
          const b = await body(req);
          const st = ["separado", "entregue", "cancelado"].includes(b.status) ? b.status : null; if (!st) throw bad("Situação inválida.");
          const o = await store.get(`orders/${seg[2]}`); if (!o) throw bad("Pedido não encontrado.", 404);
          if (o.status === "entregue" || o.status === "cancelado") throw bad("Este pedido já foi fechado.");
          if (st === "entregue") {
            // baixa no estoque e entra nas vendas (sem comissão de barbeiro: quem entregou foi o balcão)
            await mutate(store, "settings/products", (doc) => {
              for (const it of o.items) { const p = doc.list.find((x) => x.id === it.id); if (p && p.stock !== null && p.stock !== undefined) p.stock = Math.max(0, p.stock - it.qty); }
            }, () => ({ list: [] }));
            const owner = await requireUser(req, store, "dono");
            const method = ["pix", "dinheiro", "cartao"].includes(b.method) ? b.method : "dinheiro";
            const sale = { id: newId(), date, time: new Date().toISOString().slice(11, 16), barberId: owner.id, barberName: "Balcão (pedido do app)", buyerId: o.uid, buyerName: o.name,
              items: o.items.map((i) => ({ ...i, commission: { type: "fixo", value: 0 } })), total: o.total, discount: o.couponOff || 0, pay: o.payPlan ? "fiado" : "agora", method: o.payPlan ? null : method, orderId: o.id, at: new Date().toISOString() };
            await store.set(`sales/${date}/${sale.id}`, sale);
            if (o.payPlan) { const u = await getUser(store, o.uid); if (u) { addToPlanBill(u, date, o.items.map((i) => `${i.qty}× ${i.name}`).join(", "), o.total); await saveUser(store, u); } }
            if (ctx.addPoints) await ctx.addPoints(store, o.uid, Math.floor(o.total / 100), `Compra: ${o.items.map((i) => i.name).join(", ")}`, date);
          }
          if (st === "cancelado" && o.couponId) {
            const u = await getUser(store, o.uid); const c = (u?.coupons || []).find((x) => x.id === o.couponId);
            if (c && c.usedOn === `order:${o.id}`) { c.usedAt = null; c.usedOn = null; await saveUser(store, u); }
          }
          o.status = st; o[`${st}At`] = new Date().toISOString(); await store.set(`orders/${o.id}`, o);
          if (st !== "cancelado") await sendPush(store, o.uid, { title: st === "separado" ? "Seu pedido está separado" : "Pedido entregue", body: st === "separado" ? `Já separamos ${o.items.map((i) => i.name).join(", ")}. Pegue na barbearia.` : "Obrigado pela compra!", url: "/app/loja" }).catch(() => 0);
          return json({ order: o });
        }
      }
    }

    // ---------- cliente ----------
    if (seg[0] === "campaign" && seg[1]) {
      const me = await requireUser(req, store);
      const camp = await store.get(`campaigns/${seg[1]}`); if (!camp) throw bad("Esse aviso não existe mais.", 404);
      if (M === "GET") {
        const seen = new Set(me.campaignsSeen || []);
        if (!seen.has(camp.id)) { me.campaignsSeen = [...seen, camp.id].slice(-100); await saveUser(store, me); await mutate(store, `campaigns/${camp.id}`, (c) => { c.opened = (c.opened || 0) + 1; }); }
        let product = null;
        if (camp.action?.productId) {
          const p = (await getProducts(store)).find((x) => x.id === camp.action.productId && x.active);
          if (p) { const idx = await mediaIndex(store); product = { id: p.id, name: p.name, price: p.price, stock: p.stock, photo: idx[`prod-${p.id}`] || null }; }
        }
        const mine = (me.coupons || []).find((c) => c.id === camp.id) || null;
        return json({ campaign: { id: camp.id, title: camp.title, text: camp.text, action: camp.action, coupon: camp.coupon ? { label: camp.coupon.label, appliesTo: camp.coupon.appliesTo, validDays: camp.coupon.validDays } : null, date: camp.date }, product, myCoupon: mine, couponExpired: !!camp.coupon && !mine && addDaysISO(camp.date, camp.coupon.validDays) < date });
      }
      if (M === "POST" && seg[2] === "coupon") {
        if (!camp.coupon) throw bad("Este aviso não tem cupom.");
        const have = (me.coupons || []).find((c) => c.id === camp.id);
        if (have) return json({ coupon: have });
        const expires = addDaysISO(date, camp.coupon.validDays);
        if (addDaysISO(camp.date, camp.coupon.validDays) < date) throw bad("Esse cupom já venceu.");
        const c = { id: camp.id, label: camp.coupon.label, kind: camp.coupon.kind, value: camp.coupon.value, appliesTo: camp.coupon.appliesTo, appliesName: camp.coupon.appliesName, expires, usedAt: null, usedOn: null, at: new Date().toISOString() };
        me.coupons = [...(me.coupons || []), c].slice(-30); await saveUser(store, me);
        await mutate(store, `campaigns/${camp.id}`, (x) => { x.activated = (x.activated || 0) + 1; });
        return json({ coupon: c });
      }
    }

    if (seg[0] === "shop") {
      const me = await requireUser(req, store);
      if (M === "GET" && !seg[1]) {
        const idx = await mediaIndex(store);
        const minor = ageOf(me, date) < 18;
        const cats = await getCats(store);
        const products = (await getProducts(store)).filter((p) => p.active && !(minor && p.alcohol)).map((p) => ({ id: p.id, name: p.name, kind: p.kind, cat: catOf(p, cats).id, price: p.price, stock: p.stock, alcohol: p.alcohol, photo: idx[`prod-${p.id}`] || null }));
        const keys = (await store.list("orders/")).slice(-200);
        const orders = (await Promise.all(keys.map((k) => store.get(k)))).filter((o) => o && o.uid === me.id).reverse().slice(0, 10);
        const fs = fiadoStatus(me, date);
        return json({ products, categories: cats, coupons: usableCoupons(me, date), orders, planBill: fs.enabled ? { ok: fs.ok, room: fs.room, reason: fs.reason, card: me.method === "cartao" } : null });
      }
      if (M === "POST" && seg[1] === "order") {
        const b = await body(req);
        const products = await getProducts(store);
        const minor = ageOf(me, date) < 18;
        const items = (b.items || []).map((it) => {
          const p = products.find((x) => x.id === it.id && x.active); if (!p) throw bad("Produto não encontrado.", 404);
          if (p.alcohol && minor) throw bad("Bebida alcoólica só para maiores de 18 anos.");
          const qty = Math.round(Number(it.qty)); if (!(qty >= 1 && qty <= 20)) throw bad("Quantidade inválida.");
          if (p.stock !== null && p.stock !== undefined && p.stock < qty) throw bad(`${p.name}: só tem ${p.stock} no estoque. Dá para encomendar pelo WhatsApp.`);
          return { id: p.id, name: p.name, price: p.price, qty };
        });
        if (!items.length) throw bad("Escolha pelo menos um produto.");
        const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
        let couponOffV = 0, coupon = null;
        if (b.couponId) {
          coupon = usableCoupons(me, date).find((c) => c.id === b.couponId);
          couponOffV = couponOff(coupon, "prod", items.map((i) => ({ id: i.id, price: i.price * i.qty })), date);
          if (!couponOffV) throw bad("Esse cupom não vale para estes produtos.");
        }
        if (b.payPlan) { const fs = fiadoStatus(me, date, subtotal - couponOffV); if (!fs.ok) throw bad(fs.reason || "Não dá para pagar junto com o plano."); }
        const o = { payPlan: !!b.payPlan, id: newId(), at: new Date().toISOString(), date, uid: me.id, name: me.name, phone: me.phone, items, subtotal, couponId: coupon?.id || null, couponLabel: coupon?.label || null, couponOff: couponOffV, total: subtotal - couponOffV, note: String(b.note || "").slice(0, 200), status: "novo" };
        await store.set(`orders/${o.id}`, o);
        if (coupon) { const c = me.coupons.find((x) => x.id === coupon.id); c.usedAt = new Date().toISOString(); c.usedOn = `order:${o.id}`; await saveUser(store, me); }
        await store.set(`notices/${new Date().toISOString()}-${newId().slice(0, 4)}`, { at: new Date().toISOString(), kind: "pedido", text: `Pedido no app: ${me.name.split(" ")[0]} quer ${items.map((i) => `${i.qty}× ${i.name}`).join(", ")} (${brl(o.total)}). Veja em Dinheiro › Pedidos da loja.` });
        return json({ order: o }, 201);
      }
    }

    // recado do dono para o barbeiro: ver e marcar "Li"
    if (seg[0] === "team-notice" && seg[1]) {
      const me = await requireUser(req, store);
      if (!(me.role === "barbeiro" || me.role === "dono")) throw bad("Sem permissão.", 403);
      const c = await store.get(`campaigns/${seg[1]}`);
      const mine = c && (c.audience === "equipe" || c.audience === `barbeiro:${me.id}`);
      if (!mine) throw bad("Recado não encontrado.", 404);
      if (M === "GET") return json({ notice: { id: c.id, title: c.title, text: c.text, action: c.action, at: c.sentAt || c.at }, read: !!c.reads?.[me.id] });
      if (M === "POST" && seg[2] === "read") {
        await mutate(store, `campaigns/${c.id}`, (x) => { x.reads ||= {}; x.reads[me.id] ||= new Date().toISOString(); });
        return json({ ok: true });
      }
    }

    if (seg[0] === "links" && M === "GET") {
      await requireUser(req, store);
      const l = await getLinks(store);
      return json({ google: l.google || null, googleAfter5: !!l.googleAfter5 && !!l.google });
    }

    return null;
  };
}
