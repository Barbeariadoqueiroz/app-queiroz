// Fotos de serviços e produtos (opcionais). O celular do dono já manda a foto reduzida (~1080px, JPEG).
// Guardadas no Blobs: media/<svc|prod>-<id> e um índice settings/media { "svc-corte": "versão" }.
import { mutate } from "./store.mjs";

const KEY = /^((svc|prod)-[\w-]{1,30}|logo)$/;
const MAX = 700_000; // ~500 KB de imagem

/** Logo do app trocada pelo dono (ex.: versão de Natal). null = logo padrão. */
export async function logoInfo(store) {
  const m = await store.get("settings/media");
  return m?.map?.logo ? { v: m.map.logo, mode: m.logoMode || "dark" } : null;
}

export async function mediaIndex(store) { return (await store.get("settings/media"))?.map || {}; }

/** Acrescenta photo (versão) em cada item, para o app montar /api/media/<chave>?v=<versão>. */
export function withPhotos(list, idx, kind) {
  return list.map((x) => ({ ...x, photo: idx[`${kind}-${x.id}`] || null }));
}

export async function mediaRoutes(req, store, seg, M, requireDono, body, HttpError) {
  if (seg[0] === "media" && seg[1] && M === "GET") {
    if (!KEY.test(seg[1])) throw new HttpError(404, "Foto não encontrada.");
    const p = await store.get(`media/${seg[1]}`);
    if (!p) throw new HttpError(404, "Foto não encontrada.");
    const [, mime, b64] = /^data:([^;]+);base64,(.*)$/.exec(p.data);
    return new Response(Buffer.from(b64, "base64"), { headers: { "content-type": mime, "cache-control": "public, max-age=31536000, immutable" } });
  }
  if (seg[0] === "admin" && seg[1] === "media") {
    await requireDono();
    if (M === "GET" && !seg[2]) return Response.json({ map: await mediaIndex(store) });
    const key = seg[2];
    if (!key || !KEY.test(key)) throw new HttpError(400, "Foto inválida.");
    if (M === "PUT") {
      const b = await body(req);
      const data = String(b.data || "");
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, "Arquivo não é uma foto.");
      if (data.length > MAX) throw new HttpError(400, "Foto grande demais. Tente outra.");
      const v = Date.now().toString(36);
      await store.set(`media/${key}`, { data, at: new Date().toISOString() });
      await mutate(store, "settings/media", (doc) => { doc.map ||= {}; doc.map[key] = v; if (key === "logo") doc.logoMode = ["invert", "same", "dark"].includes(b.mode) ? b.mode : "dark"; });
      return Response.json({ photo: v });
    }
    if (M === "DELETE") {
      await store.del(`media/${key}`);
      await mutate(store, "settings/media", (doc) => { doc.map ||= {}; delete doc.map[key]; if (key === "logo") delete doc.logoMode; });
      return Response.json({ ok: true });
    }
  }
  return null;
}
