import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, slugifyCategory, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { categoryDisplayLabel, filterCatalog, loadCatalog } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ShopListing } from "@/components/ShopListing";

export const dynamic = "force-dynamic";

function humanizeSlug(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; category: string }>;
}): Promise<Metadata> {
  const { lang: raw, category } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  const snapshot = await loadCatalog();
  const slug = slugifyCategory(decodeURIComponent(category));
  const match = snapshot.categories.find((c) => c.slug === slug);
  const label = match ? categoryDisplayLabel(match, lang) : humanizeSlug(category);

  return buildPageMetadata({
    lang,
    path: `/shop/${encodeURIComponent(slug)}`,
    title:
      lang === "ar"
        ? `${label} | الثوب الميزع`
        : `${label} Collection | Thobe Al-Meeza`,
    description:
      lang === "ar"
        ? `استعرضي تشكيلة ${label} من الأثواب والفساتين النسائية الجاهزة لدى الثوب الميزع في العزيزية، قطر.`
        : `Explore ready-made ${label} women's thobes and dresses from Thobe Al-Meeza in Al Aziziya, Qatar.`,
  });
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang: raw, category } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const sp = await searchParams;
  const str = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) || "";

  const snapshot = await loadCatalog();
  const catSlug = slugifyCategory(decodeURIComponent(category));
  const catDef = snapshot.categories.find((c) => c.slug === catSlug);
  const catLabel = catDef ? categoryDisplayLabel(catDef, lang) : humanizeSlug(category);

  // Renders HTTP 200 with clean empty state when a category currently has 0 products
  const result = filterCatalog(
    snapshot.products,
    {
      q: str("q"),
      category: catSlug,
      size: str("size"),
      minPrice: str("minPrice"),
      maxPrice: str("maxPrice"),
      sort: str("sort"),
      page: str("page"),
    },
    snapshot.categories
  );

  return (
    <PageShell lang={lang}>
      <ShopListing
        lang={lang}
        title={catLabel}
        subtitle={
          lang === "ar"
            ? `أثواب وفساتين جاهزة ضمن تصنيف ${catLabel}.`
            : `Ready-made pieces in the ${catLabel} category.`
        }
        basePath={`/${lang}/shop/${encodeURIComponent(catSlug)}`}
        lockedCategory={catSlug}
        categories={snapshot.categories}
        result={result}
        isSampleMode={snapshot.isSampleMode}
        loadError={snapshot.loadError}
        breadcrumbs={[
          { label: dict.navHome, href: `/${lang}` },
          { label: dict.navShop, href: `/${lang}/shop` },
          { label: catLabel },
        ]}
      />
    </PageShell>
  );
}
