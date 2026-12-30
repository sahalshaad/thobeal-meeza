import { cache } from "react";
import { createPublicSupabaseClient, isSupabaseConfigured } from "./supabase";
import { SITE, formatQar, whatsappUrl, type Lang } from "./site";

export type FulfillmentType = "pickup" | "cod";
export type OrderChannel = "web" | "whatsapp" | "manual";
export type OrderStatus =
  | "new"
  | "confirmed"
  | "preparing"
  | "ready_for_pickup"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export interface StoreSettings {
  cod_enabled: boolean;
  pickup_enabled: boolean;
  cod_fee_qar: number;
  free_delivery_min_qar: number | null;
  pickup_hours_en: string;
  pickup_hours_ar: string;
  promo_bar_enabled: boolean;
  promo_bar_en: string;
  promo_bar_ar: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  cod_enabled: true,
  pickup_enabled: true,
  cod_fee_qar: 25,
  free_delivery_min_qar: null,
  pickup_hours_en: "Sat–Thu, 10:00 AM – 10:00 PM · Fri, 4:00 PM – 10:00 PM",
  pickup_hours_ar: "السبت–الخميس، 10:00 ص – 10:00 م · الجمعة، 4:00 م – 10:00 م",
  promo_bar_enabled: true,
  promo_bar_en: "Free pickup in Al Aziziya · Cash on Delivery across Qatar",
  promo_bar_ar: "استلام مجاني من العزيزية · الدفع عند الاستلام داخل قطر",
};

export interface QatarAreaOption {
  value: string;
  en: string;
  ar: string;
}

export const QATAR_AREAS: QatarAreaOption[] = [
  { value: "Al Aziziya", en: "Al Aziziya", ar: "العزيزية" },
  { value: "Al Waab", en: "Al Waab", ar: "الوعب" },
  { value: "Al Rayyan", en: "Al Rayyan", ar: "الريان" },
  { value: "Doha", en: "Doha", ar: "الدوحة" },
  { value: "Al Sadd", en: "Al Sadd", ar: "السد" },
  { value: "West Bay", en: "West Bay", ar: "الدفنة / الخليج الغربي" },
  { value: "Lusail", en: "Lusail", ar: "لوسيل" },
  { value: "The Pearl", en: "The Pearl-Qatar", ar: "اللؤلؤة" },
  { value: "Al Gharafa", en: "Al Gharafa", ar: "الغرافة" },
  { value: "Muaither", en: "Muaither", ar: "معيذر" },
  { value: "Al Wakrah", en: "Al Wakrah", ar: "الوكرة" },
  { value: "Al Wukair", en: "Al Wukair", ar: "الوكير" },
  { value: "Al Khor", en: "Al Khor", ar: "الخور" },
  { value: "Umm Salal", en: "Umm Salal", ar: "أم صلال" },
  { value: "Al Daayen", en: "Al Daayen", ar: "الظعاين" },
  { value: "Al Shahaniya", en: "Al Shahaniya", ar: "الشحانية" },
  { value: "Al Shamal", en: "Al Shamal", ar: "الشمال" },
  { value: "Other Qatar Area", en: "Other area in Qatar", ar: "منطقة أخرى في قطر" },
];

export interface OnlineOrderItemPayload {
  product_id: string;
  size: string;
  quantity: number;
}

export interface CreateOnlineOrderPayload {
  channel: "web" | "whatsapp";
  fulfillment_type: FulfillmentType;
  customer_name: string;
  customer_phone: string;
  area?: string;
  zone_no?: string;
  street_no?: string;
  building_no?: string;
  flat_no?: string;
  map_url?: string;
  notes?: string;
  items: OnlineOrderItemPayload[];
}

export interface OnlineOrderItemResult {
  product_name: string;
  product_name_ar: string;
  product_slug?: string;
  image_url?: string;
  size: string;
  quantity: number;
  base_unit_price_qar?: number | null;
  final_unit_price_qar: number | null;
  line_total_qar: number;
  price_pending: boolean;
  moci_licence_no?: string;
}

export interface OnlineOrderResult {
  order_id?: string;
  order_number: string;
  channel: OrderChannel;
  fulfillment_type: FulfillmentType;
  payment_method: "pay_on_pickup" | "cod";
  status: OrderStatus;
  subtotal_qar: number;
  discount_qar: number;
  delivery_fee_qar: number;
  total_qar: number;
  has_pending_price: boolean;
  area: string;
  zone_street_building?: string;
  map_url?: string;
  created_at?: string;
  updated_at?: string;
  items: OnlineOrderItemResult[];
}

export interface SavedCheckoutAddress {
  customer_name: string;
  customer_phone: string;
  area: string;
  zone_no: string;
  street_no: string;
  building_no: string;
  flat_no: string;
  map_url: string;
}

export const CHECKOUT_ADDRESS_KEY = "tam_checkout_address_v1";

export function safeGoogleMapsUrl(raw: string | undefined | null): string {
  const val = String(raw || "").trim();
  if (!val || val.length > 300) return "";
  try {
    const u = new URL(val);
    if (u.protocol !== "https:") return "";
    const host = u.hostname.toLowerCase();
    const isGoogleMaps =
      host === "maps.google.com" ||
      (host === "www.google.com" && u.pathname.startsWith("/maps")) ||
      host === "maps.app.goo.gl" ||
      (host === "goo.gl" && u.pathname.startsWith("/maps"));
    return isGoogleMaps ? u.toString() : "";
  } catch {
    return "";
  }
}

export function formatQatarAddress(parts: {
  area?: string;
  zone_no?: string;
  street_no?: string;
  building_no?: string;
  flat_no?: string;
}): string {
  const out: string[] = [];
  if (parts.area?.trim()) out.push(parts.area.trim());
  if (parts.zone_no?.trim()) out.push(`Zone ${parts.zone_no.trim()}`);
  if (parts.street_no?.trim()) out.push(`St ${parts.street_no.trim()}`);
  if (parts.building_no?.trim()) out.push(`Bldg ${parts.building_no.trim()}`);
  if (parts.flat_no?.trim()) out.push(parts.flat_no.trim());
  return out.join(" · ");
}

export function normalizeQatarPhoneDigits(raw: string): string {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  return digits.length >= 8 ? digits.slice(-8) : digits;
}

export function computeDeliveryFee(
  netSubtotalQar: number,
  fulfillment: FulfillmentType,
  settings: StoreSettings,
  hasPendingPrice = false
): number {
  if (fulfillment === "pickup") return 0;
  if (
    settings.free_delivery_min_qar !== null &&
    settings.free_delivery_min_qar >= 0 &&
    !hasPendingPrice &&
    netSubtotalQar >= settings.free_delivery_min_qar
  ) {
    return 0;
  }
  return Math.max(0, Number(settings.cod_fee_qar || 0));
}

export function buildOrderWhatsAppUrl(order: OnlineOrderResult, lang: Lang): string {
  const isAr = lang === "ar";
  const lines: string[] = [
    isAr
      ? `طلب جديد #${order.order_number} — ${SITE.legalAr}`
      : `New Order #${order.order_number} — ${SITE.legalEn}`,
    "",
  ];

  for (const item of order.items) {
    const label = isAr && item.product_name_ar ? item.product_name_ar : item.product_name;
    const pricePart = item.price_pending
      ? isAr
        ? "تأكيد السعر"
        : "Price to confirm"
      : formatQar(item.line_total_qar, lang);
    lines.push(`• ${label} (${item.size}) × ${item.quantity} — ${pricePart}`);
  }

  lines.push("");
  if (order.fulfillment_type === "pickup") {
    lines.push(
      isAr
        ? "الاستلام: استلام مجاني من المتجر (العزيزية) — الدفع عند الاستلام"
        : "Fulfillment: Free Store Pickup (Al Aziziya) — Pay on pickup"
    );
  } else {
    lines.push(
      isAr
        ? "التوصيل: توصيل داخل قطر — الدفع عند الاستلام"
        : "Fulfillment: Delivery in Qatar — Cash on Delivery"
    );
    const addr = [order.area, order.zone_street_building].filter(Boolean).join(" · ");
    if (addr) lines.push(`${isAr ? "العنوان" : "Address"}: ${addr}`);
    const safePin = safeGoogleMapsUrl(order.map_url);
    if (safePin) lines.push(`${isAr ? "الموقع" : "Map pin"}: ${safePin}`);
  }

  if (order.discount_qar > 0) {
    lines.push(`${isAr ? "الخصم" : "Savings"}: -${formatQar(order.discount_qar, lang)}`);
  }
  if (order.fulfillment_type === "cod") {
    lines.push(
      `${isAr ? "رسوم التوصيل" : "Delivery fee"}: ${
        order.delivery_fee_qar === 0 ? (isAr ? "مجاني" : "Free") : formatQar(order.delivery_fee_qar, lang)
      }`
    );
  }
  lines.push(
    order.has_pending_price
      ? `${isAr ? "الإجمالي المؤقت" : "Tentative total"}: ${formatQar(order.total_qar, lang)} (${
          isAr ? "يشمل قطع بانتظار تأكيد السعر" : "includes ask-for-price items"
        })`
      : `${isAr ? "الإجمالي" : "Total"}: ${formatQar(order.total_qar, lang)}`
  );

  lines.push("");
  lines.push(`${isAr ? "تتبع الطلب" : "Track order"}: ${SITE.url}/${lang}/orders?ref=${encodeURIComponent(order.order_number)}`);
  return whatsappUrl(lines.join("\n"));
}

function parseSettingsRow(row: Record<string, unknown> | null | undefined): StoreSettings {
  if (!row) return DEFAULT_STORE_SETTINGS;
  const rawFree = row.free_delivery_min_qar;
  const freeMin =
    rawFree === null || rawFree === undefined || rawFree === ""
      ? null
      : Number.isFinite(Number(rawFree))
      ? Number(rawFree)
      : null;

  return {
    cod_enabled: row.cod_enabled === undefined ? true : Boolean(row.cod_enabled),
    pickup_enabled: row.pickup_enabled === undefined ? true : Boolean(row.pickup_enabled),
    cod_fee_qar: Number.isFinite(Number(row.cod_fee_qar)) ? Math.max(0, Number(row.cod_fee_qar)) : 25,
    free_delivery_min_qar: freeMin,
    pickup_hours_en: String(row.pickup_hours_en || DEFAULT_STORE_SETTINGS.pickup_hours_en).trim(),
    pickup_hours_ar: String(row.pickup_hours_ar || DEFAULT_STORE_SETTINGS.pickup_hours_ar).trim(),
    promo_bar_enabled: row.promo_bar_enabled === undefined ? true : Boolean(row.promo_bar_enabled),
    promo_bar_en: String(row.promo_bar_en || DEFAULT_STORE_SETTINGS.promo_bar_en).trim(),
    promo_bar_ar: String(row.promo_bar_ar || DEFAULT_STORE_SETTINGS.promo_bar_ar).trim(),
  };
}

export const loadStoreSettings = cache(async (): Promise<StoreSettings> => {
  if (!isSupabaseConfigured) return DEFAULT_STORE_SETTINGS;
  const db = createPublicSupabaseClient();
  if (!db) return DEFAULT_STORE_SETTINGS;
  const res = await db.from("store_settings").select("*").eq("id", 1).maybeSingle();
  if (res.error || !res.data) return DEFAULT_STORE_SETTINGS;
  return parseSettingsRow(res.data as Record<string, unknown>);
});

export async function fetchStoreSettingsClient(): Promise<StoreSettings> {
  const db = createPublicSupabaseClient();
  if (!db) return DEFAULT_STORE_SETTINGS;
  const res = await db.from("store_settings").select("*").eq("id", 1).maybeSingle();
  if (res.error || !res.data) return DEFAULT_STORE_SETTINGS;
  return parseSettingsRow(res.data as Record<string, unknown>);
}

export async function createOnlineOrder(
  payload: CreateOnlineOrderPayload
): Promise<{ data: OnlineOrderResult | null; error: string | null }> {
  const db = createPublicSupabaseClient();
  if (!db) {
    return { data: null, error: "Store ordering is temporarily unavailable. Please message us on WhatsApp." };
  }
  const safeMap = payload.fulfillment_type === "cod" ? safeGoogleMapsUrl(payload.map_url) : "";
  const { data, error } = await db.rpc("create_online_order", {
    p_payload: {
      channel: payload.channel,
      fulfillment_type: payload.fulfillment_type,
      customer_name: payload.customer_name.trim(),
      customer_phone: payload.customer_phone.trim(),
      area: payload.area?.trim() || "",
      zone_no: payload.zone_no?.trim() || "",
      street_no: payload.street_no?.trim() || "",
      building_no: payload.building_no?.trim() || "",
      flat_no: payload.flat_no?.trim() || "",
      map_url: safeMap,
      notes: payload.notes?.trim() || "",
      items: payload.items,
    },
  });

  if (error || !data) {
    return { data: null, error: error?.message || "Could not place order right now." };
  }
  return { data: data as OnlineOrderResult, error: null };
}

export async function trackOnlineOrder(
  orderNumber: string,
  phone: string
): Promise<{ data: OnlineOrderResult | null; error: string | null }> {
  const db = createPublicSupabaseClient();
  if (!db) {
    return { data: null, error: "Order tracking is temporarily unavailable." };
  }
  const { data, error } = await db.rpc("track_online_order", {
    p_order_number: orderNumber.trim(),
    p_phone: phone.trim(),
  });
  if (error) return { data: null, error: error.message };
  if (!data) return { data: null, error: null };
  return { data: data as OnlineOrderResult, error: null };
}

export type TailoringStage =
  | "received"
  | "cutting"
  | "stitching"
  | "finishing"
  | "trial"
  | "alteration"
  | "ready"
  | "delivered"
  | "cancelled";

export interface TailoringTrackResult {
  job_number: string;
  design_title: string;
  stage: TailoringStage;
  trial_date: string | null;
  delivery_date: string | null;
  updated_at: string;
  total_price_qar: number;
  advance_paid_qar: number;
  balance_due_qar: number;
  has_alterations: boolean;
}

export async function trackTailoringOrder(
  jobNumber: string,
  phone: string
): Promise<{ data: TailoringTrackResult | null; error: string | null }> {
  const db = createPublicSupabaseClient();
  if (!db) return { data: null, error: "Order tracking is temporarily unavailable." };
  const { data, error } = await db.rpc("track_tailoring_order", {
    p_job_number: jobNumber.trim(),
    p_phone: phone.trim(),
  });
  if (error) return { data: null, error: error.message };
  if (!data) return { data: null, error: null };
  return { data: data as TailoringTrackResult, error: null };
}

export const TAILORING_TRACKER_STEPS: TailoringStage[] = [
  "received",
  "cutting",
  "stitching",
  "finishing",
  "trial",
  "ready",
  "delivered",
];

export function tailoringStageLabel(stage: TailoringStage, lang: Lang): string {
  const labels: Record<TailoringStage, { en: string; ar: string }> = {
    received: { en: "Received", ar: "تم الاستلام" },
    cutting: { en: "Cutting", ar: "القص" },
    stitching: { en: "Stitching", ar: "الخياطة" },
    finishing: { en: "Finishing", ar: "التشطيب" },
    trial: { en: "Trial / Fitting", ar: "البروفة" },
    alteration: { en: "Alteration", ar: "التعديل" },
    ready: { en: "Ready for pickup", ar: "جاهز للاستلام" },
    delivered: { en: "Delivered", ar: "تم التسليم" },
    cancelled: { en: "Cancelled", ar: "ملغي" },
  };
  return labels[stage]?.[lang] || stage;
}

export function statusLabel(status: OrderStatus, lang: Lang): string {
  const labels: Record<OrderStatus, { en: string; ar: string }> = {
    new: { en: "Order placed", ar: "تم استلام الطلب" },
    confirmed: { en: "Confirmed", ar: "مؤكد" },
    preparing: { en: "Preparing", ar: "قيد التجهيز" },
    ready_for_pickup: { en: "Ready for pickup", ar: "جاهز للاستلام" },
    out_for_delivery: { en: "Out for delivery", ar: "في طريقه إليك" },
    delivered: { en: "Delivered", ar: "تم التسليم" },
    cancelled: { en: "Cancelled", ar: "ملغي" },
  };
  return labels[status]?.[lang] || status;
}

export function getTrackerSteps(fulfillment: FulfillmentType): OrderStatus[] {
  return fulfillment === "pickup"
    ? ["new", "confirmed", "preparing", "ready_for_pickup", "delivered"]
    : ["new", "confirmed", "preparing", "out_for_delivery", "delivered"];
}
