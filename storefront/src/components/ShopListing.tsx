import Link from "next/link";
import { whatsappUrl, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import {
  buildQueryString,
  type CategoryDef,
  type FilteredCatalogResult,
} from "@/lib/catalog";
import { ProductCard } from "./ProductCard";
import { ShopFilters } from "./ShopFilters";

export function ShopListing({
  lang,
  title,
  subtitle,
  basePath,
  lockedCategory,
  lockedSubcategory,
  categories,
  result,
  isSampleMode,
  loadError,
  breadcrumbs,
}: {
  lang: Lang;
  title: string;
  subtitle: string;
  basePath: string;
  lockedCategory?: string;
  lockedSubcategory?: string;
  categories: CategoryDef[];
  result: FilteredCatalogResult;
  isSampleMode: boolean;
  loadError: boolean;
  breadcrumbs: Array<{ label: string; href?: string }>;
}) {
  const dict = getDict(lang);
  const { items, total, page, totalPages, availableSizes, applied } = result;
  const pageHref = (p: number) =>
    `${basePath}${buildQueryString({
      q: applied.q,
      category: lockedCategory ? "" : applied.category,
      size: applied.size,
      minPrice: applied.minPrice,
      maxPrice: applied.maxPrice,
      sort: applied.sort,
      page: p,
    })}`;

  return (
    <section className="section page-section">
      <div className="container">
        <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
          {breadcrumbs.map((b, i) => (
            <span key={b.label}>
              {i > 0 ? <span className="bc-sep" aria-hidden="true">/</span> : null}
              {b.href ? <Link href={b.href}>{b.label}</Link> : <span aria-current="page">{b.label}</span>}
            </span>
          ))}
        </nav>

        <header className="page-head">
          <h1 className="page-title">{title}</h1>
          <p className="page-lead">{subtitle}</p>
        </header>

        <ShopFilters
          lang={lang}
          basePath={basePath}
          lockedCategory={lockedCategory}
          lockedSubcategory={lockedSubcategory}
          categories={categories}
          availableSizes={availableSizes}
          applied={applied}
          total={total}
        />

        {loadError ? (
          <div className="empty-panel">
            <p className="empty-state">
              {lang === "ar"
                ? "تعذّر تحميل المنتجات حالياً. يُرجى مراسلتنا عبر واتساب."
                : "Unable to load products right now. Please message us on WhatsApp."}
            </p>
            <div className="center-action" style={{ marginTop: "1rem" }}>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="btn-solid">
                {dict.messageWhatsapp}
              </a>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-panel">
            <h2 className="empty-heading">{dict.emptyTitle}</h2>
            <p className="empty-state">
              {lockedCategory && !applied.q && !applied.size && !applied.minPrice && !applied.maxPrice
                ? dict.emptyCategoryBody
                : dict.emptyFilterBody}
            </p>
            <div className="center-action" style={{ gap: "0.75rem", flexWrap: "wrap", marginTop: "1.25rem" }}>
              <Link href={`/${lang}/shop`} className="btn-solid">
                {dict.browseAll}
              </Link>
              <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="btn-outline">
                {dict.messageWhatsapp}
              </a>
            </div>
          </div>
        ) : (
          <div className="product-grid">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} lang={lang} />
            ))}
          </div>
        )}

        {isSampleMode ? <p className="sample-note">{dict.sampleNotice}</p> : null}

        {totalPages > 1 ? (
          <nav className="pagination" aria-label={lang === "ar" ? "ترقيم الصفحات" : "Pagination"}>
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="btn-outline">
                {dict.prevPage}
              </Link>
            ) : (
              <span className="btn-outline is-disabled" aria-disabled="true">
                {dict.prevPage}
              </span>
            )}
            <span className="pagination-status">{dict.pageOf(page, totalPages)}</span>
            {page < totalPages ? (
              <Link href={pageHref(page + 1)} className="btn-outline">
                {dict.nextPage}
              </Link>
            ) : (
              <span className="btn-outline is-disabled" aria-disabled="true">
                {dict.nextPage}
              </span>
            )}
          </nav>
        ) : null}
      </div>
    </section>
  );
}
