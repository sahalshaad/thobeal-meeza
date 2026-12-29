import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatQar, isLang, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { formatQatarDateTime, loadCatalog } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ProductCard } from "@/components/ProductCard";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/offers",
    title: lang === "ar" ? "العروض الحالية | الثوب الميزع" : "Current Offers | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "استعرضي جميع العروض المرخّصة الحالية من الثوب الميزع في العزيزية، قطر مع أرقام التراخيص وتواريخ الانتهاء بتوقيت قطر."
        : "Browse current licensed offers from Thobe Al-Meeza in Al Aziziya, Qatar with MOCI licence numbers and Qatar-time end dates.",
  });
}

export default async function OffersPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  const snapshot = await loadCatalog();
  const { activeOffers, products, categories } = snapshot;

  const matchingForOffer = (offer: (typeof activeOffers)[number]) => {
    if (offer.scope_type === "products") {
      const set = new Set(offer.product_ids || []);
      return products.filter((p) => set.has(p.id));
    }
    if (offer.scope_type === "subcategory") {
      return products.filter((p) => p.subcategory_id && p.subcategory_id === offer.scope_category_id);
    }
    return products.filter((p) => p.category_id && p.category_id === offer.scope_category_id);
  };

  return (
    <PageShell lang={lang} categories={categories}>
      <section className="section page-section">
        <div className="container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navOffers}</span></span>
          </nav>

          <header className="page-head">
            <h1 className="page-title">{dict.offersTitle}</h1>
            <p className="page-lead">{dict.offersSub}</p>
          </header>

          {!activeOffers.length ? (
            <div className="empty-panel">
              <p className="empty-state">{dict.noActiveOffers}</p>
              <div className="center-action" style={{ gap: "0.75rem", flexWrap: "wrap", marginTop: "1.25rem" }}>
                <Link href={`/${lang}/shop`} className="btn-solid">{dict.browseAll}</Link>
                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="btn-outline">
                  {dict.messageWhatsapp}
                </a>
              </div>
            </div>
          ) : (
            <div className="offers-stack">
              {activeOffers.map((offer) => {
                const title =
                  (lang === "ar" ? offer.banner_title_ar || offer.name_ar : offer.banner_title_en || offer.name_en) ||
                  offer.name_en;
                const sub = lang === "ar" ? offer.banner_sub_ar || offer.banner_sub_en : offer.banner_sub_en || offer.banner_sub_ar;
                const discText =
                  offer.discount_type === "percent"
                    ? lang === "ar" ? `خصم ${offer.discount_value}%` : `${offer.discount_value}% off`
                    : lang === "ar" ? `خصم ${formatQar(offer.discount_value, lang)}` : `${formatQar(offer.discount_value, lang)} off`;
                const items = matchingForOffer(offer);

                return (
                  <article key={offer.id} className="offer-section-card">
                    <div className="offer-tile">
                      <div className="offer-copy">
                        <span className="offer-pill-badge">{discText}</span>
                        <h2 className="offer-title">{title}</h2>
                        {sub ? <p className="offer-sub">{sub}</p> : null}
                        <p className="offer-meta-line">
                          {dict.offerEnds}: <span dir="ltr">{formatQatarDateTime(offer.ends_at, lang)}</span> ({dict.qatarTime})
                          <br />
                          {dict.mociLicence}: <strong dir="ltr">{offer.moci_licence_no}</strong>
                        </p>
                      </div>
                      {offer.banner_image_url ? (
                        <div className="offer-media">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={offer.banner_image_url} alt={title} loading="lazy" />
                        </div>
                      ) : null}
                    </div>

                    {items.length > 0 ? (
                      <div className="product-grid" style={{ marginTop: "1.5rem" }}>
                        {items.map((p) => (
                          <ProductCard key={p.id} product={p} lang={lang} />
                        ))}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </PageShell>
  );
}
