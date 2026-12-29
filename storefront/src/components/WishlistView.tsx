"use client";

import Link from "next/link";
import { formatQar, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { useWishlist } from "./WishlistProvider";

export function WishlistView({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const { items, remove, hydrated } = useWishlist();

  if (!hydrated) {
    return <p className="empty-state">{lang === "ar" ? "جارٍ التحميل…" : "Loading saved items…"}</p>;
  }

  if (!items.length) {
    return (
      <div className="empty-panel">
        <p className="empty-state">{dict.wishlistEmpty}</p>
        <div className="center-action" style={{ marginTop: "1.25rem" }}>
          <Link href={`/${lang}/shop`} className="btn-solid">
            {dict.browseAll}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="product-grid">
      {items.map((w) => {
        const displayName = lang === "ar" && w.name_ar?.trim() ? w.name_ar.trim() : w.name;
        const href = w.slug ? `/${lang}/product/${encodeURIComponent(w.slug)}` : `/${lang}/shop`;
        const waText = `${dict.waHeader}\n${dict.waDress}: ${displayName}\n${dict.waPrice}: ${formatQar(w.price, lang)}`;
        return (
          <article key={w.key} className={`product-card${w.sold_out ? " is-sold-out" : ""}`}>
            <Link href={href} className="product-media">
              {w.sold_out ? (
                <span className="product-badge product-badge--sold">{dict.soldOut}</span>
              ) : (
                <span className="product-badge">{dict.badgeNew}</span>
              )}
              {w.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={w.image_url} alt={displayName} width={420} height={560} loading="lazy" />
              ) : (
                <div className="card-placeholder" role="img" aria-label={dict.photoComingSoon}>
                  <span className="card-placeholder-rule" aria-hidden="true" />
                  <p className="card-placeholder-text">{dict.photoComingSoon}</p>
                </div>
              )}
            </Link>
            <div className="product-info">
              <Link href={href} className="product-name">
                {displayName}
              </Link>
              <p className="product-price" dir={w.price !== null ? "ltr" : undefined} style={{ marginTop: "0.3rem" }}>
                {formatQar(w.price, lang)}
              </p>
              <div className="wish-card-actions">
                <a href={whatsappUrl(waText)} target="_blank" rel="noopener noreferrer" className="btn-text">
                  {dict.whatsapp}
                </a>
                <button type="button" className="btn-text" onClick={() => remove(w.key)}>
                  {dict.wishlistRemove}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
