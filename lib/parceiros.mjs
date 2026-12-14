// Cupons de parceiro (QR Code / código impresso): o dono cria um cupom para um lugar (ex.: "Loja do João"),
// imprime o QR Code e quem ainda não é cliente lê, faz o cadastro sozinho e o desconto já fica guardado
// para o primeiro agendamento (aparece marcado sozinho na hora de agendar).
//
// promos/<id>            { id, code, partner, kind: "pct"|"valor", value, appliesTo, appliesName, label, validDays, until, maxUses, uses, active, createdAt, people: [{ uid, name, at }] }
// promo-codes/<CODIGO>   -> { id }   (código único, em maiúsculas)
// signup-ip/<hash>       { day, count }   (trava de cadastros pelo mesmo aparelho/rede)
import crypto from "node:crypto";
import { mutate } from "./store.mjs";
import { newId, normalizePhone, pinOkFor, hashPin, signSession, sessionCookie, clientIp } from "./auth.mjs";
import { couponLabel } from "./campanhas.mjs";

export const SIGNUPS_PER_IP_DAY = 5;
const CODE_RE = /^[A-Z0-9]{4,16}$/;

const addDaysISO = (date, n) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const normalizeCode = (c) => String(c || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z0-9]/g, "");
const ipKey = (ip) => crypto.createHash("sha256").update("queiroz-signup:" + ip).digest("hex").slice(0, 32);

/** Por que o cupom não vale agora (ou null se vale). */
export function promoProblem(p, date) {
  if (!p) return "Esse código não existe. Confira as letras e números.";
  if (!p.active) return "Essa promoção foi pausada pela barbearia.";
  if (p.until && p.until < date) return "Essa promoção já terminou.";
  if (p.maxUses && (p.uses || 0) >= p.maxUses) return "Os cupons dessa promoção já acabaram.";
  return null;
}

export function partnerRoutes(ctx) {
  const { json, HttpError, body, requireUser, getUser, saveUser, nowDate, parseBirthDate, checkMinor, getTerms, newClient, secureCookie, agendaSettings } = ctx;
  const bad = (m, s = 400) => new HttpError(s, m);
  const byCode = async (store, code) => { const c = normalizeCode(code); const idx = CODE_RE.test(c) ? await store.get(`promo-codes/${c}`) : null; return idx ? store.get(`promos/${idx.id}`) : null; };

  return async function route(req, store, seg, M) {
    const date = nowDate(req);

    // ---------- dono ----------
    if (seg[0] === "admin" && seg[1] === "promos") {
      await requireUser(req, store, "dono");
      if (M === "GET" && !seg[2]) {
        const list = (await Promise.all((await store.list("promos/")).map((k) => store.get(k)))).filter(Boolean).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
        for (const p of list) {
          // quem veio e quem já usou o desconto (cortou)
          const people = [];
          for (const x of (p.people || []).slice(-200)) {
            const u = await getUser(store, x.uid);
            const c = (u?.coupons || []).find((cp) => cp.id === `promo-${p.id}`);
            people.push({ uid: x.uid, name: u?.name || x.name, at: x.at, used: !!c?.usedAt, expires: c?.expires || null });
          }
          p.people = people.reverse();
          p.usedCount = people.filter((x) => x.used).length;
          p.problem = promoProblem(p, date);
        }
        return json({ promos: list, today: date });
      }
      if (M === "POST" && !seg[2]) {
        const b = await body(req);
        const partner = String(b.partner || "").trim().replace(/\s+/g, " ").slice(0, 40);
        if (partner.length < 2) throw bad("Escreva o nome do parceiro ou do lugar (ex.: Loja do João).");
        const kind = b.kind === "valor" ? "valor" : "pct";
        const value = Math.round(Number(b.value));
        if (kind === "pct" && !(value >= 1 && value <= 100)) throw bad("Desconto de 1% a 100%.");
        if (kind === "valor" && !(value >= 100)) throw bad("Desconto mínimo de R$ 1,00.");
        const validDays = Math.round(Number(b.validDays || 30));
        if (!(validDays >= 1 && validDays <= 90)) throw bad("Depois do cadastro, o cupom vale de 1 a 90 dias.");
        const maxUses = Math.round(Number(b.maxUses));
        if (!(maxUses >= 1 && maxUses <= 1000)) throw bad("Diga quantas pessoas podem usar (de 1 a 1000).");
        let until = null;
        if (b.until) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(b.until)) throw bad("Data final inválida.");
          if (b.until < date) throw bad("A data final já passou.");
          if (b.until > addDaysISO(date, 366)) throw bad("A data final pode ser de até 1 ano.");
          until = b.until;
        }
        const at = String(b.appliesTo || "servicos");
        let appliesName = null;
        if (at.startsWith("svc:")) {
          const sv = ((await agendaSettings(store))?.services || []).find((x) => x.id === at.slice(4));
          if (!sv) throw bad("Serviço não encontrado.");
          appliesName = sv.name;
        } else if (at === "servicos") appliesName = "serviços";
        else throw bad("O cupom de parceiro vale para o primeiro atendimento: escolha um serviço.");
        // código: o que o dono digitou ou um gerado a partir do nome (ex.: JOAO7K)
        let code = normalizeCode(b.code);
        const auto = !code;
        if (!auto && !CODE_RE.test(code)) throw bad("O código precisa ter de 4 a 16 letras ou números, sem espaço.");
        const id = newId();
        for (let i = 0; i < 6; i++) {
          if (auto) code = (normalizeCode(partner).replace(/^(LOJA|BAR|SALAO|CASA|O|A|DO|DA)+/, "").slice(0, 6) || "PARC") + crypto.randomBytes(2).toString("hex").toUpperCase().slice(0, 3);
          if (code.length < 4) code = code.padEnd(4, "X");
          if (await store.setIf(`promo-codes/${code}`, { id }, null)) break;
          if (!auto) throw bad("Esse código já está em uso. Escolha outro.", 409);
          code = null;
        }
        if (!code) throw bad("Não consegui gerar um código. Tente de novo.");
        const p = { id, code, partner, kind, value, appliesTo: at, appliesName, validDays, until, maxUses, uses: 0, active: true, createdAt: new Date().toISOString(), people: [] };
        p.label = couponLabel(p);
        await store.set(`promos/${id}`, p);
        return json({ promo: p }, 201);
      }
      if (M === "PATCH" && seg[2]) {
        const b = await body(req);
        if (!(await store.get(`promos/${seg[2]}`))) throw bad("Cupom não encontrado.", 404);
        const p = await mutate(store, `promos/${seg[2]}`, (x) => {
          if (b.active !== undefined) x.active = !!b.active;
          if (b.maxUses !== undefined) { const n = Math.round(Number(b.maxUses)); if (!(n >= 1 && n <= 1000)) throw bad("De 1 a 1000 pessoas."); x.maxUses = n; }
          if (b.until !== undefined) {
            if (b.until && (!/^\d{4}-\d{2}-\d{2}$/.test(b.until) || b.until > addDaysISO(date, 366))) throw bad("Data final inválida.");
            x.until = b.until || null;
          }
          return x;
        });
        return json({ promo: p });
      }
    }

    // ---------- público: a pessoa leu o QR Code ----------
    if (seg[0] === "promo" && seg[1]) {
      const p = await byCode(store, seg[1]);
      if (M === "GET") {
        const problem = promoProblem(p, date);
        if (problem) return json({ valid: false, reason: problem });
        return json({ valid: true, code: p.code, partner: p.partner, label: p.label, validDays: p.validDays, until: p.until, termsVersion: (await getTerms(store)).version });
      }
      if (M === "POST") {
        const problem = promoProblem(p, date);
        if (problem) throw bad(problem, 410);
        const b = await body(req);
        const name = String(b.name || "").trim().replace(/\s+/g, " ");
        if (name.length < 2 || !/\s/.test(name)) throw bad("Escreva seu nome e sobrenome.");
        const phone = normalizePhone(b.phone);
        if (!phone) throw bad("Celular inválido. Use DDD + número.");
        if (!pinOkFor("cliente", b.pin)) throw bad("O código precisa ter 4 números.");
        const birthDate = parseBirthDate(b.birthDate);
        const draft = { birthDate };
        checkMinor(draft, b);
        const tv = (await getTerms(store)).version;
        if (tv > 0 && !b.acceptTerms) throw bad("Para usar o app, leia e aceite os Termos de Uso e a Política de Privacidade.");
        // trava: no máximo alguns cadastros por dia vindos da mesma rede (evita alguém criar vários com chips diferentes
        // e também evita usar esta tela para descobrir quem já é cliente)
        const ip = clientIp(req, req._ctx);
        if (ip) {
          const ok = await mutate(store, `signup-ip/${ipKey(ip)}`, (x) => { if (x.day !== date) { x.day = date; x.count = 0; } if (x.count >= SIGNUPS_PER_IP_DAY) return false; x.count++; return true; });
          if (!ok) throw bad("Muitos cadastros feitos daqui hoje. Tente amanhã ou fale com a barbearia.", 429);
        }
        // "só cliente novo": celular que já tem cadastro não ganha
        if (await store.get(`phones/${phone}`)) throw bad("Esse celular já tem cadastro na barbearia. Este presente é só para quem ainda não é cliente. Entre no app com o seu código.", 409);
        // reserva 1 uso do cupom (com controle de versão: dois cadastros juntos não passam do limite)
        const id = newId();
        const reserved = await mutate(store, `promos/${p.id}`, (x) => { if (promoProblem(x, date)) return false; x.uses = (x.uses || 0) + 1; x.people = [...(x.people || []), { uid: id, name, at: new Date().toISOString() }].slice(-500); return true; });
        if (!reserved) throw bad("Os cupons dessa promoção acabaram de acabar.", 410);
        let u;
        try {
          u = await newClient(store, { name, phone, createdBy: { role: "parceiro", promoId: p.id, partner: p.partner } }, id);
        } catch (e) {
          await mutate(store, `promos/${p.id}`, (x) => { x.uses = Math.max(0, (x.uses || 1) - 1); x.people = (x.people || []).filter((y) => y.uid !== id); }).catch(() => {});
          throw e;
        }
        u.birthDate = birthDate;
        if (draft.guardianOkAt) u.guardianOkAt = draft.guardianOkAt;
        if (tv > 0) { u.termsVersion = tv; u.termsAcceptedAt = new Date().toISOString(); }
        const { salt, hash } = hashPin(b.pin);
        u.pinSalt = salt; u.pinHash = hash; u.pinLen = b.pin.length;
        u.source = { kind: "parceiro", promoId: p.id, partner: p.partner, code: p.code };
        u.coupons = [{ id: `promo-${p.id}`, label: p.label, kind: p.kind, value: p.value, appliesTo: p.appliesTo, appliesName: p.appliesName, expires: addDaysISO(date, p.validDays), usedAt: null, usedOn: null, at: new Date().toISOString(), partner: p.partner }];
        await saveUser(store, u);
        await store.set(`notices/${new Date().toISOString()}-${newId().slice(0, 4)}`, { at: new Date().toISOString(), kind: "parceiro", text: `Cliente novo pelo cupom de ${p.partner}: ${name.split(" ")[0]} se cadastrou e ganhou ${p.label}.` });
        return json({ ok: true, role: "cliente", coupon: u.coupons[0] }, 201, { "set-cookie": sessionCookie(signSession(u), secureCookie(req)) });
      }
    }
    return null;
  };
}
