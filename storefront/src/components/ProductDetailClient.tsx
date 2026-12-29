"use client";

import React, { useMemo, useState } from "react";
import { SITE, formatQar, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime, type ProductRecord } from "@/lib/catalog";
import { createPublicSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { useWishlist } from "./WishlistProvider";

export function ProductDetailClient({
  product,
  sizeStock,
  lang,
}: {
  product: ProductRecord;
  sizeStock: Record<string, boolean>;
  lang: Lang;
}) {
  const dict = getDict(lang);
  const { has, toggle } = useWishlist();
  const displayName = lang === "ar" && product.name_ar.trim() ? product.name_ar.trim() : product.name;
  const desc = lang === "ar" ? product.description_ar || product.description_en : product.description_en || product.description_ar;
  const wishKey = product.id || product.slug;
  const wished = has(wishKey);
  const showOffer = Boolean(product.has_offer && product.base_price !== null && product.price !== null && product.price < product.base_price);
  const offerTitle = lang === "ar" ? product.offer_name_ar || product.offer_name_en : product.offer_name_en || product.offer_name_ar;
  const offerEndText = formatQatarDateTime(product.offer_ends_at, lang);

  const sizeOptions = product.sizes.length ? product.sizes : [dict.oneSize];
  const firstAvailable = sizeOptions.find((s) => !(s in sizeStock) || sizeStock[s]) || sizeOptions[0];
  const [selectedSize, setSelectedSize] = useState(firstAvailable);
  const [showOrder, setShowOrder] = useState(false);
  const [qty, setQty] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const productUrl = `${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}`;
  const waHref = useMemo(() => {
    const lines = [
      dict.waHeader,
      `${dict.waDress}: ${displayName}`,
      `${dict.waSize}: ${selectedSize}`,
      showOffer
        ? `${dict.waOfferPrice}: ${formatQar(product.price, lang)} (${dict.waOriginalPrice}: ${formatQar(product.base_price, lang)})`
        : `${dict.waPrice}: ${formatQar(product.price, lang)}`,
      showOffer && product.moci_licence_no ? `${dict.mociLicence}: ${product.moci_licence_no}` : "",
      `${dict.waLink}: ${productUrl}`,
    ].filter(Boolean);
    return whatsappUrl(lines.join("\n"));
  }, [dict, displayName, selectedSize, product.price, product.base_price, product.moci_licence_no, showOffer, lang, productUrl]);

  const submitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const db = createPublicSupabaseClient();
    if (!db) {
      window.open(waHref, "_blank", "noopener,noreferrer");
      return;
    }
    setSubmitting(true);
    setStatus(null);
    try {
      const { error } = await db.from("orders").insert({
        product: product.name,
        size: selectedSize,
        quantity: Math.max(1, Math.min(50, Math.round(Number(qty) || 1))),
        name: name.trim(),
        phone: phone.trim(),
        notes: notes.trim(),
      });
      if (error) setStatus({ text: dict.orderError, error: true });
      else {
        setStatus({ text: dict.orderSuccess });
        setName("");
        setPhone("");
        setNotes("");
        setQty(1);
      }
    } catch {
      setStatus({ text: dict.orderError, error: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pdp-grid">
      <div className="pdp-media">
        {product.sold_out ? (
          <span className="product-badge product-badge--sold">{dict.soldOut}</span>
        ) : showOffer ? (
          <span className="product-badge product-badge--offer">
            {product.offer_discount_type === "percent" && product.offer_discount_value
              ? `-${Number(product.offer_discount_value)}%`
              : `-${formatQar(product.discount_amount, lang)}`}
          </span>
        ) : (
          <span className="product-badge">{dict.badgeNew}</span>
        )}
        {product.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image_url} alt={displayName} width={720} height={960} decoding="async" />
        ) : (
          <div className="card-placeholder pdp-placeholder" role="img" aria-label={dict.photoComingSoon}>
            <span className="card-placeholder-rule" aria-hidden="true" />
            <p className="card-placeholder-text">{dict.photoComingSoon}</p>
          </div>
        )}
      </div>

      <div className="pdp-info">
        <p className="pdp-category">
          {product.category}
          {product.subcategory_name_en ? ` / ${lang === "ar" ? product.subcategory_name_ar || product.subcategory_name_en : product.subcategory_name_en}` : ""}
        </p>
        <h1 className="pdp-title">{displayName}</h1>

        <p className="pdp-price" dir={product.price !== null ? "ltr" : undefined}>
          {showOffer ? (
            <>
              <s className="price-old">{formatQar(product.base_price, lang)}</s>{" "}
              <strong className="price-new">{formatQar(product.price, lang)}</strong>
            </>
          ) : (
            formatQar(product.price, lang)
          )}
        </p>

        {showOffer ? (
          <div className="pdp-offer-box">
            {offerTitle ? <p className="pdp-offer-title">{offerTitle}</p> : null}
            {offerEndText ? (
              <p className="pdp-offer-meta">
                {dict.offerEnds}: <span dir="ltr">{offerEndText}</span> ({dict.qatarTime})
              </p>
            ) : null}
            {product.moci_licence_no ? (
              <p className="pdp-offer-meta">
                {dict.mociLicence}: <span dir="ltr">{product.moci_licence_no}</span>
              </p>
            ) : null}
          </div>
        ) : null}

        <p className={`pdp-stock${product.sold_out ? " is-sold-out" : ""}`}>
          {product.sold_out ? dict.soldOut : dict.availableInStore}
        </p>

        {desc ? <p className="pdp-desc">{desc}</p> : null}

        <div className="pdp-sizes">
          <p className="pdp-label">{dict.selectSize}</p>
          <div className="pdp-size-row" role="group" aria-label={dict.selectSize}>
            {sizeOptions.map((s) => {
              const outOfStock = product.sold_out || (s in sizeStock && !sizeStock[s]);
              const active = selectedSize === s;
              return (
                <button
                  key={s}
                  type="button"
                  className={`pdp-size-btn${active ? " is-active" : ""}`}
                  disabled={outOfStock}
                  aria-pressed={active}
                  onClick={() => setSelectedSize(s)}
                >
                  {s}
                  {outOfStock ? <span className="sr-only"> — {dict.sizeUnavailable}</span> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pdp-actions">
          <a href={waHref} target="_blank" rel="noopener noreferrer" className="btn-solid pdp-cta">
            {dict.enquireWhatsapp}
          </a>

          <button
            type="button"
            className="btn-outline"
            aria-pressed={wished}
            onClick={() =>
              toggle({
                key: wishKey,
                id: product.id,
                slug: product.slug,
                name: product.name,
                name_ar: product.name_ar,
                category: product.category,
                price: product.price,
                image_url: product.image_url,
                sizes: product.sizes,
                sold_out: product.sold_out,
              })
            }
          >
            {wished ? dict.removeWish : dict.addWish}
          </button>
        </div>

        {isSupabaseConfigured && !product.sold_out ? (
          <div className="pdp-order-block">
            <button
              type="button"
              className="btn-text"
              aria-expanded={showOrder}
              onClick={() => setShowOrder((v) => !v)}
            >
              {dict.orderRequestTitle}
            </button>

            {showOrder ? (
              <form className="pdp-order-form" onSubmit={submitOrder}>
                <p className="pdp-order-sub">{dict.orderRequestSub}</p>
                <div className="field-grid field-grid--2">
                  <div className="field">
                    <label htmlFor="pdp-name">{dict.yourName}</label>
                    <input id="pdp-name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="pdp-phone">{dict.yourPhone}</label>
                    <input id="pdp-phone" type="tel" dir="ltr" required maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                </div>
                <div className="field" style={{ marginTop: "0.75rem" }}>
                  <label htmlFor="pdp-qty">{dict.quantity}</label>
                  <input id="pdp-qty" type="number" min={1} max={50} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
                </div>
                <div className="field" style={{ marginTop: "0.75rem" }}>
                  <label htmlFor="pdp-notes">{dict.notes}</label>
                  <textarea id="pdp-notes" maxLength={500} placeholder={dict.notesPlaceholder} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div style={{ marginTop: "1rem" }}>
                  <button type="submit" className="btn-solid" disabled={submitting}>
                    {submitting ? dict.sendingOrder : dict.sendOrder}
                  </button>
                </div>
                {status ? (
                  <p className={`form-status${status.error ? " is-error" : ""}`} role="status">
                    {status.text}
                  </p>
                ) : null}
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
