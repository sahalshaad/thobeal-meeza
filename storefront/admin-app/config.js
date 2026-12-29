// Paste from Supabase > Project Settings > API. The anon key is safe to publish; never put the service_role key here.
// Single site URL setting: replace with your live Vercel URL (and later https://thobealmeeza.qa),
// then run `node scripts/update-site-url.mjs` to update canonical, hreflang, OG, JSON-LD, robots.txt, and sitemap.xml.
const CONFIG = {
  siteUrl: "https://REPLACE-WITH-VERCEL-URL.vercel.app",
  url: "https://hyklokmzhbiepplhifgq.supabase.co",
  key: "sb_publishable_jaS8X0DkUYW9xCjfywv0sg_Q1rPs3ew",
  whatsapp: "97431346654",
  email: "thoubalmeeza2020@gmail.com",
  instagram: "thobealmeeza",
};
const db = CONFIG.url ? supabase.createClient(CONFIG.url, CONFIG.key) : null;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");

// Shared WebP compressor for storefront/dress photos, expense receipts & supplier invoices.
// Leaves non-image files (e.g. PDFs) untouched.
async function compressToWebP(file, { maxSide = 1400, quality = 0.78, maxBytes = 0 } = {}) {
  const toDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ""));
      r.onerror = () => reject(new Error("Could not read file."));
      r.readAsDataURL(blob);
    });
  if (!file || !String(file.type || "").startsWith("image/") || file.type === "image/svg+xml") {
    const ext = (file?.name?.split(".").pop() || "bin").replace(/[^a-zA-Z0-9]/g, "") || "bin";
    return { file, ext, dataUrl: await toDataUrl(file) };
  }
  const loadSrc = async () => {
    if (typeof createImageBitmap === "function") {
      try { return await createImageBitmap(file); } catch {}
    }
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error("Could not decode image."));
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const encode = (src, side, q) =>
    new Promise((resolve) => {
      const sw = src.width || src.naturalWidth || 1;
      const sh = src.height || src.naturalHeight || 1;
      const scale = Math.min(1, side / Math.max(sw, sh));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, 0, 0, c.width, c.height);
      c.toBlob((blob) => resolve(blob), "image/webp", q);
    });
  const src = await loadSrc();
  try {
    let blob = await encode(src, maxSide, quality);
    if (!blob) return { file, ext: "jpg", dataUrl: await toDataUrl(file) };
    if (maxBytes > 0 && blob.size > maxBytes) {
      blob = (await encode(src, Math.min(maxSide, 1000), Math.min(quality, 0.58))) || blob;
    }
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const base = String(file.name || "upload").replace(/\.[^.]+$/, "");
    const outFile = new File([blob], `${base}.${ext}`, { type: blob.type || "image/webp" });
    return { file: outFile, ext, dataUrl: await toDataUrl(blob) };
  } finally {
    if (typeof src.close === "function") src.close();
  }
}
