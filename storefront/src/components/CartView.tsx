"use client";

import React from "react";
import Link from "next/link";
import { formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { StoreSettings } from "@/lib/orders";
import { useCart } from "./CartProvider";

export function CartView({ lang, settings }: { lang: Lang; settings: StoreSettings }) {
  const dict = getDict(lang);
  const { items, count, netSubtotal, savings, hasPendingPrice, hydrated, updateQty, removeItem } = useCart();

  if (!hydrated) {
    return <p style={{ color: "var(--ink-muted)" }}>{dict.bagTitle}…</p>;
  }

  if (items.length === 0) {
    return (
      <div className="ecom-card" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
        <p style={{ margin: "0 0 1.25rem", color: "var(--ink-muted)" }}>{dict.bagEmpty}</p>
        <Link href={`/${lang}/shop`} className="btn-solid">
          {dict.browseAll}
        </Link>
      </div>
    );
  }

  const freeMin = settings.free_delivery_min_qar;
  const showProgress = freeMin !== null && freeMin > 0 && settings.cod_enabled && !hasPendingPrice;
  const unlocked = showProgress && netSubtotal >= freeMin;
  const remaining = showProgress ? Math.max(0, freeMin - netSubtotal) : 0;
  const pct = showProgress ? Math.min(100, Math.round((netSubtotal / freeMin) * 100)) : 0;

  return (
    <div className="ecom-layout">
      <div className="ecom-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
          <h2 className="ecom-card-title" style={{ margin: 0 }}>
            {dict.bagItemsCount(count)}
          </h2>
          <Link href={`/${lang}/shop`} className="btn-text">
            {dict.bagContinue}
          </Link>
        </div>

        {showProgress ? (
          <div className={`bag-progress${unlocked ? " is-unlocked" : ""}`} style={{ borderRadius: 10, border: "1px solid var(--line)", marginBottom: "1.25rem" }}>
            <div>{unlocked ? dict.freeDeliveryUnlocked : dict.freeDeliveryAway(formatQar(remaining, lang))}</div>
            <div className="bag-progress-bar" aria-hidden="true">
              <div className="bag-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {items.map((item) => {
            const label = lang === "ar" && item.name_ar ? item.name_ar : item.name;
            const lineTotal = item.price === null ? null : item.price * item.qty;
            return (
              <div className="bag-item" key={item.key}>
                <Link href={`/${lang}/product/${encodeURIComponent(item.slug)}`} className="bag-thumb">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt={label} />
                  ) : null}
                </Link>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", alignItems: "flex-start" }}>
                    <Link href={`/${lang}/product/${encodeURIComponent(item.slug)}`} className="bag-item-name">
                      {label}
                    </Link>
                    <strong className="cart-line-price" dir="ltr" style={{ fontSize: "0.9rem", whiteSpace: "nowrap" }}>
                      {lineTotal === null ? dict.askForPrice : formatQar(lineTotal, lang)}
                    </strong>
                  </div>
                  <p className="bag-item-meta">
                    {dict.sizeLabel}: {item.size}
                  </p>
                  <div className="bag-item-foot">
                    <div className="qty-stepper">
                      <button type="button" aria-label="Decrease quantity" onClick={() => updateQty(item.key, item.qty - 1)}>
                        −
                      </button>
                      <span>{item.qty}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        disabled={item.qty >= 20}
                        onClick={() => updateQty(item.key, item.qty + 1)}
                      >
                        +
                      </button>
                    </div>
                    <button type="button" className="bag-remove-btn" onClick={() => removeItem(item.key)}>
                      {dict.bagRemove}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <aside className="ecom-card">
        <h2 className="ecom-card-title">{dict.bagSubtotal}</h2>
        <div className="summary-row">
          <span>{dict.bagSubtotal}</span>
          <strong className="tabular" dir="ltr">
            {hasPendingPrice && netSubtotal === 0 ? dict.askForPrice : formatQar(netSubtotal, lang)}
          </strong>
        </div>
        {savings > 0 ? (
          <div className="summary-row summary-row--savings">
            <span>{dict.bagSavings}</span>
            <strong className="tabular" dir="ltr">
              −{formatQar(savings, lang)}
            </strong>
          </div>
        ) : null}
        <div className="summary-row">
          <span>{dict.bagDelivery}</span>
          <span>{dict.bagCalculatedAtCheckout}</span>
        </div>
        <div className="summary-row summary-row--total">
          <span>{dict.bagTotal}</span>
          <strong className="tabular" dir="ltr">
            {hasPendingPrice && netSubtotal === 0 ? dict.askForPrice : formatQar(netSubtotal, lang)}
          </strong>
        </div>
        {hasPendingPrice ? (
          <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "var(--ink-muted)" }}>{dict.bagPendingPriceNote}</p>
        ) : null}
        <div className="checkout-actions">
          <Link href={`/${lang}/checkout`} className="btn-solid btn-block">
            {dict.bagCheckout}
          </Link>
          <Link href={`/${lang}/checkout?channel=whatsapp`} className="btn-whatsapp btn-block">
            {dict.bagOrderWa}
          </Link>
        </div>
      </aside>
    </div>
  );
}
