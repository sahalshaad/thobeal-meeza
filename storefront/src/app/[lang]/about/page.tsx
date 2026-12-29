import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE, isLang, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/about",
    title: lang === "ar" ? "عن الدار | الثوب الميزع" : "About Our Atelier | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "تعرّفي على الثوب الميزع للخياطة النسائية في العزيزية، قطر — أثواب وفساتين نسائية جاهزة تُنفّذ داخل الدار."
        : "Learn about Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar — ready-made women's thobes and dresses crafted in-house.",
  });
}

export default async function AboutPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  return (
    <PageShell lang={lang}>
      <section className="section page-section">
        <div className="container narrow-container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navAbout}</span></span>
          </nav>

          <header className="page-head">
            <p className="page-eyebrow">{dict.aboutEyebrow}</p>
            <h1 className="page-title">{dict.aboutTitle}</h1>
          </header>

          <div className="prose-block">
            {lang === "ar" ? (
              <>
                <p>
                  الثوب الميزع للخياطة النسائية دار متخصصة في الأثواب والفساتين النسائية الجاهزة في العزيزية، قطر. نختار الأقمشة والخيوط والإكسسوارات بعناية وننفّذ كل قطعة داخل الدار لتكون جاهزة للارتداء بجودة وتشطيب هادئ.
                </p>
                <p>
                  نجمع بين التصاميم المحتشمة الأنيقة، والتطريز الدقيق، والكريستال واللؤلؤ المتوازن لمناسبات السهرة واللبس اليومي الراقي. جميع القطع المعروضة في المتجر جاهزة للمعاينة والطلب عبر واتساب أو في مقر الدار.
                </p>
              </>
            ) : (
              <>
                <p>
                  Thobe Al-Meeza for Women&apos;s Sewing is a women&apos;s ready-made thobe and dress atelier in Al Aziziya, Qatar. Every piece is crafted in-house from hand-selected silks, crepes, threadwork, and delicate crystal accents — sold ready to wear.
                </p>
                <p>
                  Our focus is calm, modest elegance: restrained champagne-gold detailing, balanced drapery, and comfortable finishing suited to evening gatherings and refined everyday occasions.
                </p>
              </>
            )}
          </div>

          <div className="about-media-grid">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/img/detail-silk.webp"
              alt={lang === "ar" ? "صورة توضيحية لقماش الحرير" : "Illustrative close-up of draped silk fabric"}
              loading="lazy"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/img/detail-embroidery.webp"
              alt={lang === "ar" ? "صورة توضيحية للتطريز الذهبي" : "Illustrative close-up of champagne-gold embroidery"}
              loading="lazy"
            />
          </div>
          <p className="section-caption">{dict.editorialCaption}</p>

          <div className="prose-block" style={{ marginTop: "1.5rem" }}>
            <h2>{lang === "ar" ? "بيانات الدار" : "Atelier Details"}</h2>
            <p>
              {lang === "ar" ? SITE.legalAr : SITE.legalEn}
              <br />
              {lang === "ar" ? SITE.addressAr : SITE.addressEn}
              <br />
              {lang === "ar" ? `رقم السجل التجاري: ${SITE.crNo}` : `C.R. No. ${SITE.crNo}`}
            </p>
          </div>

          <div className="center-action" style={{ justifyContent: "flex-start", gap: "0.75rem", flexWrap: "wrap", marginTop: "2rem" }}>
            <Link href={`/${lang}/shop`} className="btn-solid">{dict.browseAll}</Link>
            <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="btn-outline">
              {dict.messageWhatsapp}
            </a>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
