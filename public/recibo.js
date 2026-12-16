// Recibo de comissão paga (dono e barbeiro): lista dos clientes atendidos no acerto, contagem de plano x avulso,
// bônus, vales e total. Também monta o texto para mandar no WhatsApp.
const KIND = { avulso: "Avulso", plano: "Plano", produto: "Produto" };
const PAYN = { pix: "Pix", dinheiro: "Dinheiro" };
const d2 = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : "");
const d3 = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");
const brl = (c) => `R$ ${(Number(c || 0) / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Quantos atendimentos de plano, avulso e vendas de produto. Um atendimento com extras pagos à parte conta 1 vez (como plano).
 *  Usa p.counts quando as linhas não vêm. */
export function countOf(p) {
  if (!p.lines && p.counts) return p.counts;
  const c = { plano: 0, avulso: 0, produto: 0 }; const seen = new Map();
  for (const l of p.lines || []) {
    if (l.kind === "produto" || !l.apptId) { c[l.kind] = (c[l.kind] || 0) + 1; continue; }
    const k = seen.get(l.apptId); if (!k) seen.set(l.apptId, l.kind); else if (l.kind === "plano") seen.set(l.apptId, "plano");
  }
  for (const k of seen.values()) c[k] += 1;
  return c;
}
export function countTxt(c) {
  const at = c.plano + c.avulso;
  return `${at} ${at === 1 ? "atendimento" : "atendimentos"} (${c.plano} do plano, ${c.avulso} avulso${c.avulso === 1 ? "" : "s"})${c.produto ? ` · ${c.produto} ${c.produto === 1 ? "venda" : "vendas"} de produto` : ""}`;
}
const sorted = (p) => (p.lines || []).slice().sort((a, b) => (a.date + (a.start || "")).localeCompare(b.date + (b.start || "")));
const sum = (p, k) => (p.lines || []).filter((l) => l.kind === k).reduce((a, l) => a + l.amount, 0);

/** Serviços extras (pagos à parte no atendimento do plano) e produtos vendidos: quantidade, quanto vendeu e a comissão. */
export function extras(p) {
  const ex = { n: 0, v: 0, c: 0 }, pr = { n: 0, v: 0, c: 0 };
  for (const l of p.lines || []) {
    if (l.kind === "produto") { pr.n += Number((l.what.match(/^(\d+)×/) || [0, 1])[1]); pr.v += l.base || 0; pr.c += l.amount; }
    else if (l.what === "Extras pagos à parte") { ex.n += 1; ex.v += l.base || 0; ex.c += l.amount; }
  }
  return { ex, pr };
}
/** Blocos do recibo, na ordem: 1) cortes/atendimentos, 2) serviços extras, 3) produtos vendidos. */
export function groups(p) {
  const ls = sorted(p); const c = countOf(p); const x = extras(p);
  const tot = (a) => ({ v: a.reduce((s2, l) => s2 + (l.base || 0), 0), c: a.reduce((s2, l) => s2 + l.amount, 0) });
  const cortes = ls.filter((l) => l.kind !== "produto" && l.what !== "Extras pagos à parte");
  const ex = ls.filter((l) => l.what === "Extras pagos à parte"), pr = ls.filter((l) => l.kind === "produto");
  return [
    { key: "cortes", title: "1. Cortes e atendimentos", lines: cortes, count: `${c.plano + c.avulso} (${c.plano} do plano, ${c.avulso} avulso${c.avulso === 1 ? "" : "s"})`, ...tot(cortes) },
    { key: "extras", title: "2. Serviços extras", lines: ex, count: `${x.ex.n}`, ...tot(ex) },
    { key: "produto", title: "3. Produtos vendidos", lines: pr, count: `${x.pr.n} un.`, ...tot(pr) },
  ];
}
const pct = (l) => (l.base ? `${((l.amount * 100) / l.base).toFixed(1).replace(".", ",")}%` : "");
/** Recibo em HTML (mesmo jeito do recibo do Minha Agenda, com a quantidade de atendimentos no resumo). */
export function reciboHTML(p) {
  const c = countOf(p);
  const td = "padding:5px 3px;font-size:12px;border-bottom:1px solid var(--line, #ddd);vertical-align:top";
  const r2 = (a, b, bold = false) => `<tr><td style="${td};text-align:right;color:var(--muted, #555)">${bold ? `<b style="color:var(--ink, #000)">${a}</b>` : a}</td><td style="${td};text-align:right;white-space:nowrap">${bold ? `<b>${b}</b>` : b}</td></tr>`;
  return `<div class="recibo" style="font-size:13px;max-width:100%;overflow-x:auto;background:#fff;color:#111;--ink:#111;--muted:#555;--line:#ddd;border-radius:10px;padding:12px 8px">
    <div style="display:flex;align-items:center;gap:8px;border-bottom:1px solid #ddd;padding-bottom:8px;margin-bottom:10px"><img src="/img/logo-recibo.png" alt="" style="width:30px;height:auto"><div style="line-height:1.2"><b style="font-size:14px">Barbearia do Queiroz</b><br><small style="color:#555">Recibo de comissão</small></div></div>
    <div>Barbeiro: <b>${esc(p.barberName || "")}</b></div>
    <div>Período: ${d3(p.from)} a ${d3(p.to)} · Pago em ${d3(p.paidAt)} (${PAYN[p.method] || p.method})</div>
    ${p.lines ? groups(p).map((g) => `<div style="font-weight:600;margin:12px 0 2px">${g.title}</div>
      ${g.lines.length ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">
      <tr style="font-weight:600"><td style="${td}">Data</td><td style="${td}">${g.key === "produto" ? "Cliente - produto" : "Cliente - serviço"}</td><td style="${td};text-align:right">Valor</td><td style="${td};text-align:right">%</td><td style="${td};text-align:right">Comissão</td></tr>
      ${g.lines.map((l) => `<tr><td style="${td};white-space:nowrap">${d2(l.date)}</td><td style="${td}">${esc(l.client || "")} - ${esc(l.what)}${g.key === "cortes" && l.kind === "avulso" ? " <small>(avulso)</small>" : ""}</td><td style="${td};text-align:right;white-space:nowrap">${l.base ? brl(l.base) : ""}</td><td style="${td};text-align:right">${pct(l)}</td><td style="${td};text-align:right;white-space:nowrap">${brl(l.amount)}</td></tr>`).join("")}
      <tr style="font-weight:600"><td style="${td}" colspan="2">Subtotal: ${g.count}</td><td style="${td};text-align:right;white-space:nowrap">${brl(g.v)}</td><td style="${td}"></td><td style="${td};text-align:right;white-space:nowrap">${brl(g.c)}</td></tr>
      </table></div>` : `<div class="note" style="margin:0">Nenhum no período.</div>`}`).join("") : ""}
    <div style="text-align:center;font-weight:600;margin:12px 0 4px">Resumo</div>
    <table style="width:100%;border-collapse:collapse">
      ${p.lines ? "" : `${r2("Atendimentos no período", `${c.plano + c.avulso}`)}${r2("· do plano", `${c.plano}`)}${r2("· avulsos", `${c.avulso}`)}${c.produto ? r2("Vendas de produto", `${c.produto}`) : ""}`}
      ${p.lines ? groups(p).map((g) => r2(`${g.title.slice(3)}: ${g.count}`, brl(g.c))).join("") : ""}
      ${r2("Comissões", brl(p.subtotal))}
      ${p.bonus ? r2(`Bônus${p.bonusNote ? ` (${esc(p.bonusNote)})` : ""}`, brl(p.bonus)) : ""}
      ${r2("Vales descontados", brl(p.valeSum || 0))}
      ${r2("Total pago", brl(p.total), true)}
    </table>
    <p style="text-align:center;margin:14px 0 26px">Declaro que recebi o valor de <b>${brl(p.total)}</b> referente aos atendimentos aqui listados.</p>
    <div style="border-top:1px solid var(--ink, #000);width:70%;margin:0 auto;padding-top:4px;text-align:center">${esc(p.barberName || "")}</div></div>`;
}

/** Abre o recibo numa janela pronta para imprimir ou salvar em PDF. */
export function printRecibo(p) {
  const w = window.open("", "_blank"); if (!w) return false;
  w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Recibo ${esc(p.barberName || "")} ${d3(p.paidAt)}</title><base href="${location.origin}/">
    <style>body{font-family:Inter,system-ui,sans-serif;color:#000;background:#fff;max-width:760px;margin:20px auto;padding:0 12px}small{color:#555}</style></head><body>${reciboHTML(p)}<script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close(); return true;
}

/** Texto do recibo para o WhatsApp. */
export function reciboText(p) {
  const c = countOf(p);
  const L = [`*Barbearia do Queiroz · Recibo de comissão*`, `Barbeiro: ${p.barberName || ""}`, `Período: ${d3(p.from)} a ${d3(p.to)}`, `Pago em ${d3(p.paidAt)} (${PAYN[p.method] || p.method})`, "",
    `Total: ${countTxt(c)}`, ""];
  if (p.lines) for (const g of groups(p)) {
    if (!g.lines.length) continue;
    L.push(`*${g.title}*`);
    for (const l of g.lines) L.push(`${d2(l.date)} · ${l.client || ""} - ${l.what}${l.base ? ` · ${brl(l.base)} × ${pct(l)}` : ""} = ${brl(l.amount)}`);
    L.push(`Subtotal: ${g.count} · vendeu ${brl(g.v)} · comissão ${brl(g.c)}`, "");
  }
  L.push(`Comissão: ${brl(p.subtotal)}`);
  if (p.bonus) L.push(`Bônus${p.bonusNote ? ` (${p.bonusNote})` : ""}: + ${brl(p.bonus)}`);
  L.push(`Vales descontados: ${brl(p.valeSum || 0)}`);
  L.push(`*Total pago: ${brl(p.total)}*`, "", `Declaro que recebi o valor de ${brl(p.total)} referente aos atendimentos aqui listados.`);
  return L.join("\n");
}
