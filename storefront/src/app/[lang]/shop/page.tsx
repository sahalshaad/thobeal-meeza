import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { filterCatalog, loadCatalog } from "@/lib/catalog";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ShopListing } from "@/components/ShopListing";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/shop",
    title:
      lang === "ar"
        ? "معرض التصاميم | الثوب الميزع"
        : "Design Gallery | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "تصفحي معرض تصاميم الأثواب والفساتين النسائية للتفصيل حسب الطلب في الثوب الميزع، العزيزية، قطر."
        : "Browse custom women's thobe and dress designs at Thobe Al-Meeza in Al Aziziya, Qatar. Filter by category, starting price, and style.",
  });
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const sp = await searchParams;
  const str = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) || "";

  const snapshot = await loadCatalog();
  const result = filterCatalog(
    snapshot.products,
    {
      q: str("q"),
      category: str("category"),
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
        title={dict.shopTitle}
        subtitle={dict.shopSubtitle}
        basePath={`/${lang}/shop`}
        categories={snapshot.categories}
        result={result}
        isSampleMode={snapshot.isSampleMode}
        loadError={snapshot.loadError}
        breadcrumbs={[
          { label: dict.navHome, href: `/${lang}` },
          { label: dict.navShop },
        ]}
      />
    </PageShell>
  );
}
