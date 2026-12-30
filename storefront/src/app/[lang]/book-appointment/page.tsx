import React, { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE, isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadCatalog } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { AppointmentForm } from "@/components/AppointmentForm";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/book-appointment",
    title: lang === "ar" ? "حجز موعد مقاسات | الثوب الميزع" : "Book Measurement Appointment | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "احجزي موعداً لأخذ المقاسات أو إحضار قماشك واختيار التصميم في دار الثوب الميزع، العزيزية، قطر."
        : "Book an in-shop measurement, fitting, or fabric consultation visit at Thobe Al-Meeza in Al Aziziya, Qatar.",
  });
}

export default async function BookAppointmentPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const isAr = lang === "ar";
  const dict = getDict(lang);

  const { products, categories } = await loadCatalog();

  return (
    <PageShell lang={lang} categories={categories}>
      <section className="ct-hero">
        <div className="container">
          <nav className="breadcrumbs" aria-label={isAr ? "مسار التنقل" : "Breadcrumb"} style={{ marginBottom: "1.75rem" }}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{isAr ? "حجز موعد" : "Book Appointment"}</span></span>
          </nav>

          <div className="ct-hero-grid">
            <div className="ct-hero-left">
              <span className="ct-eyebrow-pill">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span>{isAr ? "موعد في الدار" : "In-Shop Visit"}</span>
              </span>

              <h1 className="ct-hero-title">
                {isAr ? (
                  <>
                    احجزي موعد<br />
                    <span className="ct-hero-title-muted">أخذ المقاسات</span>
                  </>
                ) : (
                  <>
                    <span className="ct-hero-title-muted">Book Your</span>
                    <br />
                    Measurement Visit
                  </>
                )}
              </h1>

              <p className="ct-hero-lead">
                {isAr
                  ? "احجزي وقتاً مناسباً لزيارة دارنا في العزيزية لأخذ المقاسات، أو إحضار قماشك ومناقشة التصميم. نحفظ مقاساتك بأمان لطلباتك القادمة."
                  : "Reserve a time at our Al Aziziya atelier for measurements, bringing your fabric, or a fitting trial. Your measurements are saved safely for future orders."}
              </p>

              <div className="ct-info-grid">
                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <h2>{isAr ? "الموقع" : "Atelier"}</h2>
                  </div>
                  <p>{isAr ? SITE.addressAr : SITE.addressEn}</p>
                </div>
                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <h2>{isAr ? "أوقات الاستقبال" : "Hours (Qatar)"}</h2>
                  </div>
                  <p>{isAr ? "السبت–الخميس (10 ص – 10 م) · الجمعة (4 م – 10 م)" : "Sat–Thu (10 AM – 10 PM) · Fri (4 PM – 10 PM)"}</p>
                </div>
              </div>
            </div>

            <div className="ct-hero-right">
              <Suspense fallback={<p style={{ color: "var(--lux-muted)" }}>{isAr ? "جارٍ التحميل…" : "Loading…"}</p>}>
                <AppointmentForm lang={lang} designs={products} />
              </Suspense>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
