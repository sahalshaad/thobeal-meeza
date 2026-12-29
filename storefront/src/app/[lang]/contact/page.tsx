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
    path: "/contact",
    title: lang === "ar" ? "تواصلي معنا | الثوب الميزع" : "Contact Us | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "معلومات التواصل والعنوان في العزيزية، قطر لدى الثوب الميزع للخياطة النسائية — واتساب، بريد إلكتروني، وإنستغرام."
        : "Contact Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar via WhatsApp, email, Instagram, or in-store visit.",
  });
}

export default async function ContactPage({ params }: { params: Promise<{ lang: string }> }) {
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
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navContact}</span></span>
          </nav>

          <header className="page-head">
            <p className="page-eyebrow">{dict.contactEyebrow}</p>
            <h1 className="page-title">{dict.contactTitle}</h1>
            <p className="page-lead">
              {lang === "ar"
                ? "يسعدنا الرد على استفسارات المقاسات والتوفر والطلبات الجاهزة عبر واتساب أو زيارة المتجر في العزيزية."
                : "Reach out on WhatsApp for ready-made availability, sizes, and pickup details, or visit us in Al Aziziya, Qatar."}
            </p>
          </header>

          <div className="contact-grid">
            <div className="contact-card">
              <h2>{lang === "ar" ? "واتساب / الهاتف" : "WhatsApp / Phone"}</h2>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" dir="ltr">
                {SITE.phoneDisplay}
              </a>
            </div>
            <div className="contact-card">
              <h2>{lang === "ar" ? "البريد الإلكتروني" : "Email"}</h2>
              <a href={`mailto:${SITE.email}`} dir="ltr">{SITE.email}</a>
            </div>
            <div className="contact-card">
              <h2>{lang === "ar" ? "إنستغرام" : "Instagram"}</h2>
              <a href={`https://instagram.com/${SITE.instagram}`} target="_blank" rel="noopener noreferrer" dir="ltr">
                @{SITE.instagram}
              </a>
            </div>
            <div className="contact-card">
              <h2>{lang === "ar" ? "العنوان" : "Address"}</h2>
              <p>
                {lang === "ar" ? SITE.addressAr : SITE.addressEn}
                <br />
                <span style={{ color: "var(--ink-muted)", fontSize: "0.82rem" }}>
                  {lang === "ar" ? `س.ت ${SITE.crNo}` : `C.R. No. ${SITE.crNo}`}
                </span>
              </p>
            </div>
          </div>

          <div className="center-action" style={{ justifyContent: "flex-start", gap: "0.75rem", flexWrap: "wrap", marginTop: "2rem" }}>
            <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="btn-solid">
              {dict.messageWhatsapp}
            </a>
            <Link href={`/${lang}/shop`} className="btn-outline">{dict.browseAll}</Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
