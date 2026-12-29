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
  params: Promise<{ lang: string; category: string; subcategory: string }>;
}): Promise<Metadata> {
  const { lang: raw, category, subcategory } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  const snapshot = await loadCatalog();
  const catSlug = slugifyCategory(decodeURIComponent(category));
  const subSlug = slugifyCategory(decodeURIComponent(subcategory));
  const catDef = snapshot.categories.find((c) => c.slug === catSlug);
  const subDef = catDef?.children?.find((s) => s.slug === subSlug);
  const catLabel = catDef ? categoryDisplayLabel(catDef, lang) : humanizeSlug(category);
  const subLabel = subDef ? categoryDisplayLabel(subDef, lang) : humanizeSlug(subcategory);

  return buildPageMetadata({
    lang,
    path: `/shop/${encodeURIComponent(catSlug)}/${encodeURIComponent(subSlug)}`,
    title:
      lang === "ar"
        ? `${subLabel} — ${catLabel} | الثوب الميزع`
        : `${subLabel} — ${catLabel} | Thobe Al-Meeza`,
    description:
      lang === "ar"
        ? `تصفحي تشكيلة ${subLabel} ضمن ${catLabel} من الأثواب والفساتين النسائية الجاهزة لدى الثوب الميزع في العزيزية، قطر.`
        : `Explore ready-made ${subLabel} dresses under ${catLabel} at Thobe Al-Meeza in Al Aziziya, Qatar.`,
  });
}

export default async function SubcategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; category: string; subcategory: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang: raw, category, subcategory } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const sp = await searchParams;
  const str = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) || "";

  const snapshot = await loadCatalog();
  const catSlug = slugifyCategory(decodeURIComponent(category));
  const subSlug = slugifyCategory(decodeURIComponent(subcategory));
  const catDef = snapshot.categories.find((c) => c.slug === catSlug);
  const subDef = catDef?.children?.find((s) => s.slug === subSlug);
  const catLabel = catDef ? categoryDisplayLabel(catDef, lang) : humanizeSlug(category);
  const subLabel = subDef ? categoryDisplayLabel(subDef, lang) : humanizeSlug(subcategory);

  const result = filterCatalog(
    snapshot.products,
    {
      q: str("q"),
      category: catSlug,
      subcategory: subSlug,
      size: str("size"),
      minPrice: str("minPrice"),
      maxPrice: str("maxPrice"),
      sort: str("sort"),
      page: str("page"),
    },
    snapshot.categories
  );

  return (
    <PageShell lang={lang} categories={snapshot.categories}>
      <ShopListing
        lang={lang}
        title={subLabel}
        subtitle={
          lang === "ar"
            ? `${catLabel} / ${subLabel} — أثواب وفساتين جاهزة.`
            : `Ready-made ${subLabel} pieces in ${catLabel}.`
        }
        basePath={`/${lang}/shop/${encodeURIComponent(catSlug)}/${encodeURIComponent(subSlug)}`}
        lockedCategory={catSlug}
        lockedSubcategory={subSlug}
        categories={snapshot.categories}
        result={result}
        isSampleMode={snapshot.isSampleMode}
        loadError={snapshot.loadError}
        breadcrumbs={[
          { label: dict.navHome, href: `/${lang}` },
          { label: dict.navShop, href: `/${lang}/shop` },
          { label: catLabel, href: `/${lang}/shop/${encodeURIComponent(catSlug)}` },
          { label: subLabel },
        ]}
      />
    </PageShell>
  );
}
