"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { CategoryDef, ProductRecord } from "@/lib/catalog";
import { ProductCard } from "./ProductCard";

export function SignaturePieces({
  lang,
  products,
  categories,
  isSampleMode,
}: {
  lang: Lang;
  products: ProductRecord[];
  categories: CategoryDef[];
  isSampleMode: boolean;
}) {
  const dict = getDict(lang);
  const arrowChar = lang === "ar" ? "←" : "→";

  const tabs = useMemo(() => {
    const list: Array<{ key: string; label: string }> = [
      { key: "all", label: dict.allCategories },
      { key: "new", label: dict.navNewArrivals },
    ];
    for (const c of categories.slice(0, 4)) {
      list.push({
        key: `cat:${c.slug}`,
        label: lang === "ar" ? c.label_ar || c.label_en : c.label_en || c.label_ar,
      });
    }
    return list;
  }, [categories, dict.allCategories, dict.navNewArrivals, lang]);

  const [activeTab, setActiveTab] = useState("all");

  const visible = useMemo(() => {
    if (activeTab === "new") return products.filter((p) => p.is_new_arrival).slice(0, 5);
    if (activeTab.startsWith("cat:")) {
      const slug = activeTab.slice(4);
      return products.filter((p) => p.category_slug === slug).slice(0, 5);
    }
    return products.slice(0, 5);
  }, [activeTab, products]);

  return (
    <section className="lux-section" id="signature-pieces">
      <div className="container">
        <div className="lux-section-head">
          <div>
            <p className="lux-label">{dict.featuredLabel}</p>
            <h2 className="lux-heading">{dict.signatureHeading}</h2>
          </div>

          <div className="lux-filter-pills" role="tablist" aria-label={dict.categoryLabel}>
            {tabs.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`lux-tab-pill${selected ? " is-active" : ""}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lux-sig-grid" key={activeTab}>
          {visible.slice(0, 2).map((p, idx) => (
            <div className="lux-stagger" style={{ "--stagger": idx } as React.CSSProperties} key={p.id}>
              <ProductCard product={p} lang={lang} />
            </div>
          ))}

          {/* Signature editorial statement cell matching reference-ui.pdf */}
          <div className="lux-sig-promo lux-stagger" style={{ "--stagger": 2 } as React.CSSProperties}>
            <h3 className="lux-sig-promo-title">{dict.craftedTitle}</h3>
            <p className="lux-sig-promo-sub">{dict.craftedSub}</p>
            <Link href={`/${lang}/shop`} className="lux-pill-btn lux-pill-btn--sm">
              <span>{dict.shopNow}</span>
              <span className="lux-pill-arrow" aria-hidden="true">
                {arrowChar}
              </span>
            </Link>
          </div>

          {visible.slice(2, 5).map((p, idx) => (
            <div className="lux-stagger" style={{ "--stagger": idx + 3 } as React.CSSProperties} key={p.id}>
              <ProductCard product={p} lang={lang} />
            </div>
          ))}
        </div>

        {visible.length === 0 ? (
          <div className="lux-empty-inline">
            <p>{dict.emptyCategoryBody}</p>
          </div>
        ) : null}

        {isSampleMode ? <p className="sample-note">{dict.sampleNotice}</p> : null}
      </div>
    </section>
  );
}
