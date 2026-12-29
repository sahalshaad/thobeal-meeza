export type Lang = "en" | "ar";

export const SUPPORTED_LANGS: readonly Lang[] = ["en", "ar"] as const;

export function isLang(value: string): value is Lang {
  return value === "en" || value === "ar";
}

export function getDir(lang: Lang): "ltr" | "rtl" {
  return lang === "ar" ? "rtl" : "ltr";
}

export const SITE = {
  brandEn: "Thobe Al-Meeza",
  brandAr: "ثوب الميزع",
  legalEn: "Thobe Al-Meeza for Women's Sewing",
  legalAr: "الثوب الميزع للخياطة النسائية",
  crNo: "139529",
  addressEn: "Building 07, Othman Bin Affan Street, Al Aziziya, Qatar",
  addressAr: "مبنى 07، شارع عثمان بن عفان، العزيزية، قطر",
  cityEn: "Al Aziziya, Qatar",
  cityAr: "العزيزية، قطر",
  url: (process.env.NEXT_PUBLIC_SITE_URL || "http://127.0.0.1:3000").replace(/\/+$/, ""),
  whatsapp: (process.env.NEXT_PUBLIC_WHATSAPP || "97431346654").replace(/[^\d]/g, ""),
  phoneDisplay: "+974 3134 6654",
  email: process.env.NEXT_PUBLIC_EMAIL || "thoubalmeeza2020@gmail.com",
  instagram: (process.env.NEXT_PUBLIC_INSTAGRAM || "thobealmeeza").replace(/^@/, ""),
};

export const whatsappUrl = (text?: string) => {
  const base = `https://wa.me/${SITE.whatsapp}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
};

export function formatQar(price: number | null | undefined, lang: Lang): string {
  if (price === null || price === undefined || !Number.isFinite(Number(price))) {
    return lang === "ar" ? "اسألي عن السعر" : "Ask for price";
  }
  const num = Number(price);
  const formatted = Number.isInteger(num) ? String(num) : num.toFixed(2);
  return `QAR ${formatted}`;
}

export function slugifyCategory(value: string): string {
  const cleaned = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || encodeURIComponent(String(value || "").trim().toLowerCase());
}

export function slugifyProduct(name: string, id: string): string {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const suffix = String(id || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase() || "item";
  return base ? `${base}-${suffix}` : `dress-${suffix}`;
}

export function safeHref(raw: string | undefined | null, fallback: string): string {
  const val = String(raw || "").trim();
  if (!val) return fallback;
  if (
    val.startsWith("/") ||
    val.startsWith("https://") ||
    val.startsWith("http://") ||
    val.startsWith("mailto:") ||
    val.startsWith("tel:")
  ) {
    return val;
  }
  return fallback;
}
