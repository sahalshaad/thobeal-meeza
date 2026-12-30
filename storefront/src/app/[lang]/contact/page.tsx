import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE, isLang, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadCatalog } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ContactFaqSection, ContactFormCard } from "@/components/ContactClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/contact",
    title: lang === "ar" ? "تواصلي معنا | الثوب الميزع" : "Contact Us | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "تواصلي مع دار الثوب الميزع للخياطة النسائية في العزيزية، قطر عبر واتساب أو الهاتف أو زيارة الفرع."
        : "Contact Thobe Al-Meeza custom women's tailoring atelier in Al Aziziya, Qatar via WhatsApp, email, Instagram, or in-shop visit.",
  });
}

export default async function ContactPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const isAr = lang === "ar";
  const dict = getDict(lang);
  const arrowChar = isAr ? "←" : "→";

  const { categories } = await loadCatalog();

  const mapQuery = encodeURIComponent(SITE.addressEn);
  const mapsOpenUrl = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
  const mapsEmbedUrl = `https://maps.google.com/maps?q=${mapQuery}&t=&z=16&ie=UTF8&iwloc=&output=embed`;

  const channels = [
    {
      title: isAr ? "محادثة واتساب" : "WhatsApp Chat",
      sub: isAr ? "أرسلي صورة التصميم واستفسري عن السعر والمدة مباشرة." : "Send design photos for quick stitching quotes and timing.",
      cta: isAr ? "افتحي واتساب" : "Chat on WhatsApp",
      href: whatsappUrl(),
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      ),
    },
    {
      title: isAr ? "إنستغرام" : "Instagram",
      sub: isAr ? "شاهدي أحدث الأعمال وتفاصيل التطريز من داخل الدار." : "See recent tailoring work, drape, and finishing details.",
      cta: isAr ? "تابعينا" : "Follow on Instagram",
      href: `https://instagram.com/${SITE.instagram}`,
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      ),
    },
    {
      title: isAr ? "معرض التصاميم" : "Design Gallery",
      sub: isAr ? "تصفحي القصّات والأسعار المبدئية ومدة التفصيل لكل تصميم." : "Browse silhouettes, starting prices, and stitching times.",
      cta: isAr ? "استكشفي التصاميم" : "Explore Designs",
      href: `/${lang}/shop`,
      external: false,
      icon: (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      ),
    },
    {
      title: isAr ? "خيارات الأقمشة" : "Fabric Options",
      sub: isAr ? "أحضري قماشك الخاص أو اختاري من الأقمشة المتوفرة بالدار." : "Bring your own cloth or explore curated shop fabrics.",
      cta: isAr ? "عرض الأقمشة" : "View Fabrics",
      href: `/${lang}/fabrics`,
      external: false,
      icon: (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 17l10 5 10-5" />
          <path d="M2 12l10 5 10-5" />
        </svg>
      ),
    },
  ];

  return (
    <PageShell lang={lang} categories={categories}>
      {/* 1. Split Contact Hero (mirrors reference UI strictly in monochrome stone palette) */}
      <section className="ct-hero">
        <div className="container">
          <nav className="breadcrumbs" aria-label={isAr ? "مسار التنقل" : "Breadcrumb"} style={{ marginBottom: "1.75rem" }}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navContact}</span></span>
          </nav>

          <div className="ct-hero-grid">
            <div className="ct-hero-left">
              <span className="ct-eyebrow-pill">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>{dict.contactEyebrow}</span>
              </span>

              <h1 className="ct-hero-title">
                {isAr ? (
                  <>
                    تواصلي مع<br />
                    <span className="ct-hero-title-muted">دار الميزع</span>
                  </>
                ) : (
                  <>
                    <span className="ct-hero-title-muted">Get In Touch</span>
                    <br />
                    With Our Atelier
                  </>
                )}
              </h1>

              <p className="ct-hero-lead">
                {isAr
                  ? "أرسلي تفاصيل طلبك عبر النموذج أو تواصلي معنا مباشرة على واتساب — نرد عليك خلال أوقات العمل في العزيزية، قطر."
                  : "Fill out the form below for custom tailoring, fabrics, or measurement visits, and connect with our Al Aziziya team directly."}
              </p>

              <div className="ct-info-grid">
                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <span className="ct-info-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </span>
                    <h2>{isAr ? "موقع الدار" : "Atelier Address"}</h2>
                  </div>
                  <p>{isAr ? SITE.addressAr : SITE.addressEn}</p>
                </div>

                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <span className="ct-info-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <h2>{isAr ? "واتساب / الهاتف" : "Call / WhatsApp"}</h2>
                  </div>
                  <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" dir="ltr">
                    {SITE.phoneDisplay}
                  </a>
                </div>

                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <span className="ct-info-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <rect x="2" y="4" width="20" height="16" rx="2" />
                        <polyline points="22 6 12 13 2 6" />
                      </svg>
                    </span>
                    <h2>{isAr ? "البريد الإلكتروني" : "Email"}</h2>
                  </div>
                  <a href={`mailto:${SITE.email}`} dir="ltr">{SITE.email}</a>
                </div>

                <div className="ct-info-card">
                  <div className="ct-info-head">
                    <span className="ct-info-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <circle cx="12" cy="12" r="9" />
                        <polyline points="12 7 12 12 15 15" />
                      </svg>
                    </span>
                    <h2>{isAr ? "أوقات العمل" : "Working Hours"}</h2>
                  </div>
                  <p>
                    {isAr
                      ? "السبت–الخميس (10 ص – 10 م) · الجمعة (4 م – 10 م)"
                      : "Sat–Thu (10 AM – 10 PM) · Fri (4 PM – 10 PM)"}
                  </p>
                </div>
              </div>
            </div>

            <div className="ct-hero-right">
              <ContactFormCard lang={lang} />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Al Aziziya Map Card (authentic local alternative to SaaS testimonials) */}
      <section className="ct-section ct-section--band">
        <div className="container">
          <div className="ct-map-card">
            <div className="ct-map-head">
              <div>
                <p className="lux-label">{isAr ? "زيارة الدار" : "Visit Us"}</p>
                <h2 className="ct-map-title">{dict.mapHeading}</h2>
                <p className="ct-map-sub">
                  {dict.mapSub} · {isAr ? `س.ت ${SITE.crNo}` : `C.R. No. ${SITE.crNo}`}
                </p>
              </div>
              <a href={mapsOpenUrl} target="_blank" rel="noopener noreferrer" className="lux-pill-btn lux-pill-btn--sm">
                <span>{dict.openMapBtn}</span>
                <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
              </a>
            </div>
            <div className="ct-map-frame">
              <iframe
                title={isAr ? "موقع الثوب الميزع في العزيزية، قطر" : "Thobe Al-Meeza location in Al Aziziya, Qatar"}
                src={mapsEmbedUrl}
                width="100%"
                height="360"
                style={{ border: 0, display: "block" }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. Four-column Channel Strip (mirrors reference social/resource row) */}
      <section className="ct-channels-section">
        <div className="container">
          <div className="ct-channels-grid">
            {channels.map((ch) => (
              <article key={ch.title} className="ct-channel-card">
                <span className="ct-channel-icon">{ch.icon}</span>
                <h3 className="ct-channel-title">{ch.title}</h3>
                <p className="ct-channel-sub">{ch.sub}</p>
                {ch.external ? (
                  <a href={ch.href} target="_blank" rel="noopener noreferrer" className="ct-channel-btn">
                    {ch.cta}
                  </a>
                ) : (
                  <Link href={ch.href} className="ct-channel-btn">
                    {ch.cta}
                  </Link>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive Filterable FAQs Accordion */}
      <ContactFaqSection lang={lang} />

      {/* 5. Dark Monochrome CTA Banner (strictly keeping #111110 stone/ink palette) */}
      <section className="ct-section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="ct-cta-banner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/banner-desktop.webp" alt="" className="ct-cta-bg" loading="lazy" aria-hidden="true" />
            <div className="ct-cta-content">
              <h2 className="ct-cta-title">
                {isAr ? "جاهزة لتفصيل قطعتك القادمة؟" : "Ready to tailor your next piece?"}
              </h2>
              <p className="ct-cta-sub">
                {isAr
                  ? "تصفحي معرض التصاميم أو أحضري قماشك الخاص إلى دارنا في العزيزية، قطر."
                  : "Explore our design gallery or bring your own fabric to our atelier in Al Aziziya, Qatar."}
              </p>
              <div className="ct-cta-actions">
                <Link href={`/${lang}/shop`} className="ct-cta-pill">
                  <span>{dict.browseAll}</span>
                  <span aria-hidden="true">{arrowChar}</span>
                </Link>
                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="ct-cta-pill ct-cta-pill--ghost">
                  <span>{dict.messageWhatsapp}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
