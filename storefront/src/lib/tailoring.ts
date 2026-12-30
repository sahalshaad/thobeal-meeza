import { createPublicSupabaseClient } from "./supabase";

export type AppointmentType =
  | "new_measurement"
  | "fabric_consultation"
  | "reuse_measurement"
  | "fitting";

export type FabricSource = "customer_own" | "shop_fabric" | "undecided";

export const APPOINTMENT_SLOTS = [
  "10:00 AM – 12:00 PM",
  "12:00 PM – 02:00 PM",
  "04:00 PM – 06:00 PM",
  "06:00 PM – 08:00 PM",
  "08:00 PM – 10:00 PM",
] as const;

export function getQatarTodayIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "01";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export interface BookAppointmentResult {
  appointment_code: string;
  preferred_date: string;
  preferred_slot: string;
  status: string;
}

export async function bookMeasurementAppointment(payload: {
  customer_name: string;
  customer_phone: string;
  appointment_type: AppointmentType;
  fabric_source: FabricSource;
  product_id?: string | null;
  preferred_date: string;
  preferred_slot: string;
  notes?: string;
}): Promise<{ data: BookAppointmentResult | null; error: string | null }> {
  const db = createPublicSupabaseClient();
  if (!db) {
    return { data: null, error: "Appointment booking is temporarily unavailable." };
  }
  const { data, error } = await db.rpc("book_measurement_appointment", {
    p_payload: {
      customer_name: payload.customer_name.trim(),
      customer_phone: payload.customer_phone.trim(),
      appointment_type: payload.appointment_type,
      fabric_source: payload.fabric_source,
      product_id: payload.product_id || null,
      preferred_date: payload.preferred_date,
      preferred_slot: payload.preferred_slot,
      notes: (payload.notes || "").trim(),
    },
  });
  if (error || !data) {
    return { data: null, error: error?.message || "Could not book appointment." };
  }
  return { data: data as BookAppointmentResult, error: null };
}
