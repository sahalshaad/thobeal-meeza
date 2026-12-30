import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, safeHref, slugifyCategory, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import {
  HERO_POS_DESKTOP,
  HERO_POS_MOBILE,
  formatQatarDateTime,
  getProductBySlug,
  loadApprovedReviews,
  loadCatalog,
  pickLangText,
  safeImagePosition,
  type TileContent,
} from "@/lib/catalog";
import { buildPageMetadata, storeJsonLd } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { LuxuryHero, type HeroSlide } from "@/components/LuxuryHero";
import { SignaturePieces } from "@/components/SignaturePieces";
import { SpotlightProduct } from "@/components/SpotlightProduct";
import { TailoringSteps } from "@/components/TailoringSteps";
import { CustomerReviewsSection } from "@/components/CustomerReviews";
import { LuxuryReveal } from "@/components/LuxuryReveal";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "",
    title:
      lang === "ar"
        ? "الثوب الميزع | خياطة وتفصيل نسائي حسب الطلب في قطر"
        : "Thobe Al-Meeza | Custom Women's Tailoring in Al Aziziya, Qatar",
    description:
      lang === "ar"
        ? "الثوب الميزع للخياطة النسائية في العزيزية، قطر. أحضري قماشك أو اختاري من أقمشتنا لتفصيل أثواب وفساتين نسائية حسب تصميمك ومقاساتك."
        : "Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar. Bring your own fabric or choose ours for custom women's thobes and dresses tailored to your design and measurements.",
  });
}

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const arrowChar = lang === "ar" ? "←" : "→";

  const [{ products, categories, activeOffers, content, isSampleMode }, serviceReviews] = await Promise.all([
    loadCatalog(),
    loadApprovedReviews(null),
  ]);
  const liveOffer = activeOffers[0] || null;

  // Pick spotlight product (prefer newest new arrival with an image) & fetch real size availability
  const spotlightCandidate =
    products.find((p) => p.is_new_arrival && p.image_url) ||
    products.find((p) => p.is_new_arrival) ||
    products[0] ||
    null;

  let spotlightSizeStock: Record<string, boolean> = {};
  if (spotlightCandidate && !isSampleMode) {
    const detail = await getProductBySlug(spotlightCandidate.slug);
    spotlightSizeStock = detail.sizeStock || {};
  }

  // Hero slides: Slide 1 always respects Admin Hero Banner edits; Slides 2–3 showcase atelier imagery
  const hero = content.hero;
  const heroEyebrow = pickLangText(hero as Record<string, unknown>, "eyebrow", lang) || dict.heroEyebrow;
  const heroHeading = pickLangText(hero as Record<string, unknown>, "heading", lang) || dict.heroHeading;
  const heroSub = pickLangText(hero as Record<string, unknown>, "sub", lang) || dict.heroSub;
  const heroCta = pickLangText(hero as Record<string, unknown>, "cta", lang) || dict.exploreCollection;
  const heroCtaHref = hero?.cta_category
    ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(hero.cta_category))}`
    : safeHref(hero?.cta_href, `/${lang}/shop`);
  const heroImg = hero?.image_url?.trim() || "";
  const heroMobileImg = hero?.image_mobile_url?.trim() || "";
  const heroUsesCustomMedia = Boolean(heroImg || heroMobileImg);
  const heroDesktopSrc = heroImg || heroMobileImg || "/img/hero-mobile.webp";
  const heroMobileSrc = heroMobileImg || heroImg || "/img/hero-mobile.webp";
  const heroFlipAr = heroUsesCustomMedia ? hero?.flip_ar === true : hero?.flip_ar !== false;
  const heroPosDesktop = safeImagePosition(hero?.image_position_desktop, "center 12%", HERO_POS_DESKTOP);
  const heroPosMobile = safeImagePosition(hero?.image_position_mobile, "center 8%", HERO_POS_MOBILE);
  const heroAlt =
    pickLangText(hero as Record<string, unknown>, "image_alt", lang) ||
    (lang === "ar"
      ? "ثوب حرير عاجي محتشم بتطريز ذهبي شامبين"
      : "Modest full-length champagne-ivory silk thobe with fine champagne-gold embroidery");

  const heroSlides: HeroSlide[] = [
    {
      desktopSrc: heroDesktopSrc,
      mobileSrc: heroMobileSrc,
      thumbSrc: heroMobileSrc,
      alt: heroAlt,
      eyebrow: heroEyebrow,
      heading: heroHeading,
      sub: heroSub,
      cta: heroCta,
      href: heroCtaHref,
      flipAr: heroFlipAr,
      posDesktop: heroPosDesktop,
      posMobile: heroPosMobile,
    },
    {
      desktopSrc: "/img/banner-mobile.webp",
      mobileSrc: "/img/banner-mobile.webp",
      thumbSrc: "/img/banner-mobile.webp",
      alt: lang === "ar" ? "تشكيلة أثواب حرير شامبين وفحمي" : "Champagne and charcoal silk thobe designs",
      eyebrow: lang === "ar" ? "قماشك أو قماشنا" : "Your Fabric or Ours",
      heading: lang === "ar" ? "فخامة\nهادئة\nعلى مقاسك" : "Quiet Luxury,\nTailored Modest",
      sub: lang === "ar"
        ? "قصّات انسيابية تُفصّل داخل الدار حسب قماشك ومقاساتك في العزيزية، قطر."
        : "Flowing custom silhouettes cut and stitched in-house to your exact measurements in Al Aziziya, Qatar.",
      cta: dict.shopNow,
      href: `/${lang}/new-arrivals`,
      flipAr: false,
      posDesktop: "center 14%",
      posMobile: "center 12%",
    },
    {
      desktopSrc: "/img/detail-embroidery.webp",
      mobileSrc: "/img/detail-embroidery.webp",
      thumbSrc: "/img/detail-embroidery.webp",
      alt: lang === "ar" ? "تفاصيل التطريز الذهبي الدقيق" : "Fine champagne-gold embroidery threadwork",
      eyebrow: lang === "ar" ? "تفاصيل الحرفة" : "Fine Craftsmanship",
      heading: lang === "ar" ? "تطريز دقيق\nيليق بك" : "Restrained\nGold Threadwork",
      sub: lang === "ar"
        ? "لمسات نباتية بخيوط ذهبية شامبين ولآلئ عاجية ناعمة تضيف إشراقة راقية."
        : "Botanical embroidery in champagne-gold thread finished with delicate ivory pearl accents.",
      cta: dict.exploreCollection,
      href: `/${lang}/shop`,
      flipAr: false,
      posDesktop: "center center",
      posMobile: "center center",
    },
  ];

  // Legacy CMS offer banner (only shown when no live DB offer is active)
  const offer = content.offer;
  const offerTitle = pickLangText(offer as Record<string, unknown>, "title", lang);
  const showOffer = Boolean(offer && offer.active === true && offerTitle);
  const offerSub = pickLangText(offer as Record<string, unknown>, "sub", lang);
  const offerCta = pickLangText(offer as Record<string, unknown>, "cta", lang) || dict.view;
  const offerHref = offer?.category
    ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(offer.category))}`
    : safeHref(offer?.cta_href, `/${lang}/shop`);

  // Shop by Category (wired to admin collections CMS tiles + defaults)
  const collectionsHeading =
    pickLangText(content.collections as Record<string, unknown>, "heading", lang) || dict.shopByCategory;

  const colDefaults = [
    {
      href: `/${lang}/shop/evening`,
      img: "/img/banner-mobile.webp",
      title: lang === "ar" ? "سهرات" : "Evening",
      alt: lang === "ar" ? "أثواب سهرة" : "Evening thobes",
    },
    {
      href: `/${lang}/shop/embroidered`,
      img: "/img/detail-embroidery-600.webp",
      title: lang === "ar" ? "مطرز" : "Embroidered",
      alt: lang === "ar" ? "أثواب مطرزة" : "Embroidered thobes",
    },
    {
      href: `/${lang}/shop/floral`,
      img: "/img/hero-mobile.webp",
      title: lang === "ar" ? "زهري" : "Floral",
      alt: lang === "ar" ? "فساتين زهرية" : "Floral dresses",
    },
    {
      href: `/${lang}/shop`,
      img: "/img/detail-crystal-600.webp",
      title: lang === "ar" ? "تشكيلة الكريستال" : "Crystal Edit",
      alt: lang === "ar" ? "تفاصيل الكريستال" : "Crystal detail dresses",
    },
    {
      href: `/${lang}/new-arrivals`,
      img: "/img/detail-silk-600.webp",
      title: lang === "ar" ? "وصل حديثاً" : "New Arrivals",
      alt: lang === "ar" ? "وصل حديثاً" : "New arrivals silk edit",
    },
  ];

  const colTiles = colDefaults.map((def, i) => {
    const custom = content.collections?.tiles?.[i];
    if (!custom) return { ...def, mobileImg: "" };
    const desktopImg = custom.image_url?.trim() || "";
    const mobileImg = custom.image_mobile_url?.trim() || "";
    return {
      href: custom.category
        ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(custom.category))}`
        : safeHref(custom.href, def.href),
      img: desktopImg || mobileImg || def.img,
      mobileImg: mobileImg || desktopImg || "",
      title: pickLangText(custom as Record<string, unknown>, "title", lang) || def.title,
      alt: pickLangText(custom as Record<string, unknown>, "image_alt", lang) || def.alt,
    };
  });

  // Luxury Beyond the Piece (wired to admin Editorial Grid CMS tiles + defaults)
  const edKeys: Array<{
    key: "tall" | "small1" | "small2";
    img: string;
    title: string;
    sub: string;
    icon: "spark" | "bag" | "shield";
  }> = [
    {
      key: "tall",
      img: "/img/detail-embroidery.webp",
      title: dict.trustCraftTitle,
      sub: lang === "ar"
        ? "قصّ وخياطة وتطريز داخل دارنا حسب مقاساتك الدقيقة."
        : "Cut, stitched, and embroidered in-house to your exact measurements.",
      icon: "spark",
    },
    {
      key: "small1",
      img: "/img/hero-mobile.webp",
      title: dict.trustPickupTitle,
      sub: lang === "ar"
        ? "نأخذ مقاساتك ونحفظها لطلباتك القادمة في العزيزية، قطر."
        : "In-shop measurements and fittings saved for your future orders in Al Aziziya.",
      icon: "bag",
    },
    {
      key: "small2",
      img: "/img/banner-mobile.webp",
      title: dict.trustCodTitle,
      sub: lang === "ar"
        ? "أحضري قماشك الخاص أو اختاري من أقمشة الدار بكل مرونة."
        : "Bring your own cloth or select from our curated shop fabrics with ease.",
      icon: "shield",
    },
  ];

  const commitmentCards = edKeys.map((def) => {
    const custom: TileContent | undefined = content.editorial?.[def.key];
    const desktopImg = custom?.image_url?.trim() || "";
    const mobileImg = custom?.image_mobile_url?.trim() || "";
    return {
      ...def,
      img: desktopImg || mobileImg || def.img,
      mobileImg: mobileImg || desktopImg || "",
      title: pickLangText(custom as Record<string, unknown>, "title", lang) || def.title,
      sub: pickLangText(custom as Record<string, unknown>, "sub", lang) || def.sub,
      alt: pickLangText(custom as Record<string, unknown>, "image_alt", lang) || def.title,
    };
  });

  return (
    <PageShell lang={lang} overlayHeader categories={categories}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd()) }}
      />

      {/* 1. Editorial Hero with watermark & interactive slide switcher */}
      <LuxuryHero
        lang={lang}
        slides={heroSlides}
        watermarkText={lang === "ar" ? "ثوب الميزع" : "AL-MEEZA"}
      />

      {/* 2. Featured — Our Signature Pieces (pill tabs + editorial cell) */}
      <LuxuryReveal>
        <SignaturePieces
          lang={lang}
          products={products}
          categories={categories}
          isSampleMode={isSampleMode}
        />
      </LuxuryReveal>

      {/* Optional Licensed Live Offer Banner or Legacy CMS Offer Banner */}
      {liveOffer ? (
        <LuxuryReveal>
          <section className="lux-section" style={{ paddingTop: 0 }}>
            <div className="container">
              <div className="offer-tile">
                <div className="offer-copy">
                  <span className="offer-pill-badge">
                    {liveOffer.discount_type === "percent"
                      ? lang === "ar" ? `خصم ${liveOffer.discount_value}%` : `${liveOffer.discount_value}% off`
                      : lang === "ar" ? `خصم QAR ${liveOffer.discount_value}` : `QAR ${liveOffer.discount_value} off`}
                  </span>
                  <h2 className="offer-title">
                    {(lang === "ar"
                      ? liveOffer.banner_title_ar || liveOffer.name_ar
                      : liveOffer.banner_title_en || liveOffer.name_en) || liveOffer.name_en}
                  </h2>
                  {liveOffer.banner_sub_en || liveOffer.banner_sub_ar ? (
                    <p className="offer-sub">
                      {lang === "ar"
                        ? liveOffer.banner_sub_ar || liveOffer.banner_sub_en
                        : liveOffer.banner_sub_en || liveOffer.banner_sub_ar}
                    </p>
                  ) : null}
                  <p className="offer-meta-line">
                    {dict.offerEnds}: <span dir="ltr">{formatQatarDateTime(liveOffer.ends_at, lang)}</span> ({dict.qatarTime}) · {dict.mociLicence}: <strong dir="ltr">{liveOffer.moci_licence_no}</strong>
                  </p>
                  <Link className="lux-pill-btn lux-pill-btn--sm" href={`/${lang}/offers`}>
                    <span>{dict.viewOffers}</span>
                    <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
                  </Link>
                </div>
                {liveOffer.banner_image_url ? (
                  <div className="offer-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={liveOffer.banner_image_url} alt={liveOffer.name_en} loading="lazy" />
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        </LuxuryReveal>
      ) : showOffer ? (
        <LuxuryReveal>
          <section className="lux-section" style={{ paddingTop: 0 }}>
            <div className="container">
              <div className="offer-tile">
                <div className="offer-copy">
                  <h2 className="offer-title">{offerTitle}</h2>
                  {offerSub ? <p className="offer-sub">{offerSub}</p> : null}
                  <Link className="lux-pill-btn lux-pill-btn--sm" href={offerHref}>
                    <span>{offerCta}</span>
                    <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
                  </Link>
                </div>
                {offer?.image_url || offer?.image_mobile_url ? (
                  <div className="offer-media">
                    <picture>
                      {offer.image_mobile_url?.trim() ? (
                        <source media="(max-width: 767px)" srcSet={offer.image_mobile_url.trim()} />
                      ) : null}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={offer.image_url?.trim() || offer.image_mobile_url?.trim()}
                        alt={pickLangText(offer as Record<string, unknown>, "image_alt", lang) || offerTitle}
                        loading="lazy"
                        decoding="async"
                      />
                    </picture>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        </LuxuryReveal>
      ) : null}

      {/* 3. Shop by Category (soft rounded cards, swipeable rail on mobile) */}
      <LuxuryReveal>
        <section className="lux-section">
          <div className="container">
            <div className="lux-center-head">
              <p className="lux-label">{dict.ourCollectionLabel}</p>
              <h2 className="lux-heading">{collectionsHeading}</h2>
            </div>

            <div className="lux-cat-rail">
              {colTiles.map((tile, i) => (
                <Link key={i} className="lux-cat-card" href={tile.href}>
                  <div className="lux-cat-media">
                    <picture>
                      {tile.mobileImg ? <source media="(max-width: 1023px)" srcSet={tile.mobileImg} /> : null}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={tile.img} alt={tile.alt} loading="lazy" decoding="async" />
                    </picture>
                  </div>
                  <p className="lux-cat-name">{tile.title}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </LuxuryReveal>

      {/* 4. How Custom Tailoring Works (3-step editorial section) */}
      <LuxuryReveal>
        <TailoringSteps lang={lang} />
      </LuxuryReveal>

      {/* 5. Interactive Spotlight Product (Designed to Last Beyond Trends) */}
      {spotlightCandidate ? (
        <LuxuryReveal>
          <SpotlightProduct
            lang={lang}
            product={spotlightCandidate}
            sizeStock={spotlightSizeStock}
          />
        </LuxuryReveal>
      ) : null}

      {/* 5. Authentic Atelier Split Story (mirrors PDF split showcase without fake reviews) */}
      <LuxuryReveal>
        <section className="lux-section">
          <div className="container lux-atelier-grid">
            <div className="lux-atelier-copy">
              <p className="lux-label">{dict.atelierLabel}</p>
              <h2 className="lux-heading">{dict.atelierHeading}</h2>
              <p className="lux-atelier-body">{dict.atelierBody}</p>
              <div className="lux-atelier-cta">
                <Link href={`/${lang}/about`} className="lux-pill-btn lux-pill-btn--sm">
                  <span>{dict.navAbout}</span>
                  <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
                </Link>
              </div>
            </div>

            <div className="lux-atelier-media">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/img/banner-desktop.webp"
                alt={lang === "ar" ? "دار الثوب الميزع للخياطة النسائية" : "Thobe Al-Meeza atelier silk collection"}
                loading="lazy"
                decoding="async"
              />
              <div className="lux-atelier-badge">
                <strong>{dict.atelierBadge}</strong>
                <span>{dict.atelierBadgeSub}</span>
              </div>
            </div>
          </div>
        </section>
      </LuxuryReveal>

      {/* 6. Real Client Service Reviews (shows honest empty prompt until approved reviews exist) */}
      <LuxuryReveal>
        <CustomerReviewsSection lang={lang} reviews={serviceReviews} />
      </LuxuryReveal>

      {/* 7. Our Commitment — Luxury Beyond the Piece (3 cards + centered CTA) */}
      <LuxuryReveal>
        <section className="lux-section lux-section--commit">
          <div className="container">
            <div className="lux-center-head">
              <p className="lux-label">{dict.ourCommitmentLabel}</p>
              <h2 className="lux-heading">{dict.commitmentHeading}</h2>
            </div>

            <div className="lux-commit-grid">
              {commitmentCards.map((card) => (
                <article key={card.key} className="lux-commit-card">
                  <div className="lux-commit-top">
                    <span className="lux-commit-icon" aria-hidden="true">
                      {card.icon === "spark" ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M12 3l2.2 5.4L20 10l-4.4 3.8 1.3 5.7L12 16.5 7.1 19.5l1.3-5.7L4 10l5.8-1.6z" />
                        </svg>
                      ) : card.icon === "bag" ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                          <line x1="3" y1="6" x2="21" y2="6" />
                          <path d="M16 10a4 4 0 0 1-8 0" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                          <polyline points="9 12 11 14 15 10" />
                        </svg>
                      )}
                    </span>
                    <h3 className="lux-commit-title">{card.title}</h3>
                    <p className="lux-commit-sub">{card.sub}</p>
                  </div>
                  <div className="lux-commit-media">
                    <picture>
                      {card.mobileImg ? <source media="(max-width: 899px)" srcSet={card.mobileImg} /> : null}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={card.img} alt={card.alt} loading="lazy" decoding="async" />
                    </picture>
                  </div>
                </article>
              ))}
            </div>

            <div className="center-action" style={{ marginTop: "2.25rem" }}>
              <Link href={`/${lang}/shop`} className="lux-pill-btn">
                <span>{dict.shopNow}</span>
                <span className="lux-pill-arrow" aria-hidden="true">{arrowChar}</span>
              </Link>
            </div>
          </div>
        </section>
      </LuxuryReveal>
    </PageShell>
  );
}
