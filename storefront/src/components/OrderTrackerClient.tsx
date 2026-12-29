"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime } from "@/lib/catalog";
import { getTrackerSteps, statusLabel, trackOnlineOrder, type OnlineOrderResult } from "@/lib/orders";

export function OrderTrackerClient({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const searchParams = useSearchParams();
  const [orderNumber, setOrderNumber] = useState(searchParams?.get("ref") || "");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<OnlineOrderResult | null>(null);
  const [searched, setSearched] = useState(false);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSearched(false);
    setResult(null);
    try {
      const { data, error } = await trackOnlineOrder(orderNumber, phone);
      if (error) {
        setErrorMsg(error);
      } else {
        setResult(data);
        setSearched(true);
      }
    } catch {
      setErrorMsg(dict.trackerNotFound);
    } finally {
      setLoading(false);
    }
  };

  const steps = result ? getTrackerSteps(result.fulfillment_type) : [];
  const activeIdx = result ? steps.indexOf(result.status) : -1;

  return (
    <div style={{ maxWidth: 760, marginInline: "auto" }}>
      <form className="ecom-card checkout-form" onSubmit={handleTrack}>
        <div className="field-grid field-grid--2">
          <div className="field">
            <label htmlFor="tr-ref">{dict.trackerOrderNo} *</label>
            <input
              id="tr-ref"
              dir="ltr"
              required
              placeholder={dict.trackerOrderNoPh}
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
        {errorMsg ? (
          <p className="form-status is-error" role="alert">
            {errorMsg}
          </p>
        ) : null}
        {searched && !result && !errorMsg ? (
          <p className="form-status is-error" role="status">
            {dict.trackerNotFound}
          </p>
        ) : null}
      </form>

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
              const label = lang === "ar" && it.product_name_ar ? it.product_name_ar : it.product_name;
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
