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
        ? "تعرّفي على الثوب الميزع للخياطة النسائية في العزيزية، قطر — تفصيل أثواب وفساتين نسائية حسب الطلب والقماش والمقاسات."
        : "Learn about Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar — custom tailoring for women's thobes and dresses crafted to your fabric and measurements.",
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
                  الثوب الميزع للخياطة النسائية دار متخصصة في تفصيل الأثواب والفساتين النسائية حسب الطلب في العزيزية، قطر. يمكنك إحضار قماشك الخاص أو الاختيار من أقمشتنا، ثم تحديد التصميم الذي ترغبين فيه أو مشاركة صورتك المرجعية.
                </p>
                <p>
                  نأخذ مقاساتك بدقة داخل الدار ونحفظها لطلباتك القادمة، وننفّذ القصّ والخياطة والتطريز والتشطيب والبروفات والتعديلات تحت سقف واحد لضمان نتيجة مريحة وأنيقة.
                </p>
              </>
            ) : (
              <>
                <p>
                  Thobe Al-Meeza for Women&apos;s Sewing is a custom women&apos;s tailoring atelier in Al Aziziya, Qatar. Bring your own fabric or select from our shop fabrics, then pick a design from our gallery or share your own reference photo.
                </p>
                <p>
                  We take your measurements in-house and save them for future visits, handling cutting, stitching, finishing, fittings, and alterations under one roof for calm, modest elegance.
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
