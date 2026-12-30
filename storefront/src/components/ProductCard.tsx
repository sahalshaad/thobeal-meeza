"use client";

import Link from "next/link";
import { formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatStitchingTime, type ProductRecord } from "@/lib/catalog";
import { useWishlist } from "./WishlistProvider";
import { useCart } from "./CartProvider";

function cardBadgeText(p: ProductRecord, lang: Lang): string {
  if (!p.has_offer) return "";
  if (p.offer_discount_type === "percent" && p.offer_discount_value) {
    const val = Number.isInteger(p.offer_discount_value)
      ? String(p.offer_discount_value)
      : p.offer_discount_value.toFixed(1);
    return lang === "ar" ? `خصم ${val}%` : `-${val}%`;
  }
  if (p.discount_amount > 0) {
    return lang === "ar" ? `خصم ${formatQar(p.discount_amount, lang)}` : `-${formatQar(p.discount_amount, lang)}`;
  }
  return lang === "ar" ? "عرض" : "Offer";
}

export function ProductCard({ product, lang }: { product: ProductRecord; lang: Lang }) {
  const dict = getDict(lang);
  const { has, toggle } = useWishlist();
  const { addItem } = useCart();
  const displayName = lang === "ar" && product.name_ar.trim() ? product.name_ar.trim() : product.name;
  const href = `/${lang}/product/${encodeURIComponent(product.slug)}`;
  const key = product.id || product.slug;
  const wished = has(key);
  const showOffer = Boolean(
    product.has_offer && product.base_price !== null && product.price !== null && product.price < product.base_price
  );
  const sizes = product.sizes.length ? product.sizes : [dict.oneSize];
  const stitchingText = formatStitchingTime(product, lang);
  const photoCount = [...new Set([product.image_url, ...(product.gallery_urls || [])].filter(Boolean))].length;
  const hasRating = product.review_count > 0 && product.avg_rating !== null && product.avg_rating > 0;
  const priceLabel =
    product.price !== null && product.is_starting_price && !product.is_ready_piece
      ? `${dict.fromPrice} ${formatQar(product.price, lang)}`
      : formatQar(product.price, lang);

  const onWish = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggle({
      key,
      id: product.id,
      slug: product.slug,
      name: product.name,
      name_ar: product.name_ar,
      category: product.category,
      price: product.price,
      image_url: product.image_url,
      sizes: product.sizes,
      sold_out: product.sold_out,
    });
  };

  const onQuickAdd = (size: string) => {
    addItem(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        name_ar: product.name_ar,
        size,
        price: product.price,
        basePrice: product.base_price,
        imageUrl: product.image_url,
      },
      1,
      `${dict.bagAdded} · ${size}`,
      true
    );
  };

  return (
    <article className={`product-card lux-product-card dcard${product.sold_out ? " is-sold-out" : ""}`}>
      <div className="product-media lux-product-media dcard-media">
        <Link href={href} aria-label={displayName} className="dcard-img-link">
          {product.sold_out ? (
            <span className="product-badge product-badge--sold">{dict.soldOut}</span>
          ) : showOffer ? (
            <span className="product-badge product-badge--offer">{cardBadgeText(product, lang)}</span>
          ) : product.is_new_arrival ? (
            <span className="product-badge">{dict.badgeNew}</span>
          ) : null}

          {product.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.image_url}
              alt={displayName}
              width={420}
              height={560}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <div className="card-placeholder" role="img" aria-label={dict.photoComingSoon}>
              <span className="card-placeholder-rule" aria-hidden="true" />
              <p className="card-placeholder-text">{dict.photoComingSoon}</p>
            </div>
          )}

          {photoCount > 1 ? (
            <span className="dcard-photo-pill tabular" aria-label={`${photoCount} photos`}>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <rect x="3" y="5" width="14" height="14" rx="2" />
                <path d="M7 5V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" />
              </svg>
              <span>{photoCount}</span>
            </span>
          ) : null}
        </Link>

        <button
          type="button"
          className={`card-wish-overlay${wished ? " is-pop" : ""}`}
          aria-pressed={wished}
          aria-label={wished ? dict.removeWish : dict.addWish}
          onClick={onWish}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M12 20s-7.5-4.7-9.2-9.2C1.7 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.3 3.3 4.2 6.3C19.5 15.3 12 20 12 20z" />
          </svg>
        </button>

        {!product.sold_out && !product.isSample && product.is_ready_piece ? (
          <div className="card-quick-add" aria-label={dict.bagQuickAdd}>
            <p className="card-quick-label">{dict.bagQuickAdd}</p>
            <div className="card-quick-sizes">
              {sizes.slice(0, 5).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className="card-quick-btn"
                  onClick={() => onQuickAdd(sz)}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="dcard-body">
        <div className="dcard-top-meta">
          <span className="dcard-cat">{product.category}</span>
          {hasRating ? (
            <span className="dcard-rating tabular" aria-label={`${product.avg_rating!.toFixed(1)} out of 5 (${product.review_count})`}>
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" stroke="currentColor" strokeWidth="1" aria-hidden="true">
                <path d="M12 2.5l2.9 6.1 6.7.8-4.9 4.6 1.2 6.6L12 17.3 6.1 20.6l1.2-6.6-4.9-4.6 6.7-.8z" />
              </svg>
              <strong>{product.avg_rating!.toFixed(1)}</strong>
              <span className="dcard-rating-cnt">({product.review_count})</span>
            </span>
          ) : null}
        </div>

        <div className="dcard-title-row">
          <Link href={href} className="product-name dcard-title">
            {displayName}
          </Link>
        </div>

        <div className="dcard-foot">
          <p className="product-price dcard-price tabular" dir={product.price !== null ? "ltr" : undefined}>
            {showOffer ? (
              <>
                <s className="price-old">{formatQar(product.base_price, lang)}</s>{" "}
                <strong className="price-new">{priceLabel}</strong>
              </>
            ) : (
              priceLabel
            )}
          </p>

          <span className="dcard-type-pill">
            {product.is_ready_piece ? dict.readyPiece : stitchingText || dict.madeToOrder}
          </span>
        </div>

        {showOffer && product.moci_licence_no ? (
          <p className="card-offer-meta">
            {dict.mociLicence}: <span dir="ltr">{product.moci_licence_no}</span>
          </p>
        ) : null}
      </div>
    </article>
  );
}
