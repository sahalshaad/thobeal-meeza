import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatQar, isLang, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadCatalog, loadFabricOptions } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/fabrics",
    title: lang === "ar" ? "خيارات الأقمشة | الثوب الميزع" : "Fabric Options | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "أحضري قماشك الخاص للتفصيل أو استعرضي الأقمشة المتوفرة في دار الثوب الميزع، العزيزية، قطر."
        : "Bring your own fabric or choose from curated fabrics at Thobe Al-Meeza tailoring atelier in Al Aziziya, Qatar.",
  });
}

const CAT_LABELS: Record<string, { en: string; ar: string }> = {
  silk: { en: "Silk", ar: "حرير" },
  crepe: { en: "Crepe", ar: "كريب" },
  linen: { en: "Linen", ar: "كتان" },
  chiffon: { en: "Chiffon", ar: "شيفون" },
  cotton: { en: "Cotton", ar: "قطن" },
  lace: { en: "Lace", ar: "دانتيل" },
  embroidered: { en: "Embroidered", ar: "مطرز" },
  other: { en: "Other", ar: "أخرى" },
};

export default async function FabricsPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const arrowChar = lang === "ar" ? "←" : "→";

  const [{ categories }, fabrics] = await Promise.all([loadCatalog(), loadFabricOptions()]);

  return (
    <PageShell lang={lang} categories={categories}>
      <section className="section page-section">
        <div className="container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navFabrics}</span></span>
          </nav>

          <header className="page-head">
            <p className="page-eyebrow">{dict.atelierLabel}</p>
            <h1 className="page-title">{dict.fabricsTitle}</h1>
            <p className="page-lead">{dict.fabricsSub}</p>
          </header>

          {/* Bring your own fabric card using existing luxury stone surface */}
          <div
            className="ecom-card"
            style={{
              background: "var(--lux-surface, #f5f5f3)",
              borderRadius: "var(--radius-lux-card, 18px)",
              marginBottom: "2.5rem",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1.25rem",
            }}
          >
            <div style={{ maxWidth: "56ch" }}>
              <h2 style={{ margin: "0 0 0.45rem", fontSize: "1.15rem", fontWeight: 500 }}>{dict.ownFabricBannerTitle}</h2>
              <p style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.65, color: "var(--ink-muted)" }}>{dict.ownFabricBannerSub}</p>
            </div>
            <a
              href={whatsappUrl(`${dict.waHeader}\n${dict.bringOwnFabric}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="lux-pill-btn lux-pill-btn--sm"
            >
              <span>{dict.messageWhatsapp}</span>
              <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
            </a>
          </div>

          <h2 className="section-heading">{dict.shopFabricsHeading}</h2>

          {!fabrics.length ? (
            <div className="empty-panel">
              <p className="empty-state">{dict.noFabricsYet}</p>
              <div className="center-action" style={{ gap: "0.75rem", flexWrap: "wrap", marginTop: "1.25rem" }}>
                <Link href={`/${lang}/shop`} className="btn-solid">{dict.browseAll}</Link>
                <a href={whatsappUrl(`${dict.waHeader}\n${dict.waFabricEnquiry}`)} target="_blank" rel="noopener noreferrer" className="btn-outline">
                  {dict.messageWhatsapp}
                </a>
              </div>
            </div>
          ) : (
            <div className="product-grid">
              {fabrics.map((fab) => {
                const name = lang === "ar" ? fab.name_ar || fab.name_en : fab.name_en;
                const color = lang === "ar" ? fab.color_ar || fab.color_en : fab.color_en;
                const desc = lang === "ar" ? fab.description_ar || fab.description_en : fab.description_en;
                const catText = CAT_LABELS[fab.category]?.[lang] || fab.category;
                const waText = [
                  dict.waHeader,
                  `${dict.waFabricEnquiry}: ${name}`,
                  color ? `${color}` : "",
                  fab.price_per_meter_qar !== null ? `${formatQar(fab.price_per_meter_qar, lang)} ${dict.perMeter}` : "",
                ]
                  .filter(Boolean)
                  .join("\n");

                return (
                  <article key={fab.id} className="product-card lux-product-card">
                    <div className="product-media lux-product-media" style={{ aspectRatio: "4 / 3" }}>
                      <span className={`product-badge${fab.available ? "" : " product-badge--sold"}`}>
                        {fab.available ? dict.fabricAvailable : dict.fabricUnavailable}
                      </span>
                      {fab.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={fab.image_url} alt={name} loading="lazy" decoding="async" />
                      ) : (
                        <div className="card-placeholder" role="img" aria-label={name}>
                          <span className="card-placeholder-rule" aria-hidden="true" />
                          <p className="card-placeholder-text">{catText}</p>
                        </div>
                      )}
                    </div>

                    <div className="lux-product-meta" style={{ alignItems: "flex-start" }}>
                      <div>
                        <p className="product-name lux-product-name" style={{ margin: 0 }}>{name}</p>
                        <p className="card-offer-meta" style={{ margin: "0.2rem 0 0" }}>
                          {catText}{color ? ` · ${color}` : ""}
                        </p>
                      </div>
                      {fab.price_per_meter_qar !== null ? (
                        <p className="product-price lux-product-price" dir="ltr" style={{ margin: 0 }}>
                          {formatQar(fab.price_per_meter_qar, lang)} <small>{dict.perMeter}</small>
                        </p>
                      ) : null}
                    </div>
                    {desc ? (
                      <p className="card-offer-meta" style={{ marginTop: "0.35rem", lineHeight: 1.5 }}>{desc}</p>
                    ) : null}
                    <div style={{ marginTop: "0.65rem" }}>
                      <a
                        href={whatsappUrl(waText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-outline btn-sm"
                        style={{ width: "100%", justifyContent: "center" }}
                      >
                        {dict.enquireWhatsapp}
                      </a>
                    </div>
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
