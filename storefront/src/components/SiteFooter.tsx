import Link from "next/link";
import { SITE, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";

export function SiteFooter({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const otherLang: Lang = lang === "ar" ? "en" : "ar";
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer lux-footer">
      <div className="container lux-footer-inner">
        <div className="lux-footer-grid">
          <div className="lux-footer-brand-col">
            <p className="lux-footer-brand">{lang === "ar" ? SITE.brandAr : SITE.brandEn}</p>
            <p className="lux-footer-tagline">{dict.footerTagline}</p>
            <div className="lux-footer-socials">
              <a href={`https://instagram.com/${SITE.instagram}`} target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                </svg>
              </a>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
              </a>
              <a href={`mailto:${SITE.email}`} aria-label="Email">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <polyline points="22 6 12 13 2 6" />
                </svg>
              </a>
            </div>
          </div>

          <div>
            <p className="footer-col-title">{dict.navShop}</p>
            <ul className="footer-list">
              <li><Link href={`/${lang}/new-arrivals`}>{dict.navNewArrivals}</Link></li>
              <li><Link href={`/${lang}/shop`}>{dict.navShop}</Link></li>
              <li><Link href={`/${lang}/fabrics`}>{dict.navFabrics}</Link></li>
              <li><Link href={`/${lang}/offers`}>{dict.navOffers}</Link></li>
              <li><Link href={`/${lang}/wishlist`}>{dict.navWishlist}</Link></li>
            </ul>
          </div>

          <div>
            <p className="footer-col-title">{dict.footerAtelier}</p>
            <ul className="footer-list">
              <li><Link href={`/${lang}/about`}>{dict.navAbout}</Link></li>
              <li><Link href={`/${lang}/contact`}>{dict.navContact}</Link></li>
              <li><Link href={`/${lang}/privacy`}>{dict.navPrivacy}</Link></li>
              <li>
                <Link href={`/${otherLang}`} hrefLang={otherLang} lang={otherLang}>
                  {lang === "ar" ? "English" : "العربية"}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="footer-col-title">{dict.footerCare}</p>
            <ul className="footer-list">
              <li><Link href={`/${lang}/book-appointment`}>{lang === "ar" ? "حجز موعد مقاسات" : "Book Measurement Visit"}</Link></li>
              <li><Link href={`/${lang}/orders`}>{dict.navOrders}</Link></li>
              <li><Link href={`/${lang}/cart`}>{dict.navBag}</Link></li>
              <li>
                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" dir="ltr">
                  {SITE.phoneDisplay}
                </a>
              </li>
              <li>{lang === "ar" ? `س.ت ${SITE.crNo}` : `C.R. No. ${SITE.crNo}`}</li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {year} {lang === "ar" ? SITE.legalAr : SITE.legalEn}</span>
          <span>{lang === "ar" ? SITE.addressAr : SITE.addressEn}</span>
        </div>
      </div>

      {/* Subtle architectural fade backdrop echoing reference-ui.pdf */}
      <div className="lux-footer-backdrop" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/img/banner-desktop.webp" alt="" loading="lazy" />
      </div>
    </footer>
  );
}
