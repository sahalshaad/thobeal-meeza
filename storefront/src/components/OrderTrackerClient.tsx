"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime } from "@/lib/catalog";
import {
  TAILORING_TRACKER_STEPS,
  getTrackerSteps,
  statusLabel,
  tailoringStageLabel,
  trackOnlineOrder,
  trackTailoringOrder,
  type OnlineOrderResult,
  type TailoringTrackResult,
} from "@/lib/orders";

export function OrderTrackerClient({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const isAr = lang === "ar";
  const searchParams = useSearchParams();
  const [orderNumber, setOrderNumber] = useState(searchParams?.get("ref") || "");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<OnlineOrderResult | null>(null);
  const [jobResult, setJobResult] = useState<TailoringTrackResult | null>(null);
  const [searched, setSearched] = useState(false);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSearched(false);
    setResult(null);
    setJobResult(null);
    const cleanNo = orderNumber.trim().toUpperCase();
    try {
      if (cleanNo.startsWith("TM-JOB") || cleanNo.startsWith("TMJ-")) {
        const { data, error } = await trackTailoringOrder(cleanNo, phone);
        if (error) setErrorMsg(error);
        else {
          setJobResult(data);
          setSearched(true);
        }
      } else {
        const { data, error } = await trackOnlineOrder(cleanNo, phone);
        if (error) setErrorMsg(error);
        else {
          setResult(data);
          setSearched(true);
        }
      }
    } catch {
      setErrorMsg(dict.trackerNotFound);
    } finally {
      setLoading(false);
    }
  };

  const steps = result ? getTrackerSteps(result.fulfillment_type) : [];
  const activeIdx = result ? steps.indexOf(result.status) : -1;

  const jobStageForStep = jobResult?.stage === "alteration" ? "trial" : jobResult?.stage;
  const jobIdx = jobStageForStep ? TAILORING_TRACKER_STEPS.indexOf(jobStageForStep) : -1;

  return (
    <div style={{ maxWidth: 780, marginInline: "auto" }}>
      <form className="ecom-card checkout-form" onSubmit={handleTrack}>
        <div className="field-grid field-grid--2">
          <div className="field">
            <label htmlFor="tr-ref">{dict.trackerOrderNo} *</label>
            <input
              id="tr-ref"
              dir="ltr"
              required
              placeholder="TM-JOB-0001"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="tr-phone">{dict.trackerPhone} *</label>
            <input
              id="tr-phone"
              type="tel"
              dir="ltr"
              required
              placeholder="+974 55xx xxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>
        <div style={{ marginTop: "1rem" }}>
          <button type="submit" className="btn-solid" disabled={loading}>
            {loading ? <span className="btn-spinner" aria-hidden="true" /> : null}
            {loading ? dict.trackerChecking : dict.trackerBtn}
          </button>
        </div>
        <p style={{ margin: "0.75rem 0 0", fontSize: "0.78rem", color: "var(--ink-muted)" }}>
          {isAr
            ? "يدعم أرقام طلبات التفصيل (TM-JOB-0001) وأرقام الطلبات الإلكترونية (TM-YYYYMMDD-0001)."
            : "Supports custom tailoring job tickets (TM-JOB-0001) and online order numbers (TM-YYYYMMDD-0001)."}
        </p>
        {errorMsg ? (
          <p className="form-status is-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        {searched && !result && !jobResult && !errorMsg ? (
          <p className="form-status is-error" role="status">
            {dict.trackerNotFound}
          </p>
        ) : null}
      </form>

      {/* Custom Tailoring Job Status Result (privacy-safe: NO measurements/photos/address) */}
      {jobResult ? (
        <div className="ecom-card" style={{ marginTop: "1.5rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.75rem", alignItems: "center" }}>
            <div>
              <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                {isAr ? "رقم طلب التفصيل" : "Tailoring Job #"}
              </p>
              <h2 className="tabular" dir="ltr" style={{ margin: "0.15rem 0 0", fontSize: "1.25rem", fontWeight: 600 }}>
                {jobResult.job_number}
              </h2>
              <p style={{ margin: "0.2rem 0 0", fontSize: "0.9rem", color: "var(--ink-muted)" }}>{jobResult.design_title}</p>
            </div>
            <span className="product-badge product-badge--offer" style={{ fontSize: "0.8rem", padding: "0.35rem 0.9rem" }}>
              {tailoringStageLabel(jobResult.stage, lang)}
            </span>
          </div>

          {jobResult.stage === "cancelled" ? (
            <p className="form-status is-error" style={{ marginTop: "1rem" }}>
              {dict.trackerCancelled}
            </p>
          ) : (
            <ol className="tracker-steps" aria-label={tailoringStageLabel(jobResult.stage, lang)}>
              {TAILORING_TRACKER_STEPS.map((st, idx) => {
                const isDone = jobIdx > idx;
                const isCurrent = jobIdx === idx;
                return (
                  <li key={st} className={`tracker-step${isDone ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}>
                    <span className="tracker-dot" aria-hidden="true">
                      {isDone ? "✓" : idx + 1}
                    </span>
                    <span>{tailoringStageLabel(st, lang)}</span>
                  </li>
                );
              })}
            </ol>
          )}

          {jobResult.has_alterations ? (
            <p style={{ margin: "0 0 1rem", fontSize: "0.82rem", padding: "0.55rem 0.85rem", borderRadius: 10, background: "var(--lux-surface, #f5f5f3)" }}>
              {isAr ? "توجد ملاحظة تعديل مرتبطة بهذا الطلب داخل الدار." : "An alteration update is active on this tailoring job."}
            </p>
          ) : null}

          <div style={{ padding: "0.9rem 1rem", borderRadius: 12, background: "var(--bg-soft)" }}>
            {jobResult.trial_date ? (
              <div className="summary-row">
                <span>{isAr ? "موعد البروفة" : "Fitting / Trial Date"}</span>
                <strong dir="ltr">{jobResult.trial_date}</strong>
              </div>
            ) : null}
            <div className="summary-row">
              <span>{isAr ? "موعد التسليم المتوقع" : "Expected Delivery Date"}</span>
              <strong dir="ltr">{jobResult.delivery_date || "—"}</strong>
            </div>
            <div className="summary-row">
              <span>{isAr ? "الإجمالي" : "Total Price"}</span>
              <strong className="tabular" dir="ltr">{formatQar(jobResult.total_price_qar, lang)}</strong>
            </div>
            <div className="summary-row">
              <span>{isAr ? "المدفوع (عربون)" : "Advance Paid"}</span>
              <strong className="tabular" dir="ltr">{formatQar(jobResult.advance_paid_qar, lang)}</strong>
            </div>
            <div className="summary-row summary-row--total">
              <span>{isAr ? "المبلغ المتبقي" : "Remaining Balance"}</span>
              <strong className="tabular" dir="ltr">{formatQar(jobResult.balance_due_qar, lang)}</strong>
            </div>
          </div>

          <p style={{ margin: "0.75rem 0 0", fontSize: "0.76rem", color: "var(--ink-subtle)" }}>
            {isAr
              ? "لحماية خصوصيتك لا تُعرض المقاسات أو الصور أو العنوان هنا."
              : "For your privacy, measurements, reference photos, and addresses are never shown here."}
          </p>
        </div>
      ) : null}

      {/* Existing Ready-Made Online Order Status Result */}
      {result ? (
        <div className="ecom-card" style={{ marginTop: "1.5rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.75rem", alignItems: "center" }}>
            <div>
              <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--ink-muted)" }}>{dict.orderNumberLabel}</p>
              <h2 className="tabular" dir="ltr" style={{ margin: "0.15rem 0 0", fontSize: "1.25rem", fontWeight: 600 }}>
                {result.order_number}
              </h2>
            </div>
            <span className="product-badge product-badge--offer" style={{ fontSize: "0.8rem", padding: "0.35rem 0.9rem" }}>
              {statusLabel(result.status, lang)}
            </span>
          </div>

          {result.status === "cancelled" ? (
            <p className="form-status is-error" style={{ marginTop: "1rem" }}>
              {dict.trackerCancelled}
            </p>
          ) : (
            <ol className="tracker-steps" aria-label={statusLabel(result.status, lang)}>
              {steps.map((st, idx) => {
                const isDone = activeIdx > idx;
                const isCurrent = activeIdx === idx;
                return (
                  <li key={st} className={`tracker-step${isDone ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}>
                    <span className="tracker-dot" aria-hidden="true">
                      {isDone ? "✓" : idx + 1}
                    </span>
                    <span>{statusLabel(st, lang)}</span>
                  </li>
                );
              })}
            </ol>
          )}

          <div style={{ padding: "0.9rem 1rem", borderRadius: 12, background: "var(--bg-soft)", marginBottom: "1rem" }}>
            <div className="summary-row">
              <span>{dict.trackerPlacedOn}</span>
              <span dir="ltr">{formatQatarDateTime(result.created_at, lang)}</span>
            </div>
            <div className="summary-row">
              <span>{dict.fulfillmentHeading}</span>
              <strong>{result.fulfillment_type === "pickup" ? dict.pickupOptionTitle : dict.codOptionTitle}</strong>
            </div>
            {result.fulfillment_type === "cod" && result.area ? (
              <div className="summary-row">
                <span>{dict.trackerAreaLabel}</span>
                <span>{result.area}</span>
              </div>
            ) : null}
          </div>

          <h3 style={{ margin: "1rem 0 0.5rem", fontSize: "0.92rem", fontWeight: 500 }}>{dict.trackerItemsHeading}</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {result.items.map((it, i) => {
              const label = isAr && it.product_name_ar ? it.product_name_ar : it.product_name;
              return (
                <div
                  key={`${it.product_name}-${it.size}-${i}`}
                  style={{ display: "flex", justifyContent: "space-between", fontSize: "0.86rem", paddingBottom: "0.45rem", borderBottom: "1px solid var(--line)" }}
                >
                  <span>
                    {label} ({it.size}) × {it.quantity}
                  </span>
                  <strong className="tabular" dir="ltr">
                    {it.price_pending ? dict.askForPrice : formatQar(it.line_total_qar, lang)}
                  </strong>
                </div>
              );
            })}
          </div>

          <div className="summary-row summary-row--total">
            <span>{dict.bagTotal}</span>
            <strong className="tabular" dir="ltr">
              {result.has_pending_price && result.total_qar === 0 ? dict.askForPrice : formatQar(result.total_qar, lang)}
            </strong>
          </div>

          {result.fulfillment_type === "cod" ? (
            <p style={{ margin: "0.75rem 0 0", fontSize: "0.76rem", color: "var(--ink-subtle)" }}>{dict.trackerPrivacyNote}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
