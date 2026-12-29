"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { CategoryDef, SortKey } from "@/lib/catalog";

interface Props {
  lang: Lang;
  basePath: string; // e.g. "/en/shop" or "/en/shop/evening"
  lockedCategory?: string; // slug when inside /shop/[category] or /shop/[category]/[subcategory]
  lockedSubcategory?: string;
  categories: CategoryDef[];
  availableSizes: string[];
  applied: {
    q: string;
    category: string;
    subcategory?: string;
    size: string;
    minPrice: string;
    maxPrice: string;
    sort: SortKey;
  };
  total: number;
}

export function ShopFilters({
  lang,
  basePath,
  lockedCategory,
  lockedSubcategory,
  categories,
  availableSizes,
  applied,
  total,
}: Props) {
  const dict = getDict(lang);
  const router = useRouter();
  const [q, setQ] = useState(applied.q);
  const [category, setCategory] = useState(lockedCategory || applied.category);
  const [size, setSize] = useState(applied.size);
  const [minPrice, setMinPrice] = useState(applied.minPrice);
  const [maxPrice, setMaxPrice] = useState(applied.maxPrice);
  const [sort, setSort] = useState<SortKey>(applied.sort);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => {
      if (mq.matches) setFiltersOpen(true);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const navigateWith = (next: {
    q?: string;
    category?: string;
    size?: string;
    minPrice?: string;
    maxPrice?: string;
    sort?: string;
  }) => {
    const sp = new URLSearchParams();
    if (next.q?.trim()) sp.set("q", next.q.trim());
    if (!lockedCategory && next.category?.trim()) sp.set("category", next.category.trim());
    if (next.size?.trim()) sp.set("size", next.size.trim());
    if (next.minPrice?.trim()) sp.set("minPrice", next.minPrice.trim());
    if (next.maxPrice?.trim()) sp.set("maxPrice", next.maxPrice.trim());
    if (next.sort && next.sort !== "newest") sp.set("sort", next.sort);
    const qs = sp.toString();
    router.push(`${basePath}${qs ? `?${qs}` : ""}`);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigateWith({ q, category, size, minPrice, maxPrice, sort });
  };

  const activeCount = [
    applied.q,
    !lockedCategory ? applied.category : "",
    applied.size,
    applied.minPrice,
    applied.maxPrice,
    applied.sort !== "newest" ? applied.sort : "",
  ].filter(Boolean).length;
  const hasFilters = activeCount > 0;

  return (
    <div className="shop-filters-wrap">
      {/* Category link tabs (real page routes) */}
      <nav className="tabs-row" aria-label={dict.categoryLabel}>
        <Link
          href={`/${lang}/shop`}
          className="tab-btn"
          aria-pressed={!lockedCategory && !applied.category}
        >
          {dict.allCategories}
        </Link>
        {categories.map((cat) => {
          const label = lang === "ar" ? cat.label_ar || cat.label_en : cat.label_en || cat.label_ar;
          const active = (lockedCategory || applied.category) === cat.slug;
          return (
            <Link
              key={cat.slug}
              href={`/${lang}/shop/${encodeURIComponent(cat.slug)}`}
              className="tab-btn"
              aria-pressed={active && !lockedSubcategory}
            >
              {label}
            </Link>
          );
        })}
      </nav>

      {(() => {
        const parentCat = lockedCategory ? categories.find((c) => c.slug === lockedCategory) : null;
        const subs = parentCat?.children || [];
        if (!parentCat || !subs.length) return null;
        return (
          <nav className="subtabs-row" aria-label={dict.subcategoriesLabel}>
            <Link
              href={`/${lang}/shop/${encodeURIComponent(parentCat.slug)}`}
              className="subtab-btn"
              aria-pressed={!lockedSubcategory}
            >
              {dict.allCategories}
            </Link>
            {subs.map((sub) => {
              const sLabel = lang === "ar" ? sub.label_ar || sub.label_en : sub.label_en || sub.label_ar;
              return (
                <Link
                  key={sub.slug}
                  href={`/${lang}/shop/${encodeURIComponent(parentCat.slug)}/${encodeURIComponent(sub.slug)}`}
                  className="subtab-btn"
                  aria-pressed={lockedSubcategory === sub.slug}
                >
                  {sLabel}
                </Link>
              );
            })}
          </nav>
        );
      })()}

      {/* URL-synced filter form (collapsible on mobile, always open on desktop) */}
      <details
        className="shop-filter-details"
        open={filtersOpen}
        onToggle={(e) => setFiltersOpen((e.currentTarget as HTMLDetailsElement).open)}
      >
        <summary className="shop-filter-summary">
          <span className="shop-filter-summary-label">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="7" y1="12" x2="17" y2="12" />
              <line x1="10" y1="18" x2="14" y2="18" />
            </svg>
            {dict.filterAndSort}
            {activeCount > 0 ? (
              <span className="shop-filter-badge">{dict.activeFiltersCount(activeCount)}</span>
            ) : null}
          </span>
          <span className="shop-filter-chev" aria-hidden="true" />
        </summary>
        <form className="shop-filter-form" method="get" action={basePath} onSubmit={onSubmit}>
        <div className="shop-filter-field shop-filter-field--wide">
          <label htmlFor="sf-q">{dict.searchLabel}</label>
          <input
            id="sf-q"
            name="q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={dict.searchPlaceholder}
          />
        </div>

        {!lockedCategory ? (
          <div className="shop-filter-field">
            <label htmlFor="sf-cat">{dict.categoryLabel}</label>
            <select
              id="sf-cat"
              name="category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                navigateWith({ q, category: e.target.value, size, minPrice, maxPrice, sort });
              }}
            >
              <option value="">{dict.allCategories}</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {lang === "ar" ? c.label_ar || c.label_en : c.label_en || c.label_ar}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="shop-filter-field">
          <label htmlFor="sf-size">{dict.sizeLabel}</label>
          <select
            id="sf-size"
            name="size"
            value={size}
            onChange={(e) => {
              setSize(e.target.value);
              navigateWith({ q, category, size: e.target.value, minPrice, maxPrice, sort });
            }}
          >
            <option value="">{dict.allSizes}</option>
            {availableSizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="shop-filter-field shop-filter-field--num">
          <label htmlFor="sf-min">{dict.minPriceLabel}</label>
          <input
            id="sf-min"
            name="minPrice"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            placeholder="0"
          />
        </div>

        <div className="shop-filter-field shop-filter-field--num">
          <label htmlFor="sf-max">{dict.maxPriceLabel}</label>
          <input
            id="sf-max"
            name="maxPrice"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="2000"
          />
        </div>

        <div className="shop-filter-field">
          <label htmlFor="sf-sort">{dict.sortLabel}</label>
          <select
            id="sf-sort"
            name="sort"
            value={sort}
            onChange={(e) => {
              const nextSort = e.target.value as SortKey;
              setSort(nextSort);
              navigateWith({ q, category, size, minPrice, maxPrice, sort: nextSort });
            }}
          >
            <option value="newest">{dict.sortNewest}</option>
            <option value="price_asc">{dict.sortPriceAsc}</option>
            <option value="price_desc">{dict.sortPriceDesc}</option>
            <option value="name_asc">{dict.sortNameAsc}</option>
          </select>
        </div>

        <div className="shop-filter-actions">
          <button type="submit" className="btn-solid" style={{ minHeight: 40, padding: "0.45rem 1.25rem", fontSize: "0.74rem" }}>
            {dict.applyFilters}
          </button>
          {hasFilters ? (
            <Link href={basePath} className="btn-outline" style={{ minHeight: 40, padding: "0.45rem 1rem", fontSize: "0.74rem" }}>
              {dict.clearFilters}
            </Link>
          ) : null}
        </div>
      </form>
      </details>

      <div className="shop-meta-row">
        <p className="shop-count">{dict.resultsCount(total)}</p>
        <p className="shop-share-hint">{dict.shareHint}</p>
      </div>
    </div>
  );
}
