import type { CSSProperties } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, safeHref, slugifyCategory, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import {
  HERO_POS_DESKTOP,
  HERO_POS_MOBILE,
  formatQatarDateTime,
  loadCatalog,
  pickLangText,
  safeImagePosition,
  type TileContent,
} from "@/lib/catalog";
import { buildPageMetadata, storeJsonLd } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ProductCard } from "@/components/ProductCard";
import { HeroSilk } from "@/components/HeroSilk";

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
        ? "الثوب الميزع | أثواب وفساتين نسائية جاهزة في قطر"
        : "Thobe Al-Meeza | Ready-Made Women's Thobes & Dresses, Qatar",
    description:
      lang === "ar"
        ? "الثوب الميزع للخياطة النسائية في العزيزية، قطر. أثواب وفساتين نسائية جاهزة تُنفّذ داخل الدار. تسوقي عبر الموقع أو واتساب."
        : "Thobe Al-Meeza for Women's Sewing in Al Aziziya, Qatar. Ready-made women's thobes and dresses crafted in-house. Browse online or enquire via WhatsApp.",
  });
}

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const arrow = lang === "ar" ? "←" : "→";

  const { products, categories, activeOffers, content, isSampleMode } = await loadCatalog();
  const newArrivals = products.filter((p) => p.is_new_arrival);
  const featured = (newArrivals.length ? newArrivals : products).slice(0, 8);
  const liveOffer = activeOffers[0] || null;

  const hero = content.hero;
  const heroEyebrow = pickLangText(hero as Record<string, unknown>, "eyebrow", lang) || dict.heroEyebrow;
  const heroHeading = pickLangText(hero as Record<string, unknown>, "heading", lang) || dict.heroHeading;
  const heroSub = pickLangText(hero as Record<string, unknown>, "sub", lang) || dict.heroSub;
  const heroCta = pickLangText(hero as Record<string, unknown>, "cta", lang) || dict.heroCta;
  const heroCtaHref = hero?.cta_category
    ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(hero.cta_category))}`
    : safeHref(hero?.cta_href, `/${lang}/shop`);
  const heroImg = hero?.image_url?.trim() || "";
  const heroMobileImg = hero?.image_mobile_url?.trim() || "";
  const heroUsesCustomMedia = Boolean(heroImg || heroMobileImg);
  const heroDesktopSrc = heroImg || heroMobileImg || "/img/hero-desktop.webp";
  const heroMobileSrc = heroMobileImg || heroImg || "/img/hero-mobile.webp";
  const heroFlipAr = heroUsesCustomMedia ? hero?.flip_ar === true : hero?.flip_ar !== false;
  const heroPosDesktop = safeImagePosition(hero?.image_position_desktop, "74% 16%", HERO_POS_DESKTOP);
  const heroPosMobile = safeImagePosition(hero?.image_position_mobile, "center 8%", HERO_POS_MOBILE);
  const heroImgStyle = {
    "--hero-pos-mobile": heroPosMobile,
    "--hero-pos-desktop": heroPosDesktop,
  } as CSSProperties;
  const heroAlt =
    pickLangText(hero as Record<string, unknown>, "image_alt", lang) ||
    (lang === "ar"
      ? "صورة توضيحية لثوب حرير عاجي محتشم بتطريز ذهبي شامبين"
      : "Illustrative image: modest full-length champagne-ivory silk thobe with fine champagne-gold embroidery");

  const offer = content.offer;
  const offerTitle = pickLangText(offer as Record<string, unknown>, "title", lang);
  const showOffer = Boolean(offer && offer.active === true && offerTitle);
  const offerSub = pickLangText(offer as Record<string, unknown>, "sub", lang);
  const offerCta = pickLangText(offer as Record<string, unknown>, "cta", lang) || dict.view;
  const offerHref = offer?.category
    ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(offer.category))}`
    : safeHref(offer?.cta_href, `/${lang}/shop`);

  const collectionsHeading =
    pickLangText(content.collections as Record<string, unknown>, "heading", lang) || dict.collectionsHeading;

  const colDefaults = [
    {
      href: `/${lang}/shop/evening`,
      img: "/img/banner-mobile.webp",
      title: lang === "ar" ? "سهرات" : "Evening",
      sub: lang === "ar" ? "فساتين جاهزة راقية" : "Refined ready-to-wear dresses",
      alt: lang === "ar" ? "صورة توضيحية لأثواب حرير شامبين وفحمي" : "Illustrative editorial image of champagne and charcoal silk thobes",
    },
    {
      href: `/${lang}/shop/embroidered`,
      img: "/img/detail-embroidery-600.webp",
      title: lang === "ar" ? "مطرز" : "Embroidered",
      sub: lang === "ar" ? "تطريز ذهبي شامبين ناعم" : "Fine champagne-gold threadwork",
      alt: lang === "ar" ? "تفاصيل تطريز ذهبي على حرير عاجي" : "Illustrative close-up of gold embroidery on warm ivory silk",
    },
    {
      href: `/${lang}/shop/floral`,
      img: "/img/hero-mobile.webp",
      title: lang === "ar" ? "زهري" : "Floral",
      sub: lang === "ar" ? "درجات عاجية وزهرية هادئة" : "Calm, airy seasonal palettes",
      alt: lang === "ar" ? "صورة توضيحية لثوب حرير عاجي محتشم" : "Illustrative editorial image of modest ivory silk thobe",
    },
    {
      href: `/${lang}/shop`,
      img: "/img/detail-crystal-600.webp",
      title: lang === "ar" ? "تشكيلة الكريستال" : "Crystal Edit",
      sub: lang === "ar" ? "لمسات لؤلؤ وكريستال" : "Pearl & crystal finishing",
      alt: lang === "ar" ? "تفاصيل الكريستال واللؤلؤ" : "Illustrative close-up of delicate crystal and pearl beadwork",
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
      sub: pickLangText(custom as Record<string, unknown>, "sub", lang) || def.sub,
      alt: pickLangText(custom as Record<string, unknown>, "image_alt", lang) || def.alt,
    };
  });

  const edDefaults: Array<{
    key: "tall" | "small1" | "small2" | "wide";
    cls: string;
    href: string;
    img: string;
    title: string;
    sub: string;
    cta: string;
    alt: string;
  }> = [
    {
      key: "tall",
      cls: "ed-tile ed-tile--tall",
      href: `/${lang}/shop/embroidered`,
      img: "/img/detail-silk.webp",
      title: lang === "ar" ? "الحرير والانسيابية" : "Silk & Drape",
      sub: lang === "ar" ? "ساتان ناعم بحافة ذهبية شامبين رقيقة." : "Soft flowing satin finished with fine champagne-gold selvedge lines.",
      cta: dict.explore,
      alt: lang === "ar" ? "تفاصيل قماش حرير عاجي وأسود" : "Illustrative close-up of draped warm ivory satin silk and obsidian silk",
    },
    {
      key: "small1",
      cls: "ed-tile ed-tile--small1",
      href: `/${lang}/shop/embroidered`,
      img: "/img/detail-embroidery.webp",
      title: lang === "ar" ? "التطريز الدقيق" : "Threadwork",
      sub: lang === "ar" ? "نقوش نباتية بخيوط ذهبية هادئة." : "Botanical motifs in restrained gold thread.",
      cta: dict.view,
      alt: lang === "ar" ? "تفاصيل التطريز الذهبي" : "Illustrative close-up of champagne-gold floral threadwork",
    },
    {
      key: "small2",
      cls: "ed-tile ed-tile--small2",
      href: `/${lang}/shop/evening`,
      img: "/img/detail-crystal.webp",
      title: lang === "ar" ? "تفاصيل الكريستال" : "Crystal Detail",
      sub: lang === "ar" ? "لمسات لؤلؤ وكريستال ناعمة." : "Subtle pearl and crystal finishing.",
      cta: dict.view,
      alt: lang === "ar" ? "تفاصيل الكريستال واللؤلؤ" : "Illustrative close-up of clear crystals and ivory pearl accents",
    },
    {
      key: "wide",
      cls: "ed-tile ed-tile--wide",
      href: `/${lang}/shop`,
      img: "/img/banner-desktop.webp",
      title: lang === "ar" ? "جاهزة للارتداء" : "Ready to Wear",
      sub: lang === "ar" ? "تُنفّذ داخل الدار من أقمشة مختارة في العزيزية، قطر." : "Crafted in-house from hand-picked fabrics and accessories in Al Aziziya, Qatar.",
      cta: dict.heroCta,
      alt: lang === "ar" ? "صورة توضيحية لأثواب حرير شامبين وفحمي" : "Illustrative image of champagne-beige and charcoal silk thobes",
    },
  ];

  const edTiles = edDefaults.map((def) => {
    const custom: TileContent | undefined = content.editorial?.[def.key];
    if (!custom) return { ...def, mobileImg: def.key === "wide" ? "/img/banner-mobile.webp" : "" };
    const desktopImg = custom.image_url?.trim() || "";
    const mobileImg = custom.image_mobile_url?.trim() || "";
    const hasCustomImg = Boolean(desktopImg || mobileImg);
    return {
      ...def,
      href: custom.category
        ? `/${lang}/shop/${encodeURIComponent(slugifyCategory(custom.category))}`
        : safeHref(custom.href, def.href),
      img: desktopImg || mobileImg || def.img,
      mobileImg: hasCustomImg ? mobileImg || desktopImg : def.key === "wide" ? "/img/banner-mobile.webp" : "",
      title: pickLangText(custom as Record<string, unknown>, "title", lang) || def.title,
      sub: pickLangText(custom as Record<string, unknown>, "sub", lang) || def.sub,
      cta: pickLangText(custom as Record<string, unknown>, "cta", lang) || def.cta,
      alt: pickLangText(custom as Record<string, unknown>, "image_alt", lang) || def.alt,
    };
  });

  return (
    <PageShell lang={lang} overlayHeader categories={categories}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd()) }}
      />

      {/* 1. Hero (subtle 3D silk veil strictly here) */}
      <section className="hero" id="top">
        <div className="hero-backdrop">
          {heroUsesCustomMedia ? (
            <picture>
              {heroMobileImg ? (
                <source media="(max-width: 819px)" srcSet={heroMobileSrc} />
              ) : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="hero-fallback-img"
                data-flip-ar={heroFlipAr ? "true" : "false"}
                style={heroImgStyle}
                src={heroDesktopSrc}
                alt={heroAlt}
                width={1344}
                height={756}
                fetchPriority="high"
                decoding="async"
              />
            </picture>
          ) : (
            <picture>
              <source media="(max-width: 819px)" type="image/webp" srcSet="/img/hero-mobile.webp" />
              <source type="image/webp" srcSet="/img/hero-desktop.webp" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="hero-fallback-img"
                data-flip-ar={heroFlipAr ? "true" : "false"}
                style={heroImgStyle}
                src="/img/hero-desktop.jpg"
                alt={heroAlt}
                width={1344}
                height={756}
                fetchPriority="high"
                decoding="async"
              />
            </picture>
          )}
        </div>
        <HeroSilk />
        <div className="hero-scrim" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-copy">
            <p className="hero-eyebrow">{heroEyebrow}</p>
            <h1 className="hero-title">{heroHeading}</h1>
            <p className="hero-sub">{heroSub}</p>
            <Link className="btn-solid" href={heroCtaHref}>
              {heroCta}
            </Link>
            <p className="hero-disclaimer">{dict.heroDisclaimer}</p>
          </div>
        </div>
      </section>

      {/* Trust & Fulfillment Strip */}
      <section className="trust-strip" aria-label={dict.trustPickupTitle}>
        <div className="container">
          <div className="trust-grid">
            <div className="trust-item">
              <span className="trust-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M3 9l2-5h14l2 5" />
                  <path d="M5 9v11h14V9" />
                  <path d="M9 20v-6h6v6" />
                </svg>
              </span>
              <div>
                <p className="trust-title">{dict.trustPickupTitle}</p>
                <p className="trust-sub">{dict.trustPickupSub}</p>
              </div>
            </div>
            <div className="trust-item">
              <span className="trust-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                </svg>
              </span>
              <div>
                <p className="trust-title">{dict.trustCodTitle}</p>
                <p className="trust-sub">{dict.trustCodSub}</p>
              </div>
            </div>
            <div className="trust-item">
              <span className="trust-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M12 2l2.6 6.2L21 9l-4.8 4.4L17.6 20 12 16.7 6.4 20l1.4-6.6L3 9l6.4-.8z" />
                </svg>
              </span>
              <div>
                <p className="trust-title">{dict.trustCraftTitle}</p>
                <p className="trust-sub">{dict.trustCraftSub}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. New Arrivals Preview */}
      <section className="section">
        <div className="container">
          <h2 className="section-heading">{dict.newArrivalsHeading}</h2>
          <div className="product-grid">
            {featured.map((p) => (
              <ProductCard key={p.id} product={p} lang={lang} />
            ))}
          </div>
          {isSampleMode ? <p className="sample-note">{dict.sampleNotice}</p> : null}
          <div className="center-action" style={{ gap: "0.75rem", flexWrap: "wrap" }}>
            <Link href={`/${lang}/new-arrivals`} className="btn-outline">
              {dict.navNewArrivals}
            </Link>
            <Link href={`/${lang}/shop`} className="btn-solid">
              {dict.viewAll}
            </Link>
          </div>
        </div>
      </section>

      {/* Live database offer banner (Qatar time auto start/end, MOCI licence) or optional legacy CMS offer */}
      {liveOffer ? (
        <section className="offer-band">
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
                <Link className="btn-solid" href={`/${lang}/offers`}>
                  {dict.viewOffers}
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
      ) : showOffer ? (
        <section className="offer-band">
          <div className="container">
            <div className="offer-tile">
              <div className="offer-copy">
                <h2 className="offer-title">{offerTitle}</h2>
                {offerSub ? <p className="offer-sub">{offerSub}</p> : null}
                <Link className="btn-solid" href={offerHref}>
                  {offerCta}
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
      ) : null}

      {/* 3. Editorial Grid */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="editorial-grid">
            {edTiles.map((tile) => (
              <Link key={tile.cls} className={tile.cls} href={tile.href}>
                <picture>
                  {tile.mobileImg ? (
                    <source media="(max-width: 899px)" srcSet={tile.mobileImg} />
                  ) : null}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={tile.img} alt={tile.alt} loading="lazy" decoding="async" />
                </picture>
                <div className="ed-overlay">
                  <h3 className="ed-title">{tile.title}</h3>
                  <p className="ed-sub">{tile.sub}</p>
                  <span className="ed-cta">
                    {tile.cta} {arrow}
                  </span>
                </div>
              </Link>
            ))}
          </div>
          <p className="section-caption">{dict.editorialCaption}</p>
        </div>
      </section>

      {/* 4. Curated Collections */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <h2 className="section-heading">{collectionsHeading}</h2>
          <div className="col-grid">
            {colTiles.map((tile, i) => (
              <Link key={i} className="col-tile" href={tile.href}>
                <picture>
                  {tile.mobileImg ? (
                    <source media="(max-width: 1023px)" srcSet={tile.mobileImg} />
                  ) : null}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={tile.img} alt={tile.alt} loading="lazy" decoding="async" />
                </picture>
                <div className="col-overlay">
                  <h3 className="col-title">{tile.title}</h3>
                  <p className="col-sub">{tile.sub}</p>
                  <span className="col-cta">
                    {dict.explore} {arrow}
                  </span>
                </div>
              </Link>
            ))}
          </div>
          <p className="section-caption">{dict.collectionsCaption}</p>
        </div>
      </section>
    </PageShell>
  );
}
