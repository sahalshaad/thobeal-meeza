"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { SITE, formatQar, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime, type ProductRecord } from "@/lib/catalog";
import { useWishlist } from "./WishlistProvider";
import { useCart } from "./CartProvider";
import { SizeGuideModal } from "./SizeGuideModal";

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
  const router = useRouter();
  const { has, toggle } = useWishlist();
  const { addItem } = useCart();

  const displayName = lang === "ar" && product.name_ar.trim() ? product.name_ar.trim() : product.name;
  const desc = lang === "ar" ? product.description_ar || product.description_en : product.description_en || product.description_ar;
  const wishKey = product.id || product.slug;
  const wished = has(wishKey);
  const showOffer = Boolean(
    product.has_offer && product.base_price !== null && product.price !== null && product.price < product.base_price
  );
  const offerTitle = lang === "ar" ? product.offer_name_ar || product.offer_name_en : product.offer_name_en || product.offer_name_ar;
  const offerEndText = formatQatarDateTime(product.offer_ends_at, lang);

  const sizeOptions = product.sizes.length ? product.sizes : [dict.oneSize];
  const firstAvailable = sizeOptions.find((s) => !(s in sizeStock) || sizeStock[s]) || sizeOptions[0];
  const allOut = product.sold_out || sizeOptions.every((s) => s in sizeStock && !sizeStock[s]);

  const [selectedSize, setSelectedSize] = useState(firstAvailable);
  const [qty, setQty] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);

  const productUrl = `${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}`;
  const waEnquiryHref = useMemo(() => {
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

  const handleAddToBag = (openDrawer = true) => {
    if (allOut || product.isSample) return;
    addItem(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        name_ar: product.name_ar,
        size: selectedSize,
        price: product.price,
        basePrice: product.base_price,
        imageUrl: product.image_url,
      },
      qty,
      `${dict.bagAdded} · ${selectedSize}`,
      openDrawer
    );
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1800);
  };

  const handleOrderViaWhatsApp = () => {
    if (allOut || product.isSample) {
      window.open(waEnquiryHref, "_blank", "noopener,noreferrer");
      return;
    }
    handleAddToBag(false);
    router.push(`/${lang}/checkout?channel=whatsapp`);
  };

  return (
    <>
      <div className="pdp-grid">
        <div className="pdp-media">
          {product.sold_out ? (
            <span className="product-badge product-badge--sold">{dict.soldOut}</span>
          ) : showOffer ? (
            <span className="product-badge product-badge--offer">
              {product.offer_discount_type === "percent" && product.offer_discount_value
                ? lang === "ar"
                  ? `خصم ${Number(product.offer_discount_value)}%`
                  : `-${Number(product.offer_discount_value)}%`
                : `-${formatQar(product.discount_amount, lang)}`}
            </span>
          ) : product.is_new_arrival ? (
            <span className="product-badge">{dict.badgeNew}</span>
          ) : null}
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
            {product.subcategory_name_en
              ? ` / ${lang === "ar" ? product.subcategory_name_ar || product.subcategory_name_en : product.subcategory_name_en}`
              : ""}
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

          <p className={`pdp-stock${allOut ? " is-sold-out" : ""}`}>
            {allOut ? dict.soldOut : dict.availableInStore}
          </p>

          {desc ? <p className="pdp-desc">{desc}</p> : null}

          <div className="pdp-sizes">
            <div className="pdp-size-head">
              <p className="pdp-label" style={{ margin: 0 }}>
                {dict.selectSize}
              </p>
              <button type="button" className="btn-text" onClick={() => setSizeGuideOpen(true)}>
                {dict.sizeGuide}
              </button>
            </div>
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

            {!allOut && !product.isSample ? (
              <div className="pdp-qty-row">
                <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>{dict.quantity}</span>
                <div className="qty-stepper">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={qty <= 1}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <span>{qty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={qty >= 20}
                    onClick={() => setQty((q) => Math.min(20, q + 1))}
                  >
                    +
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="pdp-actions" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.65rem" }}>
            {!product.isSample ? (
              <button
                type="button"
                className="btn-solid btn-block"
                disabled={allOut}
                onClick={() => handleAddToBag(true)}
              >
                {allOut ? dict.soldOut : justAdded ? `✓ ${dict.bagAdded}` : dict.bagAdd}
              </button>
            ) : null}

            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.65rem" }}>
              <button type="button" className="btn-whatsapp" onClick={handleOrderViaWhatsApp}>
                {allOut || product.isSample ? dict.enquireWhatsapp : dict.bagOrderWa}
              </button>

              <button
                type="button"
                className="btn-outline"
                aria-pressed={wished}
                aria-label={wished ? dict.removeWish : dict.addWish}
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
                <svg viewBox="0 0 24 24" width="18" height="18" fill={wished ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M12 20s-7.5-4.7-9.2-9.2C1.7 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.3 3.3 4.2 6.3C19.5 15.3 12 20 12 20z" />
                </svg>
              </button>
            </div>
          </div>

          <div className="pdp-trust-box">
            <div className="pdp-trust-row">
              <span aria-hidden="true">◈</span>
              <span>
                <strong>{dict.trustPickupTitle}</strong> — {dict.trustPickupSub}
              </span>
            </div>
            <div className="pdp-trust-row">
              <span aria-hidden="true">◈</span>
              <span>
                <strong>{dict.trustCodTitle}</strong> — {dict.trustCodSub}
              </span>
            </div>
            <div className="pdp-trust-row">
              <span aria-hidden="true">◈</span>
              <span>
                <strong>{dict.trustCraftTitle}</strong> — {dict.trustCraftSub}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile sticky Add to Bag bar */}
      {!allOut && !product.isSample ? (
        <div className="pdp-sticky-bar">
          <div className="pdp-sticky-meta">
            <p className="pdp-sticky-name">{displayName}</p>
            <p className="pdp-sticky-price" dir={product.price !== null ? "ltr" : undefined}>
              {formatQar(product.price, lang)} · {selectedSize}
            </p>
          </div>
          <button type="button" className="btn-solid btn-sm" onClick={() => handleAddToBag(true)}>
            {justAdded ? `✓ ${dict.bagAdded}` : dict.bagAdd}
          </button>
        </div>
      ) : null}

      <SizeGuideModal lang={lang} open={sizeGuideOpen} onClose={() => setSizeGuideOpen(false)} />
    </>
  );
}
