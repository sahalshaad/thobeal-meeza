import Link from "next/link";
import { SITE, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";

export function SiteFooter({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const otherLang: Lang = lang === "ar" ? "en" : "ar";
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <p className="footer-brand">{lang === "ar" ? SITE.brandAr : SITE.brandEn}</p>
            <p className="footer-address">
              {lang === "ar" ? SITE.legalAr : SITE.legalEn}
              <br />
              {lang === "ar" ? SITE.addressAr : SITE.addressEn}
              <br />
              {lang === "ar" ? `س.ت ${SITE.crNo}` : `C.R. No. ${SITE.crNo}`}
            </p>
          </div>

          <div>
            <p className="footer-col-title">{dict.footerContact}</p>
            <ul className="footer-list">
              <li>
                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" dir="ltr">
                  {SITE.phoneDisplay}
                </a>
              </li>
              <li>
                <a href={`mailto:${SITE.email}`} dir="ltr">
                  {SITE.email}
                </a>
              </li>
              <li>
                <a href={`https://instagram.com/${SITE.instagram}`} target="_blank" rel="noopener noreferrer" dir="ltr">
                  Instagram @{SITE.instagram}
                </a>
              </li>
            </ul>
          </div>

          <div>
            <p className="footer-col-title">{dict.footerExplore}</p>
            <ul className="footer-list">
              <li><Link href={`/${lang}/shop`}>{dict.navShop}</Link></li>
              <li><Link href={`/${lang}/offers`}>{dict.navOffers}</Link></li>
              <li><Link href={`/${lang}/new-arrivals`}>{dict.navNewArrivals}</Link></li>
              <li><Link href={`/${lang}/cart`}>{dict.navBag}</Link></li>
              <li><Link href={`/${lang}/orders`}>{dict.navOrders}</Link></li>
              <li><Link href={`/${lang}/wishlist`}>{dict.navWishlist}</Link></li>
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
        </div>

        <div className="footer-bottom">
          <span>© {year} {lang === "ar" ? SITE.legalAr : SITE.legalEn}</span>
          <span>{lang === "ar" ? SITE.cityAr : SITE.cityEn}</span>
        </div>
      </div>
    </footer>
  );
}
