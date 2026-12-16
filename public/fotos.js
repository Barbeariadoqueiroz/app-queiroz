// Foto opcional de serviço e produto: o dono tira na hora ou escolhe da galeria, troca ou tira quando quiser.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const photoUrl = (kind, id, v) => (v ? `/api/media/${kind}-${encodeURIComponent(id)}?v=${encodeURIComponent(v)}` : null);

/** Miniatura para os cartões do cliente e do barbeiro (sem foto = nada). */
export const thumb = (kind, item) => (item.photo ? `<img class="thumb" loading="lazy" alt="" src="${photoUrl(kind, item.id, item.photo)}">` : "");

/** Reduz no celular: lado maior 1080px, JPEG ~80%, fica perto de 100–200 KB. */
export function shrink(file, max = 1080) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      let q = 0.8, k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let out = c.toDataURL("image/jpeg", q);
      while (out.length > 650_000 && q > 0.4) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
      res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Não deu para abrir essa foto. Tente outra.")); };
    img.src = url;
  });
}

/** Quadro de foto no editor do dono. Sem id = item ainda não salvo. */
export function photoBox(kind, id, v) {
  if (!id) return `<div class="photo-box"><div class="ph empty">sem foto</div><p class="hint" style="margin:0">Salve primeiro para poder pôr a foto.</p></div>`;
  const src = photoUrl(kind, id, v);
  return `<div class="photo-box" data-pk="${kind}" data-pid="${esc(id)}">
    ${src ? `<img class="ph" alt="" src="${src}">` : `<div class="ph empty">sem foto</div>`}
    <div style="display:grid;gap:6px">
      <label class="btn small ghost" style="cursor:pointer">${src ? "Trocar foto" : "Pôr foto"}<input type="file" accept="image/*" hidden data-pfile></label>
      ${src ? `<button type="button" class="btn small ghost" data-pdel>Tirar foto</button>` : ""}
      <span class="hint">Opcional. Câmera ou galeria.</span>
    </div></div>`;
}

/** Liga os quadros de foto. onDone(key, versão|null) é chamado depois de salvar. */
export function bindPhotoBoxes(el, api, toast, onDone) {
  el.querySelectorAll(".photo-box[data-pk]").forEach((box) => {
    const key = `${box.dataset.pk}-${box.dataset.pid}`;
    const f = box.querySelector("[data-pfile]");
    if (f) f.onchange = async () => {
      const file = f.files[0]; if (!file) return;
      box.style.opacity = ".5";
      try { const data = await shrink(file); const r = await api("PUT", `/admin/media/${encodeURIComponent(key)}`, { data }); toast("Foto salva."); onDone(key, r.photo); }
      catch (e) { toast(e.message); box.style.opacity = ""; }
    };
    const d = box.querySelector("[data-pdel]");
    if (d) d.onclick = async () => {
      if (d.dataset.c !== "1") { d.dataset.c = "1"; d.textContent = "Toque de novo para tirar"; return; }
      try { await api("DELETE", `/admin/media/${encodeURIComponent(key)}`); toast("Foto tirada."); onDone(key, null); } catch (e) { toast(e.message); }
    };
  });
}

// ---------- Ordenar produtos/bebidas (escolha lembrada no aparelho) ----------
const ORD = { az: "A a Z", menor: "Menor preço", maior: "Maior preço" };
export const sortMode = () => (ORD[localStorage.getItem("ordem-produtos")] ? localStorage.getItem("ordem-produtos") : "az");
export function sortProducts(list, mode = sortMode()) {
  const az = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt-BR", { sensitivity: "base" });
  return [...list].sort(mode === "menor" ? (a, b) => a.price - b.price || az(a, b) : mode === "maior" ? (a, b) => b.price - a.price || az(a, b) : az);
}
export const sortBar = (mode = sortMode()) => `<div class="chips-pick" style="margin:0 0 10px;align-items:center"><small style="margin-right:4px">Ordenar:</small>${Object.entries(ORD).map(([k, v]) => `<button type="button" class="chip ${mode === k ? "" : "off"}" data-ord="${k}">${v}</button>`).join("")}</div>`;
/** Liga os botões de ordenar; onChange recebe o modo novo. */
export function bindSortBar(root, onChange) {
  root.querySelectorAll("[data-ord]").forEach((b) => (b.onclick = () => { localStorage.setItem("ordem-produtos", b.dataset.ord); onChange(b.dataset.ord); }));
}

/** Chips de categoria (só as que têm produto). sel = "todas" ou id. */
export function catBar(cats, products, sel) {
  const used = (cats || []).filter((c) => products.some((p) => p.cat === c.id));
  if (used.length < 2) return "";
  return `<div class="chips-pick" style="margin:0 0 10px"><button type="button" class="chip ${sel === "todas" ? "" : "off"}" data-cat="todas">Todas</button>${used.map((c) => `<button type="button" class="chip ${sel === c.id ? "" : "off"}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join("")}</div>`;
}
export const byCat = (products, sel) => (sel && sel !== "todas" ? products.filter((p) => p.cat === sel) : products);
export function bindCatBar(root, onChange) { root.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => onChange(b.dataset.cat))); }
