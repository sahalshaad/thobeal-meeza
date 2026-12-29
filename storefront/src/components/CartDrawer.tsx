"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { StoreSettings } from "@/lib/orders";
import { useCart } from "./CartProvider";

export function CartDrawer({ lang, settings }: { lang: Lang; settings: StoreSettings }) {
  const dict = getDict(lang);
  const { items, count, netSubtotal, savings, hasPendingPrice, isOpen, closeDrawer, updateQty, removeItem } = useCart();

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, closeDrawer]);

  if (!isOpen) return null;

  const freeMin = settings.free_delivery_min_qar;
  const showProgress = freeMin !== null && freeMin > 0 && settings.cod_enabled && items.length > 0 && !hasPendingPrice;
  const unlocked = showProgress && netSubtotal >= freeMin;
  const remaining = showProgress ? Math.max(0, freeMin - netSubtotal) : 0;
  const pct = showProgress ? Math.min(100, Math.round((netSubtotal / freeMin) * 100)) : 0;

  return (
    <div
      className="bag-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={dict.bagTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <div className="bag-panel">
        <div className="bag-head">
          <h2 className="bag-title">
            {dict.bagTitle}
            <span className="bag-pill">{count}</span>
          </h2>
          <button type="button" className="drawer-close" aria-label={dict.close} onClick={closeDrawer}>
            &times;
          </button>
        </div>

        {showProgress ? (
          <div className={`bag-progress${unlocked ? " is-unlocked" : ""}`}>
            <div>{unlocked ? dict.freeDeliveryUnlocked : dict.freeDeliveryAway(formatQar(remaining, lang))}</div>
            <div className="bag-progress-bar" aria-hidden="true">
              <div className="bag-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : null}

        {items.length === 0 ? (
          <div className="bag-empty">
            <p style={{ margin: 0 }}>{dict.bagEmpty}</p>
            <Link href={`/${lang}/shop`} className="btn-solid" onClick={closeDrawer}>
              {dict.browseAll}
            </Link>
          </div>
        ) : (
          <>
            <div className="bag-body">
              {items.map((item) => {
                const label = lang === "ar" && item.name_ar ? item.name_ar : item.name;
                return (
                  <div className="bag-item" key={item.key}>
                    <Link
                      href={`/${lang}/product/${encodeURIComponent(item.slug)}`}
                      className="bag-thumb"
                      onClick={closeDrawer}
                    >
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.imageUrl} alt={label} />
                      ) : null}
                    </Link>
                    <div>
                      <Link
                        href={`/${lang}/product/${encodeURIComponent(item.slug)}`}
                        className="bag-item-name"
                        onClick={closeDrawer}
                      >
                        {label}
                      </Link>
                      <p className="bag-item-meta">
                        {dict.sizeLabel}: {item.size} ·{" "}
                        <span className="tabular" dir="ltr">
                          {item.price === null ? dict.askForPrice : formatQar(item.price, lang)}
                        </span>
                      </p>
                      <div className="bag-item-foot">
                        <div className="qty-stepper" aria-label={dict.quantity}>
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => updateQty(item.key, item.qty - 1)}
                          >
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

            <div className="bag-foot">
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
              {hasPendingPrice ? (
                <p style={{ margin: "0 0 0.25rem", fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                  {dict.bagPendingPriceNote}
                </p>
              ) : null}
              <Link href={`/${lang}/checkout`} className="btn-solid btn-block" onClick={closeDrawer}>
                {dict.bagCheckout}
              </Link>
              <Link href={`/${lang}/checkout?channel=whatsapp`} className="btn-whatsapp btn-block" onClick={closeDrawer}>
                {dict.bagOrderWa}
              </Link>
              <Link href={`/${lang}/cart`} className="btn-outline btn-block btn-sm" onClick={closeDrawer}>
                {dict.bagViewFull}
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
