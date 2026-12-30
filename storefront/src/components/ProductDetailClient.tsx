"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SITE, formatQar, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime, formatStitchingTime, type FabricOption, type ProductRecord } from "@/lib/catalog";
import { useWishlist } from "./WishlistProvider";
import { useCart } from "./CartProvider";
import { SizeGuideModal } from "./SizeGuideModal";
import { StarRow } from "./CustomerReviews";

export function ProductDetailClient({
  product,
  sizeStock,
  lang,
  fabrics = [],
}: {
  product: ProductRecord;
  sizeStock: Record<string, boolean>;
  lang: Lang;
  fabrics?: FabricOption[];
}) {
  const dict = getDict(lang);
  const isAr = lang === "ar";
  const router = useRouter();
  const { has, toggle } = useWishlist();
  const { addItem } = useCart();

  const displayName = isAr && product.name_ar.trim() ? product.name_ar.trim() : product.name;
  const desc = isAr ? product.description_ar || product.description_en : product.description_en || product.description_ar;
  const wishKey = product.id || product.slug;
  const wished = has(wishKey);
  const showOffer = Boolean(
    product.has_offer && product.base_price !== null && product.price !== null && product.price < product.base_price
  );
  const offerTitle = isAr ? product.offer_name_ar || product.offer_name_en : product.offer_name_en || product.offer_name_ar;
  const offerEndText = formatQatarDateTime(product.offer_ends_at, lang);
  const stitchingText = formatStitchingTime(product, lang);
  const isCustomDesign = !product.is_ready_piece;
  const hasRating = product.review_count > 0 && product.avg_rating !== null && product.avg_rating > 0;
  const priceText =
    product.price !== null && product.is_starting_price && isCustomDesign
      ? `${dict.fromPrice} ${formatQar(product.price, lang)}`
      : formatQar(product.price, lang);

  const photos = useMemo(() => {
    const list = [product.image_url, ...(product.gallery_urls || [])].filter(Boolean);
    return [...new Set(list)];
  }, [product.image_url, product.gallery_urls]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const activePhoto = photos[activePhotoIdx] || photos[0] || "";

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
      if (e.key === "ArrowRight" && photos.length > 1) setActivePhotoIdx((i) => (i + 1) % photos.length);
      if (e.key === "ArrowLeft" && photos.length > 1) setActivePhotoIdx((i) => (i - 1 + photos.length) % photos.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen, photos.length]);

  const sizeOptions = product.sizes.length ? product.sizes : [dict.oneSize];
  const firstAvailable = sizeOptions.find((s) => !(s in sizeStock) || sizeStock[s]) || sizeOptions[0];
  const allOut = product.sold_out || (product.is_ready_piece && sizeOptions.every((s) => s in sizeStock && !sizeStock[s]));

  const [selectedSize, setSelectedSize] = useState(firstAvailable);
  const [fabricChoice, setFabricChoice] = useState<"own" | "shop">("own");
  const [selectedFabricId, setSelectedFabricId] = useState("");
  const [qty, setQty] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);

  const availableFabrics = useMemo(() => fabrics.filter((f) => f.available), [fabrics]);
  const chosenFabric = useMemo(
    () => (fabricChoice === "shop" ? availableFabrics.find((f) => f.id === selectedFabricId) || null : null),
    [fabricChoice, availableFabrics, selectedFabricId]
  );

  const productUrl = `${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}`;
  const waEnquiryHref = useMemo(() => {
    const fabricLabel =
      fabricChoice === "own"
        ? dict.bringOwnFabric
        : chosenFabric
        ? `${isAr ? chosenFabric.name_ar || chosenFabric.name_en : chosenFabric.name_en}`
        : dict.shopFabricOption;
    const lines = [
      dict.waHeader,
      `${dict.waDress}: ${displayName}`,
      isCustomDesign ? `${dict.waFabric}: ${fabricLabel}` : `${dict.waSize}: ${selectedSize}`,
      showOffer
        ? `${dict.waOfferPrice}: ${priceText} (${dict.waOriginalPrice}: ${formatQar(product.base_price, lang)})`
        : `${isCustomDesign ? dict.waStartingPrice : dict.waPrice}: ${priceText}`,
      stitchingText ? `${dict.waStitchingTime}: ${stitchingText}` : "",
      showOffer && product.moci_licence_no ? `${dict.mociLicence}: ${product.moci_licence_no}` : "",
      `${dict.waLink}: ${productUrl}`,
    ].filter(Boolean);
    return whatsappUrl(lines.join("\n"));
  }, [
    dict,
    isAr,
    displayName,
    fabricChoice,
    chosenFabric,
    isCustomDesign,
    selectedSize,
    priceText,
    product.base_price,
    product.moci_licence_no,
    showOffer,
    stitchingText,
    lang,
    productUrl,
  ]);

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

  const prevPhoto = () => setActivePhotoIdx((i) => (i - 1 + photos.length) % photos.length);
  const nextPhoto = () => setActivePhotoIdx((i) => (i + 1) % photos.length);

  return (
    <>
      <div className="pdp-grid pdp-lux-grid">
        {/* Interactive Multi-Image Gallery */}
        <div className="pdp-gal">
          <div className="pdp-media pdp-gal-stage">
            {product.sold_out ? (
              <span className="product-badge product-badge--sold">{dict.soldOut}</span>
            ) : showOffer ? (
              <span className="product-badge product-badge--offer">
                {product.offer_discount_type === "percent" && product.offer_discount_value
                  ? isAr
                    ? `خصم ${Number(product.offer_discount_value)}%`
                    : `-${Number(product.offer_discount_value)}%`
                  : `-${formatQar(product.discount_amount, lang)}`}
              </span>
            ) : product.is_new_arrival ? (
              <span className="product-badge">{dict.badgeNew}</span>
            ) : null}

            {activePhoto ? (
              <button
                type="button"
                className="pdp-gal-zoom-btn"
                onClick={() => setLightboxOpen(true)}
                aria-label={isAr ? "تكبير الصورة" : "Zoom image"}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={activePhoto} alt={displayName} width={720} height={960} decoding="async" />
              </button>
            ) : (
              <div className="card-placeholder pdp-placeholder" role="img" aria-label={dict.photoComingSoon}>
                <span className="card-placeholder-rule" aria-hidden="true" />
                <p className="card-placeholder-text">{dict.photoComingSoon}</p>
              </div>
            )}

            {photos.length > 1 ? (
              <>
                <button
                  type="button"
                  className="pdp-gal-arrow pdp-gal-arrow--prev"
                  onClick={prevPhoto}
                  aria-label={isAr ? "الصورة السابقة" : "Previous photo"}
                >
                  {isAr ? "→" : "←"}
                </button>
                <button
                  type="button"
                  className="pdp-gal-arrow pdp-gal-arrow--next"
                  onClick={nextPhoto}
                  aria-label={isAr ? "الصورة التالية" : "Next photo"}
                >
                  {isAr ? "←" : "→"}
                </button>
                <span className="pdp-gal-counter tabular">
                  {activePhotoIdx + 1} / {photos.length}
                </span>
              </>
            ) : null}
          </div>

          {photos.length > 1 ? (
            <div className="pdp-gal-thumbs" role="tablist" aria-label={displayName}>
              {photos.map((src, idx) => (
                <button
                  key={`${src}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === activePhotoIdx}
                  aria-label={`${dict.galleryView} ${idx + 1}`}
                  className={`pdp-gal-thumb${idx === activePhotoIdx ? " is-active" : ""}`}
                  onClick={() => setActivePhotoIdx(idx)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Right Info Column */}
        <div className="pdp-info pdp-lux-info">
          <div className="pdp-top-meta">
            <p className="pdp-category" style={{ margin: 0 }}>
              {product.category}
              {product.subcategory_name_en
                ? ` / ${isAr ? product.subcategory_name_ar || product.subcategory_name_en : product.subcategory_name_en}`
                : ""}
            </p>
            {hasRating ? (
              <a href="#customer-reviews" className="pdp-rating-link tabular">
                <StarRow rating={product.avg_rating!} size={13} />
                <strong>{product.avg_rating!.toFixed(1)}</strong>
                <span>({product.review_count})</span>
              </a>
            ) : (
              <a href="#customer-reviews" className="pdp-rating-empty">
                {isAr ? "أضيفي تقييمك" : "Write a review"}
              </a>
            )}
          </div>

          <h1 className="pdp-title pdp-lux-title">{displayName}</h1>

          <p className="pdp-price pdp-lux-price" dir={product.price !== null ? "ltr" : undefined}>
            {showOffer ? (
              <>
                <s className="price-old">{formatQar(product.base_price, lang)}</s>{" "}
                <strong className="price-new">{priceText}</strong>
              </>
            ) : (
              priceText
            )}
          </p>

          {/* Compact Tailoring Spec Tiles */}
          <div className="pdp-specs-grid">
            <div className="pdp-spec-tile">
              <span className="pdp-spec-k">{isCustomDesign ? dict.waStartingPrice : dict.waPrice}</span>
              <strong className="pdp-spec-v tabular" dir={product.price !== null ? "ltr" : undefined}>{priceText}</strong>
            </div>
            <div className="pdp-spec-tile">
              <span className="pdp-spec-k">{dict.stitchingTimeLabel}</span>
              <strong className="pdp-spec-v">
                {stitchingText || (isAr ? "حسب التفاصيل" : "Confirmed on WhatsApp")}
              </strong>
            </div>
            <div className="pdp-spec-tile">
              <span className="pdp-spec-k">{dict.fabricChoiceLabel}</span>
              <strong className="pdp-spec-v">{isAr ? "قماشك أو قماشنا" : "Your fabric or ours"}</strong>
            </div>
          </div>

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

          {desc ? <p className="pdp-desc pdp-lux-desc">{desc}</p> : null}

          {isCustomDesign ? (
            <div className="pdp-sizes">
              <div className="pdp-size-head">
                <p className="pdp-label" style={{ margin: 0 }}>
                  {dict.fabricChoiceLabel}
                </p>
                <Link href={`/${lang}/fabrics`} className="btn-text">
                  {dict.viewFabrics}
                </Link>
              </div>
              <div className="lux-filter-pills" role="group" aria-label={dict.fabricChoiceLabel}>
                <button
                  type="button"
                  className={`lux-tab-pill${fabricChoice === "own" ? " is-active" : ""}`}
                  aria-pressed={fabricChoice === "own"}
                  onClick={() => setFabricChoice("own")}
                >
                  {dict.bringOwnFabric}
                </button>
                <button
                  type="button"
                  className={`lux-tab-pill${fabricChoice === "shop" ? " is-active" : ""}`}
                  aria-pressed={fabricChoice === "shop"}
                  onClick={() => setFabricChoice("shop")}
                >
                  {dict.shopFabricOption}
                </button>
              </div>
              {fabricChoice === "shop" && availableFabrics.length > 0 ? (
                <div className="ct-field" style={{ marginTop: "0.75rem" }}>
                  <label className="sr-only" htmlFor="pdp-fabric-select">{dict.chooseFabric}</label>
                  <select
                    id="pdp-fabric-select"
                    value={selectedFabricId}
                    onChange={(e) => setSelectedFabricId(e.target.value)}
                  >
                    <option value="">{dict.chooseFabric}</option>
                    {availableFabrics.map((f) => {
                      const label = isAr ? f.name_ar || f.name_en : f.name_en;
                      const price = f.price_per_meter_qar !== null ? ` — ${formatQar(f.price_per_meter_qar, lang)} ${dict.perMeter}` : "";
                      return (
                        <option key={f.id} value={f.id}>
                          {label}{price}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : null}
            </div>
          ) : (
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
                    <button type="button" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
                    <span>{qty}</span>
                    <button type="button" aria-label="Increase quantity" disabled={qty >= 20} onClick={() => setQty((q) => Math.min(20, q + 1))}>+</button>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <div className="pdp-actions" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.65rem" }}>
            {isCustomDesign ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.65rem" }}>
                  <a
                    href={waEnquiryHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lux-pill-btn lux-pill-btn--solid-grow"
                    style={{ width: "100%", justifyContent: "center", minHeight: 50 }}
                  >
                    <span>{dict.enquireWhatsapp}</span>
                    <span className="lux-pill-arrow" aria-hidden="true">{isAr ? "←" : "→"}</span>
                  </a>
                  <button
                    type="button"
                    className="pdp-wish-circle"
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
                <Link
                  href={`/${lang}/book-appointment?design=${encodeURIComponent(product.slug)}`}
                  className="lux-pill-outline"
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <span>{isAr ? "حجز موعد مقاسات لهذا التصميم" : "Book Measurements for This Design"}</span>
                  <span aria-hidden="true">{isAr ? "←" : "→"}</span>
                </Link>
              </>
            ) : (
              <>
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
                    className="pdp-wish-circle"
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
              </>
            )}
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

      {/* Lightbox Modal for full-size gallery inspection */}
      {lightboxOpen && activePhoto ? (
        <div
          className="pdp-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={displayName}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <button
            type="button"
            className="pdp-lightbox-close"
            onClick={() => setLightboxOpen(false)}
            aria-label={dict.close}
          >
            &times;
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={activePhoto} alt={displayName} className="pdp-lightbox-img" />
          {photos.length > 1 ? (
            <div className="pdp-lightbox-nav">
              <button type="button" onClick={prevPhoto} aria-label={isAr ? "السابق" : "Previous"}>
                {isAr ? "→" : "←"}
              </button>
              <span className="tabular">{activePhotoIdx + 1} / {photos.length}</span>
              <button type="button" onClick={nextPhoto} aria-label={isAr ? "التالي" : "Next"}>
                {isAr ? "←" : "→"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Mobile sticky CTA bar */}
      {isCustomDesign ? (
        <div className="pdp-sticky-bar">
          <div className="pdp-sticky-meta">
            <p className="pdp-sticky-name">{displayName}</p>
            <p className="pdp-sticky-price" dir={product.price !== null ? "ltr" : undefined}>
              {priceText}{stitchingText ? ` · ${stitchingText}` : ""}
            </p>
          </div>
          <a href={waEnquiryHref} target="_blank" rel="noopener noreferrer" className="btn-solid btn-sm">
            {dict.enquireWhatsapp}
          </a>
        </div>
      ) : !allOut && !product.isSample ? (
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
