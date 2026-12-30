"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SITE, formatQar, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatStitchingTime, type ProductRecord } from "@/lib/catalog";
import { useCart } from "./CartProvider";
import { SizeGuideModal } from "./SizeGuideModal";

export function SpotlightProduct({
  lang,
  product,
  sizeStock,
}: {
  lang: Lang;
  product: ProductRecord;
  sizeStock: Record<string, boolean>;
}) {
  const dict = getDict(lang);
  const router = useRouter();
  const { addItem } = useCart();

  const extraPhotos = (product.gallery_urls || []).filter((u) => u && u !== product.image_url);
  const gallery = [
    product.image_url || "/img/hero-mobile.webp",
    ...(extraPhotos.length ? extraPhotos.slice(0, 2) : ["/img/detail-embroidery.webp", "/img/detail-silk.webp"]),
  ];
  const [activeImg, setActiveImg] = useState(0);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);

  const sizes = product.sizes.length ? product.sizes : [dict.oneSize];
  const firstInStock = sizes.find((s) => !(s in sizeStock) || sizeStock[s]) || sizes[0];
  const [selectedSize, setSelectedSize] = useState(firstInStock);
  const [qty, setQty] = useState(1);
  const [qtyPulse, setQtyPulse] = useState(0);
  const [justAdded, setJustAdded] = useState(false);

  const isCustomDesign = !product.is_ready_piece;
  const stitchingText = formatStitchingTime(product, lang);
  const allOut = product.sold_out || (product.is_ready_piece && sizes.every((s) => s in sizeStock && !sizeStock[s]));
  const displayName = lang === "ar" && product.name_ar.trim() ? product.name_ar.trim() : product.name;
  const showOffer = Boolean(
    product.has_offer && product.base_price !== null && product.price !== null && product.price < product.base_price
  );
  const priceText =
    product.price !== null && product.is_starting_price && isCustomDesign
      ? `${dict.fromPrice} ${formatQar(product.price, lang)}`
      : formatQar(product.price, lang);
  const arrowChar = lang === "ar" ? "←" : "→";
  const waHref = whatsappUrl(
    [
      dict.waHeader,
      `${dict.waDress}: ${displayName}`,
      `${isCustomDesign ? dict.waStartingPrice : dict.waPrice}: ${priceText}`,
      stitchingText ? `${dict.waStitchingTime}: ${stitchingText}` : "",
      `${dict.waLink}: ${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}`,
    ]
      .filter(Boolean)
      .join("\n")
  );

  const add = (openDrawer: boolean) => {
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
        imageUrl: product.image_url || gallery[0],
      },
      qty,
      `${dict.bagAdded} · ${selectedSize}`,
      openDrawer
    );
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1800);
  };

  const handleBuyNow = () => {
    if (product.isSample) {
      router.push(`/${lang}/shop`);
      return;
    }
    if (allOut) return;
    add(false);
    router.push(`/${lang}/checkout`);
  };

  const bumpQty = (delta: number) => {
    setQty((q) => {
      const next = Math.max(1, Math.min(20, q + delta));
      if (next !== q) setQtyPulse((k) => k + 1);
      return next;
    });
  };

  return (
    <section className="lux-section">
      <div className="container">
        <div className="lux-center-head">
          <p className="lux-label">{dict.newCollectionLabel}</p>
          <h2 className="lux-heading">{dict.spotlightHeading}</h2>
        </div>

        <div className="lux-spotlight-grid">
          {/* Main image */}
          <div className="lux-spotlight-main">
            {gallery.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${src}-${i}`}
                src={src}
                alt={displayName}
                className={`lux-spotlight-img${i === activeImg ? " is-active" : ""}`}
                loading="lazy"
                decoding="async"
              />
            ))}
          </div>

          {/* Two detail thumbnails */}
          <div className="lux-spotlight-thumbs" role="tablist" aria-label={displayName}>
            {gallery.map((src, i) => (
              <button
                key={`sp-thumb-${i}`}
                type="button"
                role="tab"
                aria-selected={i === activeImg}
                aria-label={`${displayName} view ${i + 1}`}
                className={`lux-spotlight-thumb${i === activeImg ? " is-active" : ""}`}
                onClick={() => setActiveImg(i)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" loading="lazy" />
              </button>
            ))}
          </div>

          {/* Interactive controls */}
          <div className="lux-spotlight-info">
            <p className="lux-label" style={{ marginBottom: "0.35rem" }}>
              {product.category}
            </p>
            <h3 className="lux-spotlight-title">
              <Link href={`/${lang}/product/${encodeURIComponent(product.slug)}`}>
                {displayName}
              </Link>
            </h3>
            <p className="lux-spotlight-price tabular" dir={product.price !== null ? "ltr" : undefined}>
              {showOffer ? (
                <>
                  <s className="price-old">{formatQar(product.base_price, lang)}</s>{" "}
                  <strong className="price-new">{priceText}</strong>
                </>
              ) : (
                priceText
              )}
            </p>
            {stitchingText ? (
              <p className="lux-meta-label" style={{ marginTop: "-0.9rem", marginBottom: "1.1rem" }}>
                {dict.stitchingTimeLabel}: <strong>{stitchingText}</strong>
              </p>
            ) : null}

            {isCustomDesign ? (
              <div className="lux-spotlight-actions">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lux-pill-btn lux-pill-btn--solid-grow"
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <span>{dict.enquireWhatsapp}</span>
                  <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
                </a>
                <Link
                  href={`/${lang}/product/${encodeURIComponent(product.slug)}`}
                  className="lux-pill-outline"
                >
                  <span>{dict.productDetailsTitle}</span>
                  <span aria-hidden="true">{arrowChar}</span>
                </Link>
              </div>
            ) : (
              <>
                <div className="lux-spotlight-sizes">
                  <div className="pdp-size-head">
                    <span className="lux-meta-label">
                      {dict.sizeLabel}: <strong>{selectedSize}</strong>
                    </span>
                    <button type="button" className="btn-text" onClick={() => setSizeGuideOpen(true)}>
                      {dict.sizeGuide}
                    </button>
                  </div>
                  <div className="lux-size-row" role="group" aria-label={dict.selectSize}>
                    {sizes.map((sz) => {
                      const oos = product.sold_out || (sz in sizeStock && !sizeStock[sz]);
                      const active = selectedSize === sz;
                      return (
                        <button
                          key={sz}
                          type="button"
                          disabled={oos}
                          aria-pressed={active}
                          className={`lux-size-pill${active ? " is-active" : ""}`}
                          onClick={() => setSelectedSize(sz)}
                        >
                          {sz}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lux-spotlight-actions">
                  <div className="lux-buy-row">
                    <div className="qty-stepper lux-qty-pill" aria-label={dict.quantity}>
                      <button type="button" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => bumpQty(-1)}>
                        −
                      </button>
                      <span key={qtyPulse} className="lux-qty-num">
                        {qty}
                      </span>
                      <button type="button" aria-label="Increase quantity" disabled={qty >= 20} onClick={() => bumpQty(1)}>
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      className={`lux-pill-btn lux-pill-btn--solid-grow${justAdded ? " is-confirmed" : ""}`}
                      disabled={allOut || product.isSample}
                      onClick={() => add(true)}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        {justAdded ? (
                          <polyline points="20 6 9 17 4 12" />
                        ) : (
                          <>
                            <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                            <line x1="3" y1="6" x2="21" y2="6" />
                            <path d="M16 10a4 4 0 0 1-8 0" />
                          </>
                        )}
                      </svg>
                      <span>{allOut ? dict.soldOut : justAdded ? dict.bagAdded : dict.bagAdd}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="lux-pill-outline"
                    disabled={allOut && !product.isSample}
                    onClick={handleBuyNow}
                  >
                    <span>{dict.buyItNow}</span>
                    <span aria-hidden="true">{arrowChar}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <SizeGuideModal lang={lang} open={sizeGuideOpen} onClose={() => setSizeGuideOpen(false)} />
    </section>
  );
}
