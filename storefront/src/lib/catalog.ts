import { cache } from "react";
import { createPublicSupabaseClient, isSupabaseConfigured } from "./supabase";
import { formatQar, slugifyCategory, slugifyProduct, type Lang } from "./site";

export const PAGE_SIZE = 12;
export const DEFAULT_SIZES = ["S", "M", "L", "XL"];

export interface ProductRecord {
  id: string;
  slug: string;
  name: string;
  name_ar: string;
  category: string;
  category_id: string | null;
  category_slug: string;
  subcategory_id: string | null;
  subcategory_slug: string | null;
  subcategory_name_en: string;
  subcategory_name_ar: string;
  // price is ALWAYS the effective live price (final_price from DB when offer active)
  price: number | null;
  base_price: number | null;
  discount_amount: number;
  has_offer: boolean;
  offer_id: string | null;
  offer_name_en: string;
  offer_name_ar: string;
  offer_discount_type: string;
  offer_discount_value: number | null;
  offer_ends_at: string | null;
  moci_licence_no: string;
  image_url: string;
  gallery_urls: string[];
  is_starting_price: boolean;
  stitching_days_min: number | null;
  stitching_days_max: number | null;
  stitching_note_en: string;
  stitching_note_ar: string;
  is_ready_piece: boolean;
  avg_rating: number | null;
  review_count: number;
  sizes: string[];
  sold_out: boolean;
  is_new_arrival: boolean;
  description_en: string;
  description_ar: string;
  created_at: string;
  isSample?: boolean;
}

export interface CustomerReview {
  id: string;
  product_id: string | null;
  reviewer_name: string;
  rating: number;
  title: string;
  comment: string;
  service_tag: string;
  verified_visit: boolean;
  created_at: string;
}

export interface FabricOption {
  id: string;
  name_en: string;
  name_ar: string;
  category: string;
  color_en: string;
  color_ar: string;
  description_en: string;
  description_ar: string;
  price_per_meter_qar: number | null;
  image_url: string;
  available: boolean;
  sort_order: number;
}

export interface CategoryDef {
  id?: string;
  parent_id?: string | null;
  value: string;
  slug: string;
  label_en: string;
  label_ar: string;
  image_url?: string;
  sort_order?: number;
  children?: CategoryDef[];
}

export interface ActiveOffer {
  id: string;
  name_en: string;
  name_ar: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  starts_at: string;
  ends_at: string;
  moci_licence_no: string;
  banner_title_en: string;
  banner_title_ar: string;
  banner_sub_en: string;
  banner_sub_ar: string;
  banner_image_url: string;
  scope_type: "products" | "category" | "subcategory";
  scope_category_id: string | null;
  product_ids: string[];
}

export const HERO_POS_DESKTOP = ["74% 16%", "center top", "center center", "left center", "right center", "center bottom"] as const;
export const HERO_POS_MOBILE = ["center 8%", "center top", "center center", "center bottom", "left center", "right center"] as const;

export function safeImagePosition(raw: unknown, fallback: string, allowed: readonly string[]): string {
  const val = String(raw ?? "").trim();
  return allowed.includes(val) ? val : fallback;
}

export interface HeroContent {
  eyebrow_en?: string;
  eyebrow_ar?: string;
  heading_en?: string;
  heading_ar?: string;
  sub_en?: string;
  sub_ar?: string;
  cta_en?: string;
  cta_ar?: string;
  cta_category?: string;
  cta_href?: string;
  image_url?: string;
  image_mobile_url?: string;
  image_position_desktop?: string;
  image_position_mobile?: string;
  flip_ar?: boolean;
  image_alt_en?: string;
  image_alt_ar?: string;
}

export interface OfferContent {
  active?: boolean;
  title_en?: string;
  title_ar?: string;
  sub_en?: string;
  sub_ar?: string;
  cta_en?: string;
  cta_ar?: string;
  category?: string;
  cta_href?: string;
  image_url?: string;
  image_mobile_url?: string;
  image_alt_en?: string;
  image_alt_ar?: string;
}

export interface TileContent {
  title_en?: string;
  title_ar?: string;
  sub_en?: string;
  sub_ar?: string;
  cta_en?: string;
  cta_ar?: string;
  category?: string;
  href?: string;
  image_url?: string;
  image_mobile_url?: string;
  image_position_mobile?: string;
  image_alt_en?: string;
  image_alt_ar?: string;
}

export interface SiteContentMap {
  hero?: HeroContent;
  offer?: OfferContent;
  tabs?: { items?: Array<{ value: string; label_en?: string; label_ar?: string }> };
  editorial?: {
    tall?: TileContent;
    small1?: TileContent;
    small2?: TileContent;
    wide?: TileContent;
  };
  collections?: {
    heading_en?: string;
    heading_ar?: string;
    tiles?: TileContent[];
  };
}

export interface CatalogSnapshot {
  products: ProductRecord[];
  categories: CategoryDef[]; // root categories with nested .children subcategories
  allCategoriesFlat: CategoryDef[];
  activeOffers: ActiveOffer[];
  content: SiteContentMap;
  isSampleMode: boolean;
  loadError: boolean;
}

export type SortKey = "newest" | "price_asc" | "price_desc" | "name_asc";

export interface CatalogFilterInput {
  q?: string;
  category?: string;
  subcategory?: string;
  size?: string;
  minPrice?: string;
  maxPrice?: string;
  sort?: string;
  page?: string;
  pageSize?: number;
}

export interface FilteredCatalogResult {
  items: ProductRecord[];
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
  availableSizes: string[];
  applied: {
    q: string;
    category: string;
    subcategory: string;
    size: string;
    minPrice: string;
    maxPrice: string;
    sort: SortKey;
  };
}

const DEFAULT_CATEGORIES: CategoryDef[] = [
  { value: "Evening", slug: "evening", label_en: "Evening", label_ar: "سهرات", children: [] },
  { value: "Embroidered", slug: "embroidered", label_en: "Embroidered", label_ar: "مطرز", children: [] },
  { value: "Floral", slug: "floral", label_en: "Floral", label_ar: "زهري", children: [] },
];

const SAMPLE_PRODUCTS: ProductRecord[] = [
  {
    id: "sample-evening",
    slug: "evening-dress-collection",
    name: "Evening Dress Collection",
    name_ar: "تشكيلة فساتين السهرة",
    category: "Evening",
    category_id: null,
    category_slug: "evening",
    subcategory_id: null,
    subcategory_slug: null,
    subcategory_name_en: "",
    subcategory_name_ar: "",
    price: null,
    base_price: null,
    discount_amount: 0,
    has_offer: false,
    offer_id: null,
    offer_name_en: "",
    offer_name_ar: "",
    offer_discount_type: "",
    offer_discount_value: null,
    offer_ends_at: null,
    moci_licence_no: "",
    image_url: "",
    gallery_urls: [],
    is_starting_price: true,
    stitching_days_min: 5,
    stitching_days_max: 7,
    stitching_note_en: "",
    stitching_note_ar: "",
    is_ready_piece: false,
    avg_rating: null,
    review_count: 0,
    sizes: DEFAULT_SIZES,
    sold_out: false,
    is_new_arrival: true,
    description_en:
      "Evening dress design tailored in-house in Al Aziziya, Qatar. Bring your fabric or choose ours — message us on WhatsApp for options and starting price.",
    description_ar:
      "تصميم فستان سهرة يُفصّل داخل الدار في العزيزية، قطر. أحضري قماشك أو اختاري من أقمشتنا وراسلينا عبر واتساب للتفاصيل.",
    created_at: "2026-12-26T12:00:00Z",
    isSample: true,
  },
  {
    id: "sample-embroidered",
    slug: "embroidered-thobe-collection",
    name: "Embroidered Thobe Collection",
    name_ar: "تشكيلة الأثواب المطرزة",
    category: "Embroidered",
    category_id: null,
    category_slug: "embroidered",
    subcategory_id: null,
    subcategory_slug: null,
    subcategory_name_en: "",
    subcategory_name_ar: "",
    price: null,
    base_price: null,
    discount_amount: 0,
    has_offer: false,
    offer_id: null,
    offer_name_en: "",
    offer_name_ar: "",
    offer_discount_type: "",
    offer_discount_value: null,
    offer_ends_at: null,
    moci_licence_no: "",
    image_url: "",
    gallery_urls: [],
    is_starting_price: true,
    stitching_days_min: 7,
    stitching_days_max: 10,
    stitching_note_en: "",
    stitching_note_ar: "",
    is_ready_piece: false,
    avg_rating: null,
    review_count: 0,
    sizes: DEFAULT_SIZES,
    sold_out: false,
    is_new_arrival: true,
    description_en:
      "Embroidered thobe design finished with restrained champagne-gold threadwork. Bring your cloth or pick from our fabrics.",
    description_ar:
      "تصميم ثوب مطرز بخيوط ذهبية شامبين هادئة. أحضري قماشك أو اختاري من أقمشة الدار للتفصيل حسب مقاساتك.",
    created_at: "2026-12-25T12:00:00Z",
    isSample: true,
  },
  {
    id: "sample-floral",
    slug: "floral-dress-collection",
    name: "Floral Dress Collection",
    name_ar: "تشكيلة الفساتين الزهرية",
    category: "Floral",
    category_id: null,
    category_slug: "floral",
    subcategory_id: null,
    subcategory_slug: null,
    subcategory_name_en: "",
    subcategory_name_ar: "",
    price: null,
    base_price: null,
    discount_amount: 0,
    has_offer: false,
    offer_id: null,
    offer_name_en: "",
    offer_name_ar: "",
    offer_discount_type: "",
    offer_discount_value: null,
    offer_ends_at: null,
    moci_licence_no: "",
    image_url: "",
    gallery_urls: [],
    is_starting_price: true,
    stitching_days_min: 5,
    stitching_days_max: 7,
    stitching_note_en: "",
    stitching_note_ar: "",
    is_ready_piece: false,
    avg_rating: null,
    review_count: 0,
    sizes: DEFAULT_SIZES,
    sold_out: false,
    is_new_arrival: true,
    description_en:
      "Light, graceful floral dress design tailored to your measurements in Al Aziziya, Qatar. Contact us on WhatsApp for stitching quotes.",
    description_ar:
      "تصميم فستان زهري ناعم يُفصّل على مقاساتك في العزيزية، قطر. تواصلي معنا عبر واتساب لمعرفة تكلفة التفصيل.",
    created_at: "2026-12-24T12:00:00Z",
    isSample: true,
  },
  {
    id: "sample-silk",
    slug: "signature-silk-collection",
    name: "Signature Silk Collection",
    name_ar: "تشكيلة الحرير المميزة",
    category: "Evening",
    category_id: null,
    category_slug: "evening",
    subcategory_id: null,
    subcategory_slug: null,
    subcategory_name_en: "",
    subcategory_name_ar: "",
    price: null,
    base_price: null,
    discount_amount: 0,
    has_offer: false,
    offer_id: null,
    offer_name_en: "",
    offer_name_ar: "",
    offer_discount_type: "",
    offer_discount_value: null,
    offer_ends_at: null,
    moci_licence_no: "",
    image_url: "",
    gallery_urls: [],
    is_starting_price: true,
    stitching_days_min: 5,
    stitching_days_max: 8,
    stitching_note_en: "",
    stitching_note_ar: "",
    is_ready_piece: false,
    avg_rating: null,
    review_count: 0,
    sizes: DEFAULT_SIZES,
    sold_out: false,
    is_new_arrival: true,
    description_en:
      "Flowing silk thobe and dress design crafted from your fabric or our curated fabrics. Enquire on WhatsApp for timing and details.",
    description_ar:
      "تصميم ثوب وفستان حرير انسيابي يُفصّل من قماشك أو من أقمشتنا المختارة. استفسري عبر واتساب عن المدة والتفاصيل.",
    created_at: "2026-12-23T12:00:00Z",
    isSample: true,
  },
];

export function formatStitchingTime(
  p: Pick<ProductRecord, "stitching_days_min" | "stitching_days_max" | "stitching_note_en" | "stitching_note_ar">,
  lang: Lang
): string {
  const note = lang === "ar" ? p.stitching_note_ar.trim() : p.stitching_note_en.trim();
  const min = p.stitching_days_min;
  const max = p.stitching_days_max;
  let range = "";
  if (min && max && max > min) {
    range = lang === "ar" ? `${min}–${max} أيام` : `${min}–${max} days`;
  } else if (min) {
    range = lang === "ar" ? (min === 1 ? "يوم واحد" : `${min} أيام`) : min === 1 ? "1 day" : `${min} days`;
  } else if (max) {
    range = lang === "ar" ? `حتى ${max} أيام` : `Up to ${max} days`;
  }
  if (range && note) return `${range} · ${note}`;
  return range || note;
}

export function formatOfferBadge(p: ProductRecord, lang: Lang): string {
  if (!p.has_offer) return "";
  if (p.offer_discount_type === "percent" && p.offer_discount_value) {
    const val = Number.isInteger(p.offer_discount_value)
      ? String(p.offer_discount_value)
      : p.offer_discount_value.toFixed(1);
    return lang === "ar" ? `خصم ${val}%` : `-${val}%`;
  }
  if (p.discount_amount > 0) {
    return lang === "ar" ? `خصم ${formatQar(p.discount_amount, lang)}` : `-${formatQar(p.discount_amount, lang)}`;
  }
  return lang === "ar" ? "عرض" : "Offer";
}

export function formatQatarDateTime(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString(lang === "ar" ? "ar-QA" : "en-GB", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function productDisplayName(p: ProductRecord, lang: Lang): string {
  if (lang === "ar" && p.name_ar.trim()) return p.name_ar.trim();
  return p.name;
}

export function productDescription(p: ProductRecord, lang: Lang): string {
  if (lang === "ar") return p.description_ar.trim() || p.description_en.trim();
  return p.description_en.trim() || p.description_ar.trim();
}

export function categoryDisplayLabel(cat: CategoryDef | string, lang: Lang, categories: CategoryDef[] = []): string {
  if (typeof cat !== "string") {
    return lang === "ar" ? cat.label_ar || cat.label_en : cat.label_en || cat.label_ar;
  }
  const slug = slugifyCategory(cat);
  const match = categories.find((c) => c.slug === slug || c.value.toLowerCase() === cat.toLowerCase());
  if (match) return lang === "ar" ? match.label_ar || match.label_en : match.label_en || match.label_ar;
  return cat;
}

export function pickLangText<T extends Record<string, unknown>>(obj: T | undefined, field: string, lang: Lang): string {
  if (!obj) return "";
  const primary = String(obj[`${field}_${lang}`] ?? "").trim();
  if (primary) return primary;
  const fallback = String(obj[`${field}_${lang === "ar" ? "en" : "ar"}`] ?? "").trim();
  return fallback;
}

function normalizeProductRow(
  row: Record<string, unknown>,
  pricingMap: Map<string, Record<string, unknown>>,
  catById: Map<string, CategoryDef>,
  ratingsMap: Map<string, { avg_rating: number; review_count: number }> = new Map()
): ProductRecord {
  const id = String(row.id || "");
  const name = String(row.name || "").trim();
  const catId = row.category_id ? String(row.category_id) : null;
  const subId = row.subcategory_id ? String(row.subcategory_id) : null;
  const rootDef = catId ? catById.get(catId) : undefined;
  const subDef = subId ? catById.get(subId) : undefined;
  const category = rootDef?.label_en || String(row.category || "").trim();
  const rawSlug = String(row.slug || "").trim();
  const pr = pricingMap.get(id);

  const rawBase = pr?.base_price ?? row.price;
  const basePrice =
    rawBase === null || rawBase === undefined || rawBase === ""
      ? null
      : Number.isFinite(Number(rawBase))
      ? Number(rawBase)
      : null;

  const rawFinal = pr?.final_price ?? basePrice;
  const finalPrice =
    rawFinal === null || rawFinal === undefined || rawFinal === ""
      ? null
      : Number.isFinite(Number(rawFinal))
      ? Number(rawFinal)
      : null;

  const hasOffer = Boolean(pr?.has_offer && basePrice !== null && finalPrice !== null && finalPrice < basePrice);

  const rawSizes = Array.isArray(row.sizes) ? row.sizes : DEFAULT_SIZES;
  const sizes = [...new Set(rawSizes.map((s) => String(s || "").trim()).filter(Boolean))];

  const rawGallery = Array.isArray(row.gallery_urls) ? row.gallery_urls : [];
  const galleryUrls = [...new Set(rawGallery.map((u) => String(u || "").trim()).filter(Boolean))];
  const rawMin = row.stitching_days_min;
  const rawMax = row.stitching_days_max;
  const stMin = rawMin !== null && rawMin !== undefined && rawMin !== "" && Number.isFinite(Number(rawMin)) ? Number(rawMin) : null;
  const stMax = rawMax !== null && rawMax !== undefined && rawMax !== "" && Number.isFinite(Number(rawMax)) ? Number(rawMax) : null;

  return {
    id,
    slug: rawSlug || slugifyProduct(name, id),
    name,
    name_ar: String(row.name_ar || "").trim(),
    category,
    category_id: catId,
    category_slug: rootDef?.slug || slugifyCategory(category),
    subcategory_id: subId,
    subcategory_slug: subDef?.slug || null,
    subcategory_name_en: subDef?.label_en || "",
    subcategory_name_ar: subDef?.label_ar || "",
    price: finalPrice,
    base_price: basePrice,
    discount_amount: hasOffer ? Number(pr?.discount_amount || (basePrice! - finalPrice!)) : 0,
    has_offer: hasOffer,
    offer_id: hasOffer && pr?.offer_id ? String(pr.offer_id) : null,
    offer_name_en: hasOffer ? String(pr?.offer_name_en || "") : "",
    offer_name_ar: hasOffer ? String(pr?.offer_name_ar || "") : "",
    offer_discount_type: hasOffer ? String(pr?.discount_type || "") : "",
    offer_discount_value: hasOffer && pr?.discount_value !== null && pr?.discount_value !== undefined ? Number(pr.discount_value) : null,
    offer_ends_at: hasOffer && pr?.offer_ends_at ? String(pr.offer_ends_at) : null,
    moci_licence_no: hasOffer ? String(pr?.moci_licence_no || "") : "",
    image_url: String(row.image_url || "").trim(),
    gallery_urls: galleryUrls,
    is_starting_price: row.is_starting_price === undefined ? true : Boolean(row.is_starting_price),
    stitching_days_min: stMin,
    stitching_days_max: stMax,
    stitching_note_en: String(row.stitching_note_en || "").trim(),
    stitching_note_ar: String(row.stitching_note_ar || "").trim(),
    is_ready_piece: Boolean(row.is_ready_piece),
    avg_rating: ratingsMap.get(id)?.avg_rating ?? null,
    review_count: ratingsMap.get(id)?.review_count ?? 0,
    sizes: sizes.length ? sizes : DEFAULT_SIZES,
    sold_out: Boolean(row.sold_out),
    is_new_arrival: Boolean(row.is_new_arrival),
    description_en: String(row.description_en || "").trim(),
    description_ar: String(row.description_ar || "").trim(),
    created_at: String(row.created_at || new Date(0).toISOString()),
  };
}

function buildCategoryTree(
  dbCats: Array<Record<string, unknown>>,
  products: ProductRecord[],
  content: SiteContentMap
): { roots: CategoryDef[]; flat: CategoryDef[]; byId: Map<string, CategoryDef> } {
  const byId = new Map<string, CategoryDef>();
  const flat: CategoryDef[] = [];

  if (dbCats.length) {
    for (const row of dbCats) {
      const id = String(row.id || "");
      const def: CategoryDef = {
        id,
        parent_id: row.parent_id ? String(row.parent_id) : null,
        value: String(row.name_en || "").trim(),
        slug: String(row.slug || slugifyCategory(String(row.name_en || ""))),
        label_en: String(row.name_en || "").trim(),
        label_ar: String(row.name_ar || row.name_en || "").trim(),
        image_url: String(row.image_url || "").trim(),
        sort_order: Number(row.sort_order || 0),
        children: [],
      };
      byId.set(id, def);
      flat.push(def);
    }

    const roots: CategoryDef[] = [];
    for (const def of flat) {
      if (def.parent_id && byId.has(def.parent_id)) {
        byId.get(def.parent_id)!.children!.push(def);
      } else if (!def.parent_id) {
        roots.push(def);
      }
    }
    return { roots, flat, byId };
  }

  // Fallback to legacy site_content.tabs.items + products.category before migration 0009
  const map = new Map<string, CategoryDef>();
  const tabs = Array.isArray(content.tabs?.items) ? content.tabs!.items! : [];
  for (const tab of tabs) {
    const value = String(tab?.value || "").trim();
    if (!value) continue;
    const slug = slugifyCategory(value);
    map.set(slug, {
      value,
      slug,
      label_en: String(tab.label_en || value).trim(),
      label_ar: String(tab.label_ar || tab.label_en || value).trim(),
      children: [],
    });
  }
  for (const p of products) {
    if (!p.category) continue;
    if (!map.has(p.category_slug)) {
      const def = DEFAULT_CATEGORIES.find((c) => c.slug === p.category_slug);
      map.set(p.category_slug, {
        value: p.category,
        slug: p.category_slug,
        label_en: def?.label_en || p.category,
        label_ar: def?.label_ar || p.category,
        children: [],
      });
    }
  }
  const roots = map.size ? Array.from(map.values()) : DEFAULT_CATEGORIES;
  return { roots, flat: roots, byId };
}

export const loadCatalog = cache(async (): Promise<CatalogSnapshot> => {
  if (!isSupabaseConfigured) {
    return {
      products: SAMPLE_PRODUCTS,
      categories: DEFAULT_CATEGORIES,
      allCategoriesFlat: DEFAULT_CATEGORIES,
      activeOffers: [],
      content: {},
      isSampleMode: true,
      loadError: false,
    };
  }

  const db = createPublicSupabaseClient();
  if (!db) {
    return {
      products: SAMPLE_PRODUCTS,
      categories: DEFAULT_CATEGORIES,
      allCategoriesFlat: DEFAULT_CATEGORIES,
      activeOffers: [],
      content: {},
      isSampleMode: true,
      loadError: false,
    };
  }

  const tailoringSelect =
    "id, slug, name, name_ar, category, category_id, subcategory_id, price, image_url, gallery_urls, is_starting_price, stitching_days_min, stitching_days_max, stitching_note_en, stitching_note_ar, is_ready_piece, sizes, sold_out, is_new_arrival, active, description_en, description_ar, created_at";
  const fullSelect =
    "id, slug, name, name_ar, category, category_id, subcategory_id, price, image_url, sizes, sold_out, is_new_arrival, active, description_en, description_ar, created_at";
  const midSelect =
    "id, slug, name, name_ar, category, price, image_url, sizes, sold_out, active, description_en, description_ar, created_at";
  const baseSelect = "id, name, category, price, image_url, sizes, sold_out, active, created_at";

  let prodRes = await db.from("products").select(tailoringSelect).eq("active", true).order("created_at", { ascending: false });
  if (prodRes.error && /column .* does not exist/i.test(prodRes.error.message || "")) {
    prodRes = (await db.from("products").select(fullSelect).eq("active", true).order("created_at", { ascending: false })) as typeof prodRes;
  }
  if (prodRes.error && /column .* does not exist/i.test(prodRes.error.message || "")) {
    prodRes = (await db.from("products").select(midSelect).eq("active", true).order("created_at", { ascending: false })) as typeof prodRes;
  }
  if (prodRes.error && /column .* does not exist/i.test(prodRes.error.message || "")) {
    prodRes = (await db.from("products").select(baseSelect).eq("active", true).order("created_at", { ascending: false })) as typeof prodRes;
  }

  const [cmsRes, catRes, prRes, offRes, rtRes] = await Promise.all([
    db.from("site_content").select("key, data"),
    db.from("categories").select("*").eq("active", true).order("sort_order", { ascending: true }).order("name_en", { ascending: true }),
    db.from("public_product_pricing").select("*"),
    db.from("public_active_offers").select("*"),
    db.from("public_design_ratings").select("product_id, review_count, avg_rating"),
  ]);

  const content: SiteContentMap = {};
  if (!cmsRes.error && Array.isArray(cmsRes.data)) {
    for (const row of cmsRes.data) {
      if (row && typeof row.key === "string") {
        (content as Record<string, unknown>)[row.key] = row.data || {};
      }
    }
  }

  const dbCats = !catRes.error && Array.isArray(catRes.data) ? (catRes.data as Array<Record<string, unknown>>) : [];
  const pricingMap = new Map<string, Record<string, unknown>>();
  if (!prRes.error && Array.isArray(prRes.data)) {
    for (const row of prRes.data as Array<Record<string, unknown>>) {
      pricingMap.set(String(row.product_id), row);
    }
  }

  const activeOffers: ActiveOffer[] = !offRes.error && Array.isArray(offRes.data)
    ? (offRes.data as Array<Record<string, unknown>>).map((o) => ({
        id: String(o.id),
        name_en: String(o.name_en || ""),
        name_ar: String(o.name_ar || ""),
        discount_type: o.discount_type === "fixed" ? "fixed" : "percent",
        discount_value: Number(o.discount_value || 0),
        starts_at: String(o.starts_at || ""),
        ends_at: String(o.ends_at || ""),
        moci_licence_no: String(o.moci_licence_no || ""),
        banner_title_en: String(o.banner_title_en || ""),
        banner_title_ar: String(o.banner_title_ar || ""),
        banner_sub_en: String(o.banner_sub_en || ""),
        banner_sub_ar: String(o.banner_sub_ar || ""),
        banner_image_url: String(o.banner_image_url || ""),
        scope_type: o.scope_type === "category" || o.scope_type === "subcategory" ? o.scope_type : "products",
        scope_category_id: o.scope_category_id ? String(o.scope_category_id) : null,
        product_ids: Array.isArray(o.product_ids) ? o.product_ids.map(String) : [],
      }))
    : [];

  if (prodRes.error) {
    const { roots, flat } = buildCategoryTree(dbCats, [], content);
    return {
      products: [],
      categories: roots,
      allCategoriesFlat: flat,
      activeOffers,
      content,
      isSampleMode: false,
      loadError: true,
    };
  }

  const ratingsMap = new Map<string, { avg_rating: number; review_count: number }>();
  if (!rtRes.error && Array.isArray(rtRes.data)) {
    for (const row of rtRes.data as Array<Record<string, unknown>>) {
      const cnt = Number(row.review_count || 0);
      const avg = Number(row.avg_rating || 0);
      if (cnt > 0 && Number.isFinite(avg)) {
        ratingsMap.set(String(row.product_id), { avg_rating: avg, review_count: cnt });
      }
    }
  }

  const prelimTree = buildCategoryTree(dbCats, [], content);
  const products = (prodRes.data || []).map((row) =>
    normalizeProductRow(row as unknown as Record<string, unknown>, pricingMap, prelimTree.byId, ratingsMap)
  );
  const finalTree = dbCats.length ? prelimTree : buildCategoryTree([], products, content);

  return {
    products,
    categories: finalTree.roots,
    allCategoriesFlat: finalTree.flat,
    activeOffers,
    content,
    isSampleMode: false,
    loadError: false,
  };
});

export const loadApprovedReviews = cache(async (productId?: string | null): Promise<CustomerReview[]> => {
  if (!isSupabaseConfigured) return [];
  const db = createPublicSupabaseClient();
  if (!db) return [];
  let q = db
    .from("customer_reviews")
    .select("id, product_id, reviewer_name, rating, title, comment, service_tag, verified_visit, created_at")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(40);
  if (productId) {
    q = q.or(`product_id.eq.${productId},product_id.is.null`);
  }
  const res = await q;
  if (res.error || !Array.isArray(res.data)) return [];
  return (res.data as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id || ""),
    product_id: row.product_id ? String(row.product_id) : null,
    reviewer_name: String(row.reviewer_name || "").trim(),
    rating: Math.max(1, Math.min(5, Number(row.rating || 5))),
    title: String(row.title || "").trim(),
    comment: String(row.comment || "").trim(),
    service_tag: String(row.service_tag || "tailoring").trim(),
    verified_visit: Boolean(row.verified_visit),
    created_at: String(row.created_at || ""),
  }));
});

export async function submitCustomerReview(payload: {
  product_id?: string | null;
  reviewer_name: string;
  rating: number;
  title?: string;
  comment: string;
  service_tag: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const db = createPublicSupabaseClient();
  if (!db) return { ok: false, error: "Reviews are temporarily unavailable." };
  const { error } = await db.rpc("submit_customer_review", {
    p_payload: {
      product_id: payload.product_id || null,
      reviewer_name: payload.reviewer_name.trim(),
      rating: String(payload.rating),
      title: (payload.title || "").trim(),
      comment: payload.comment.trim(),
      service_tag: payload.service_tag || "tailoring",
    },
  });
  if (error) return { ok: false, error: error.message || "Could not submit review." };
  return { ok: true, error: null };
}

export const loadFabricOptions = cache(async (): Promise<FabricOption[]> => {
  if (!isSupabaseConfigured) return [];
  const db = createPublicSupabaseClient();
  if (!db) return [];
  const res = await db
    .from("public_fabric_options")
    .select(
      "id, name_en, name_ar, category, color_en, color_ar, description_en, description_ar, price_per_meter_qar, image_url, available, sort_order"
    )
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .order("name_en", { ascending: true });
  if (res.error || !Array.isArray(res.data)) return [];
  return (res.data as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id || ""),
    name_en: String(row.name_en || "").trim(),
    name_ar: String(row.name_ar || "").trim(),
    category: String(row.category || "other").trim(),
    color_en: String(row.color_en || "").trim(),
    color_ar: String(row.color_ar || "").trim(),
    description_en: String(row.description_en || "").trim(),
    description_ar: String(row.description_ar || "").trim(),
    price_per_meter_qar:
      row.price_per_meter_qar !== null && row.price_per_meter_qar !== undefined && Number.isFinite(Number(row.price_per_meter_qar))
        ? Number(row.price_per_meter_qar)
        : null,
    image_url: String(row.image_url || "").trim(),
    available: row.available !== false,
    sort_order: Number(row.sort_order || 10),
  }));
});

export async function getProductBySlug(slug: string): Promise<{
  product: ProductRecord | null;
  sizeStock: Record<string, boolean>;
  related: ProductRecord[];
  snapshot: CatalogSnapshot;
}> {
  const snapshot = await loadCatalog();
  const normSlug = String(slug || "").trim().toLowerCase();
  const product =
    snapshot.products.find((p) => p.slug.toLowerCase() === normSlug) ||
    snapshot.products.find((p) => p.id.toLowerCase() === normSlug) ||
    null;

  if (!product) {
    return { product: null, sizeStock: {}, related: [], snapshot };
  }

  const sizeStock: Record<string, boolean> = {};
  if (!snapshot.isSampleMode) {
    const db = createPublicSupabaseClient();
    if (db) {
      const varRes = await db
        .from("public_variant_status")
        .select("size, in_stock")
        .eq("product_id", product.id);
      if (!varRes.error && Array.isArray(varRes.data)) {
        for (const row of varRes.data) {
          sizeStock[String(row.size)] = Boolean(row.in_stock);
        }
      }
    }
  }

  const related = snapshot.products
    .filter((p) => p.id !== product.id && p.category_slug === product.category_slug)
    .slice(0, 4);
  if (related.length < 4) {
    for (const p of snapshot.products) {
      if (p.id !== product.id && !related.some((r) => r.id === p.id)) {
        related.push(p);
        if (related.length >= 4) break;
      }
    }
  }

  return { product, sizeStock, related, snapshot };
}

export function normalizeSort(raw: string | undefined): SortKey {
  if (raw === "price_asc" || raw === "price_desc" || raw === "name_asc") return raw;
  return "newest";
}

export function filterCatalog(
  products: ProductRecord[],
  input: CatalogFilterInput,
  categories: CategoryDef[] = []
): FilteredCatalogResult {
  const q = String(input.q || "").trim();
  const category = input.category ? slugifyCategory(input.category) : "";
  const subcategory = input.subcategory ? slugifyCategory(input.subcategory) : "";
  const size = String(input.size || "").trim();
  const minPriceStr = String(input.minPrice || "").trim();
  const maxPriceStr = String(input.maxPrice || "").trim();
  const minPrice = minPriceStr !== "" && Number.isFinite(Number(minPriceStr)) ? Number(minPriceStr) : null;
  const maxPrice = maxPriceStr !== "" && Number.isFinite(Number(maxPriceStr)) ? Number(maxPriceStr) : null;
  const sort = normalizeSort(input.sort);
  const pageSize = Math.max(1, Number(input.pageSize || PAGE_SIZE));

  const sizeSet = new Set<string>(DEFAULT_SIZES);
  for (const p of products) {
    for (const s of p.sizes) sizeSet.add(s);
  }
  const availableSizes = Array.from(sizeSet);

  const qLower = q.toLowerCase();
  const filtered = products.filter((p) => {
    if (category && p.category_slug !== category) return false;
    if (subcategory && p.subcategory_slug !== subcategory) return false;
    if (size && !p.sizes.some((s) => s.toLowerCase() === size.toLowerCase())) return false;
    // Price filters operate on EFFECTIVE final price (after live offer)
    if (minPrice !== null) {
      if (p.price === null || p.price < minPrice) return false;
    }
    if (maxPrice !== null) {
      if (p.price === null || p.price > maxPrice) return false;
    }
    if (qLower) {
      const catLabelEn = categoryDisplayLabel(p.category, "en", categories);
      const catLabelAr = categoryDisplayLabel(p.category, "ar", categories);
      const hay = `${p.name} ${p.name_ar} ${p.category} ${p.subcategory_name_en} ${p.subcategory_name_ar} ${catLabelEn} ${catLabelAr} ${p.description_en} ${p.description_ar}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "price_asc") {
      if (a.price === null && b.price === null) return 0;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      return a.price - b.price;
    }
    if (sort === "price_desc") {
      if (a.price === null && b.price === null) return 0;
      if (a.price === null) return 1;
      if (b.price === null) return -1;
      return b.price - a.price;
    }
    if (sort === "name_asc") {
      return a.name.localeCompare(b.name);
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rawPage = parseInt(String(input.page || "1"), 10);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(totalPages, rawPage)) : 1;
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    total,
    page,
    totalPages,
    pageSize,
    availableSizes,
    applied: {
      q,
      category,
      subcategory,
      size,
      minPrice: minPrice !== null ? String(minPrice) : "",
      maxPrice: maxPrice !== null ? String(maxPrice) : "",
      sort,
    },
  };
}

export function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const clean = String(v ?? "").trim();
    if (!clean) continue;
    if (k === "page" && clean === "1") continue;
    if (k === "sort" && clean === "newest") continue;
    sp.set(k, clean);
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}
