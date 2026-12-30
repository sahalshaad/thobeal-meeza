"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SITE, whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { CategoryDef } from "@/lib/catalog";
import { useWishlist } from "./WishlistProvider";
import { useCart } from "./CartProvider";

export function SiteHeader({
  lang,
  overlay = false,
  categories = [],
}: {
  lang: Lang;
  overlay?: boolean;
  categories?: CategoryDef[];
}) {
  const dict = getDict(lang);
  const pathname = usePathname() || `/${lang}`;
  const searchParams = useSearchParams();
  const router = useRouter();
  const { count } = useWishlist();
  const { count: bagCount, openDrawer: openBag } = useCart();

  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shopDropOpen, setShopDropOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncPromoOffset = () => {
      const promo = document.querySelector(".promo-bar") as HTMLElement | null;
      const h = promo ? Math.ceil(promo.getBoundingClientRect().height) : 0;
      document.documentElement.style.setProperty("--promo-h", `${h}px`);
    };
    syncPromoOffset();
    const promo = document.querySelector(".promo-bar");
    const ro = promo && typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncPromoOffset) : null;
    if (promo && ro) ro.observe(promo);
    window.addEventListener("resize", syncPromoOffset, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncPromoOffset);
    };
  }, []);

  useEffect(() => {
    if (!overlay) {
      setScrolled(true);
      return;
    }
    const sync = () => setScrolled(window.scrollY > 36);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, [overlay]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setMenuOpen(false);
        setShopDropOpen(false);
        desktopSearchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const otherLang: Lang = lang === "ar" ? "en" : "ar";
  const pathWithoutLang = pathname.replace(/^\/(en|ar)(?=\/|$)/, "") || "";
  const qs = searchParams?.toString();
  const switchHref = `/${otherLang}${pathWithoutLang}${qs ? `?${qs}` : ""}`;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    setSearchOpen(false);
    setMenuOpen(false);
    searchInputRef.current?.blur();
    desktopSearchInputRef.current?.blur();
    router.push(clean ? `/${lang}/shop?q=${encodeURIComponent(clean)}` : `/${lang}/shop`);
  };

  /* From Uiverse.io by garerim - https://uiverse.io/garerim/rare-moth-56
   * MIT License, Copyright (c) garerim (Matheo GARERI)
   */
  const searchSvg = (
    <svg
      className="uiv-search-icon"
      fill="#000000"
      width="18"
      height="18"
      viewBox="0 0 1920 1920"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M790.588 1468.235c-373.722 0-677.647-303.924-677.647-677.647 0-373.722 303.925-677.647 677.647-677.647 373.723 0 677.647 303.925 677.647 677.647 0 373.723-303.924 677.647-677.647 677.647Zm596.781-160.715c120.396-138.692 193.807-319.285 193.807-516.932C1581.176 354.748 1226.428 0 790.588 0S0 354.748 0 790.588s354.748 790.588 790.588 790.588c197.647 0 378.24-73.411 516.932-193.807l516.028 516.142 79.963-79.963-516.142-516.028Z"
        fillRule="evenodd"
      />
    </svg>
  );

  const searchPlaceholderShort = lang === "ar" ? "بحث" : "Search";

  return (
    <>
      <header
        className={`site-header${overlay ? "" : " site-header--solid"}${scrolled ? " is-scrolled" : ""}${searchOpen ? " is-searching" : ""}`}
        id="site-header"
      >
        <div className="nav-grid">
          <div className="nav-left">
            <button
              type="button"
              className="menu-btn"
              aria-expanded={menuOpen}
              aria-controls="menu-drawer"
              aria-label={dict.openMenu}
              onClick={() => {
                setSearchOpen(false);
                setShopDropOpen(false);
                setMenuOpen(true);
              }}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <line x1="3" y1="8" x2="21" y2="8" />
                <line x1="3" y1="16" x2="21" y2="16" />
              </svg>
            </button>

            <nav className="nav-links" aria-label={lang === "ar" ? "التنقل الرئيسي" : "Primary navigation"}>
              <div
                className="nav-drop-wrap"
                onMouseEnter={() => setShopDropOpen(true)}
                onMouseLeave={() => setShopDropOpen(false)}
              >
                <Link
                  href={`/${lang}/shop`}
                  aria-haspopup="true"
                  aria-expanded={shopDropOpen}
                  onFocus={() => setShopDropOpen(true)}
                >
                  {dict.navShop}
                </Link>
                {shopDropOpen ? (
                  <div className="nav-drop-menu" role="menu">
                    <div className="nav-drop-col">
                      <Link href={`/${lang}/shop`} className="nav-drop-all" onClick={() => setShopDropOpen(false)}>
                        {dict.browseAll}
                      </Link>
                      <Link href={`/${lang}/new-arrivals`} className="nav-drop-cat" onClick={() => setShopDropOpen(false)}>
                        {dict.navNewArrivals}
                      </Link>
                      {categories.map((cat) => {
                        const label = lang === "ar" ? cat.label_ar || cat.label_en : cat.label_en || cat.label_ar;
                        return (
                          <div key={cat.slug} className="nav-drop-group">
                            <Link
                              href={`/${lang}/shop/${encodeURIComponent(cat.slug)}`}
                              className="nav-drop-cat"
                              onClick={() => setShopDropOpen(false)}
                            >
                              {label}
                            </Link>
                            {cat.children && cat.children.length > 0 ? (
                              <div className="nav-drop-subs">
                                {cat.children.map((sub) => {
                                  const subLabel = lang === "ar" ? sub.label_ar || sub.label_en : sub.label_en || sub.label_ar;
                                  return (
                                    <Link
                                      key={sub.slug}
                                      href={`/${lang}/shop/${encodeURIComponent(cat.slug)}/${encodeURIComponent(sub.slug)}`}
                                      onClick={() => setShopDropOpen(false)}
                                    >
                                      {subLabel}
                                    </Link>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
              <Link href={`/${lang}/fabrics`}>{dict.navFabrics}</Link>
              <Link href={`/${lang}/book-appointment`}>{lang === "ar" ? "حجز موعد" : "Book Visit"}</Link>
              <Link href={`/${lang}/offers`}>{dict.navOffers}</Link>
            </nav>

            <Link
              className="lang-link lang-link--mobile"
              href={switchHref}
              hrefLang={otherLang}
              lang={otherLang}
              aria-label={dict.switchLangAria}
            >
              {dict.switchLangLabel}
            </Link>
          </div>

          <Link className="nav-brand" href={`/${lang}`}>
            {lang === "ar" ? SITE.brandAr : SITE.brandEn}
          </Link>

          <div className="nav-right">
            <nav className="nav-util-links" aria-label={lang === "ar" ? "روابط مساعدة" : "Utility navigation"}>
              <Link href={`/${lang}/orders`}>{dict.navOrders}</Link>
              <Link href={`/${lang}/contact`}>{dict.navContact}</Link>
            </nav>

            {/* Desktop inline expanding search pill (Uiverse by garerim) */}
            <form className="uiv-search-wrap uiv-search-desktop" onSubmit={handleSearch} role="search">
              <label className="sr-only" htmlFor="header-search-desktop">
                {dict.openSearch}
              </label>
              <input
                ref={desktopSearchInputRef}
                id="header-search-desktop"
                type="search"
                name="q"
                className={`uiv-search-input${query.trim() ? " has-value" : ""}`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholderShort}
                autoComplete="off"
                enterKeyHint="search"
              />
              {searchSvg}
            </form>

            <Link
              className="lang-link lang-link--desktop"
              href={switchHref}
              hrefLang={otherLang}
              lang={otherLang}
              aria-label={dict.switchLangAria}
            >
              {dict.switchLangLabel}
            </Link>

            {/* Mobile compact search trigger */}
            <button
              type="button"
              className="icon-btn uiv-search-mobile-btn"
              aria-expanded={searchOpen}
              aria-controls="header-search-mobile-bar"
              aria-label={dict.openSearch}
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen(true);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <line x1="16.5" y1="16.5" x2="21" y2="21" />
              </svg>
            </button>

            <Link className="icon-btn" href={`/${lang}/wishlist`} aria-label={dict.wishlist}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                <path d="M12 20s-7.5-4.7-9.2-9.2C1.7 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.3 3.3 4.2 6.3C19.5 15.3 12 20 12 20z" />
              </svg>
              {count > 0 ? <span className="icon-count">{count}</span> : null}
            </Link>

            <button
              type="button"
              className="icon-btn bag-trigger lux-bag-pill"
              aria-label={dict.bagTitle}
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen(false);
                openBag();
              }}
            >
              <span className="lux-bag-label">{dict.myBagLabel}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
              {bagCount > 0 ? <span className="icon-count">{bagCount}</span> : null}
            </button>
          </div>
        </div>

        {/* Mobile inline expanding search bar (replaces header row while open) */}
        <div
          className={`uiv-search-mobile-bar${searchOpen ? " is-open" : ""}`}
          id="header-search-mobile-bar"
          aria-hidden={!searchOpen}
        >
          <form className="uiv-search-wrap uiv-search-mobile-form" onSubmit={handleSearch} role="search">
            <label className="sr-only" htmlFor="header-search-mobile">
              {dict.openSearch}
            </label>
            <input
              ref={searchInputRef}
              id="header-search-mobile"
              type="search"
              name="q"
              className="uiv-search-input uiv-search-input--mobile"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholderShort}
              autoComplete="off"
              enterKeyHint="search"
            />
            {searchSvg}
          </form>
          <button
            type="button"
            className="drawer-close"
            aria-label={dict.close}
            onClick={() => {
              setSearchOpen(false);
              searchInputRef.current?.blur();
            }}
          >
            &times;
          </button>
        </div>
      </header>

      {menuOpen ? (
        <div
          className="drawer"
          id="menu-drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div className="drawer-panel">
            <div className="drawer-head">
              <p className="drawer-title">{dict.menu}</p>
              <button type="button" className="drawer-close" aria-label={dict.close} onClick={() => setMenuOpen(false)}>
                &times;
              </button>
            </div>
            <nav className="drawer-nav" aria-label={lang === "ar" ? "تنقل الجوال" : "Mobile navigation"}>
              <Link href={`/${lang}`} onClick={() => setMenuOpen(false)}>{dict.navHome}</Link>
              <Link href={`/${lang}/shop`} onClick={() => setMenuOpen(false)}>{dict.navShop}</Link>
              {categories.map((cat) => {
                const label = lang === "ar" ? cat.label_ar || cat.label_en : cat.label_en || cat.label_ar;
                return (
                  <div key={cat.slug} className="drawer-cat-block">
                    <Link
                      href={`/${lang}/shop/${encodeURIComponent(cat.slug)}`}
                      className="drawer-cat-link"
                      onClick={() => setMenuOpen(false)}
                    >
                      {label}
                    </Link>
                    {cat.children && cat.children.length > 0 ? (
                      <div className="drawer-sub-links">
                        {cat.children.map((sub) => {
                          const subLabel = lang === "ar" ? sub.label_ar || sub.label_en : sub.label_en || sub.label_ar;
                          return (
                            <Link
                              key={sub.slug}
                              href={`/${lang}/shop/${encodeURIComponent(cat.slug)}/${encodeURIComponent(sub.slug)}`}
                              onClick={() => setMenuOpen(false)}
                            >
                              {subLabel}
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <Link href={`/${lang}/fabrics`} onClick={() => setMenuOpen(false)}>{dict.navFabrics}</Link>
              <Link href={`/${lang}/book-appointment`} onClick={() => setMenuOpen(false)}>{lang === "ar" ? "حجز موعد" : "Book Visit"}</Link>
              <Link href={`/${lang}/offers`} onClick={() => setMenuOpen(false)}>{dict.navOffers}</Link>
              <Link href={`/${lang}/new-arrivals`} onClick={() => setMenuOpen(false)}>{dict.navNewArrivals}</Link>
              <Link href={`/${lang}/cart`} onClick={() => setMenuOpen(false)}>{dict.navBag}</Link>
              <Link href={`/${lang}/orders`} onClick={() => setMenuOpen(false)}>{dict.navOrders}</Link>
              <Link href={`/${lang}/wishlist`} onClick={() => setMenuOpen(false)}>{dict.navWishlist}</Link>
              <Link href={`/${lang}/about`} onClick={() => setMenuOpen(false)}>{dict.navAbout}</Link>
              <Link href={`/${lang}/contact`} onClick={() => setMenuOpen(false)}>{dict.navContact}</Link>
              <Link href={`/${lang}/privacy`} onClick={() => setMenuOpen(false)}>{dict.navPrivacy}</Link>
              <Link href={switchHref} hrefLang={otherLang} lang={otherLang} onClick={() => setMenuOpen(false)}>
                {lang === "ar" ? "English" : "العربية"}
              </Link>
            </nav>
            <div className="drawer-meta">
              <span>{lang === "ar" ? SITE.addressAr : SITE.addressEn}</span>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" dir="ltr">
                {SITE.phoneDisplay}
              </a>
              <a href={`https://instagram.com/${SITE.instagram}`} target="_blank" rel="noopener noreferrer" dir="ltr">
                @{SITE.instagram}
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
