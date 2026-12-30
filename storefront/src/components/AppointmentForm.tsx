"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SITE, whatsappUrl, type Lang } from "@/lib/site";
import type { ProductRecord } from "@/lib/catalog";
import {
  APPOINTMENT_SLOTS,
  bookMeasurementAppointment,
  getQatarTodayIso,
  type AppointmentType,
  type BookAppointmentResult,
  type FabricSource,
} from "@/lib/tailoring";

export function AppointmentForm({
  lang,
  designs,
}: {
  lang: Lang;
  designs: ProductRecord[];
}) {
  const isAr = lang === "ar";
  const searchParams = useSearchParams();
  const slugParam = searchParams?.get("design") || "";
  const matchedDesign = useMemo(
    () => designs.find((d) => d.slug === slugParam) || null,
    [designs, slugParam]
  );

  const today = useMemo(() => getQatarTodayIso(), []);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [appointmentType, setAppointmentType] = useState<AppointmentType>("new_measurement");
  const [fabricSource, setFabricSource] = useState<FabricSource>("customer_own");
  const [productId, setProductId] = useState(matchedDesign?.id || "");
  const [preferredDate, setPreferredDate] = useState(today);
  const [preferredSlot, setPreferredSlot] = useState<string>(APPOINTMENT_SLOTS[2]);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<BookAppointmentResult | null>(null);

  const selectedDesign = designs.find((d) => d.id === productId) || null;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    const { data, error } = await bookMeasurementAppointment({
      customer_name: name,
      customer_phone: phone,
      appointment_type: appointmentType,
      fabric_source: fabricSource,
      product_id: productId || null,
      preferred_date: preferredDate,
      preferred_slot: preferredSlot,
      notes,
    });
    setLoading(false);
    if (error || !data) {
      const msg = error?.includes("INVALID_PHONE")
        ? isAr
          ? "يُرجى إدخال رقم جوال صحيح (8 أرقام على الأقل)."
          : "Please enter a valid phone number (at least 8 digits)."
        : error?.includes("DATE_OUT_OF_RANGE")
        ? isAr
          ? "يُرجى اختيار تاريخ اليوم أو تاريخ قادم خلال 120 يوماً."
          : "Please choose today or an upcoming date within 120 days."
        : error?.includes("DUPLICATE_APPOINTMENT")
        ? isAr
          ? "تم حجز نفس الموعد مسبقاً. راسلينا عبر واتساب للتعديل."
          : "This exact appointment request was already submitted. Message us on WhatsApp to adjust it."
        : isAr
        ? "تعذّر حجز الموعد الآن. يُرجى التواصل معنا عبر واتساب."
        : "Could not book your appointment right now. Please message us on WhatsApp.";
      setErrorMsg(msg);
      return;
    }
    setConfirmed(data);
  };

  if (confirmed) {
    const waText = [
      isAr ? `تأكيد موعد مقاسات #${confirmed.appointment_code} — ${SITE.legalAr}` : `Measurement Appointment #${confirmed.appointment_code} — ${SITE.legalEn}`,
      `${isAr ? "الاسم" : "Name"}: ${name}`,
      `${isAr ? "التاريخ" : "Date"}: ${confirmed.preferred_date}`,
      `${isAr ? "الفترة" : "Time slot"}: ${confirmed.preferred_slot}`,
      selectedDesign ? `${isAr ? "التصميم" : "Design"}: ${isAr && selectedDesign.name_ar ? selectedDesign.name_ar : selectedDesign.name}` : "",
      notes.trim() ? `${isAr ? "ملاحظات" : "Notes"}: ${notes.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <div className="ct-form-card" style={{ maxWidth: 640, marginInline: "auto" }}>
        <div className="ct-form-top-accent" aria-hidden="true" />
        <div className="ct-form" style={{ textAlign: "center" }}>
          <span className="ct-eyebrow-pill" style={{ marginBottom: "0.75rem" }}>
            {isAr ? "تم استلام الموعد" : "Appointment Requested"}
          </span>
          <h2 style={{ margin: "0.25rem 0 0", fontSize: "1.6rem", fontWeight: 500 }}>
            {isAr ? "بانتظارك في دار الميزع" : "We look forward to welcoming you"}
          </h2>
          <p style={{ margin: "0.65rem auto 1.25rem", maxWidth: "44ch", fontSize: "0.9rem", color: "var(--lux-muted)" }}>
            {isAr
              ? "احتفظي برقم الموعد أدناه. يمكنك إرسال صورة التصميم المرجعية عبر واتساب الآن."
              : "Save your booking reference below. Tap WhatsApp to confirm and share reference photos if you have any."}
          </p>
          <div
            style={{
              display: "inline-flex",
              flexDirection: "column",
              gap: "0.25rem",
              padding: "1rem 1.5rem",
              borderRadius: 16,
              background: "var(--lux-surface, #f5f5f3)",
              marginBottom: "1.5rem",
            }}
          >
            <span style={{ fontSize: "0.74rem", color: "var(--lux-muted)" }}>
              {isAr ? "رقم الموعد" : "Booking Reference"}
            </span>
            <strong className="tabular" dir="ltr" style={{ fontSize: "1.35rem", letterSpacing: "0.02em" }}>
              {confirmed.appointment_code}
            </strong>
            <span dir="ltr" style={{ fontSize: "0.84rem", color: "var(--lux-muted)" }}>
              {confirmed.preferred_date} · {confirmed.preferred_slot}
            </span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0.7rem" }}>
            <a href={whatsappUrl(waText)} target="_blank" rel="noopener noreferrer" className="lux-pill-btn lux-pill-btn--sm">
              <span>{isAr ? "تأكيد وإرسال الصور عبر واتساب" : "Confirm & Share Photos on WhatsApp"}</span>
              <span className="lux-pill-arrow" aria-hidden="true">{isAr ? "←" : "→"}</span>
            </a>
            <Link href={`/${lang}/shop`} className="ct-channel-btn" style={{ maxWidth: 190 }}>
              {isAr ? "تصفحي التصاميم" : "Browse Designs"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ct-form-card">
      <div className="ct-form-top-accent" aria-hidden="true" />
      <form className="ct-form" onSubmit={onSubmit}>
        <div className="ct-form-grid">
          <div className="ct-field">
            <label htmlFor="ap-name">{isAr ? "الاسم الكامل *" : "Full Name *"}</label>
            <input
              id="ap-name"
              required
              minLength={2}
              maxLength={100}
              placeholder={isAr ? "أدخلي اسمك" : "Enter your name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="ct-field">
            <label htmlFor="ap-phone">{isAr ? "الجوال / واتساب *" : "Phone / WhatsApp *"}</label>
            <input
              id="ap-phone"
              type="tel"
              dir="ltr"
              required
              maxLength={24}
              placeholder="+974 55xx xxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          <div className="ct-field">
            <label htmlFor="ap-type">{isAr ? "نوع الموعد" : "Visit Purpose"}</label>
            <select
              id="ap-type"
              value={appointmentType}
              onChange={(e) => setAppointmentType(e.target.value as AppointmentType)}
            >
              <option value="new_measurement">{isAr ? "أخذ مقاسات جديدة" : "New Measurements"}</option>
              <option value="fabric_consultation">{isAr ? "إحضار القماش واختيار التصميم" : "Bring Fabric & Design Consultation"}</option>
              <option value="reuse_measurement">{isAr ? "استخدام مقاساتي السابقة" : "Use My Previous Measurements"}</option>
              <option value="fitting">{isAr ? "موعد بروفة وتجربة" : "Fitting / Trial Visit"}</option>
            </select>
          </div>

          <div className="ct-field">
            <label htmlFor="ap-fabric">{isAr ? "القماش" : "Fabric Option"}</label>
            <select
              id="ap-fabric"
              value={fabricSource}
              onChange={(e) => setFabricSource(e.target.value as FabricSource)}
            >
              <option value="customer_own">{isAr ? "سأحضر قماشي الخاص" : "I will bring my own fabric"}</option>
              <option value="shop_fabric">{isAr ? "أرغب في الاختيار من أقمشة الدار" : "Choose from shop fabrics"}</option>
              <option value="undecided">{isAr ? "لم أقرر بعد" : "Undecided"}</option>
            </select>
          </div>

          <div className="ct-field ct-field--full">
            <label htmlFor="ap-design">{isAr ? "التصميم المرجعي (اختياري)" : "Reference Design (optional)"}</label>
            <select
              id="ap-design"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              <option value="">{isAr ? "سأشارك تصميمي الخاص في الدار أو عبر واتساب" : "I will share my own design in-shop or on WhatsApp"}</option>
              {designs.map((d) => (
                <option key={d.id} value={d.id}>
                  {isAr && d.name_ar ? d.name_ar : d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="ct-field">
            <label htmlFor="ap-date">{isAr ? "التاريخ المفضل (بتوقيت قطر) *" : "Preferred Date (Qatar) *"}</label>
            <input
              id="ap-date"
              type="date"
              required
              min={today}
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
            />
          </div>

          <div className="ct-field">
            <label htmlFor="ap-slot">{isAr ? "الفترة المفضلة *" : "Preferred Time Slot *"}</label>
            <select
              id="ap-slot"
              required
              value={preferredSlot}
              onChange={(e) => setPreferredSlot(e.target.value)}
            >
              {APPOINTMENT_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>

          <div className="ct-field ct-field--full">
            <label htmlFor="ap-notes">{isAr ? "ملاحظات (اختياري)" : "Notes (optional)"}</label>
            <textarea
              id="ap-notes"
              rows={3}
              maxLength={500}
              placeholder={
                isAr
                  ? "تاريخ المناسبة، تفاصيل التصميم أو التعديل…"
                  : "Event date, stitching requests, or anything we should prepare…"
              }
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <button type="submit" className="ct-submit-btn" disabled={loading}>
          <span>{loading ? (isAr ? "جارٍ الحجز…" : "Booking…") : isAr ? "تأكيد حجز الموعد" : "Book Appointment"}</span>
          <span aria-hidden="true">{isAr ? "←" : "→"}</span>
        </button>

        {errorMsg ? (
          <p className="form-status is-error" role="alert" style={{ marginTop: "0.9rem" }}>
            {errorMsg}
          </p>
        ) : null}

        <p className="ct-form-note">
          {isAr
            ? "الجمعة: 4:00 م – 10:00 م · السبت–الخميس: 10:00 ص – 10:00 م (العزيزية، قطر)."
            : "Sat–Thu: 10:00 AM – 10:00 PM · Fri: 4:00 PM – 10:00 PM (Al Aziziya, Qatar)."}
        </p>
      </form>
    </div>
  );
}
