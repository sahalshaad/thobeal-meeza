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
    path: "/new-arrivals",
    title: lang === "ar" ? "أحدث التصاميم | الثوب الميزع" : "New Designs | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "أحدث تصاميم الأثواب والفساتين النسائية للتفصيل حسب الطلب لدى الثوب الميزع في العزيزية، قطر."
        : "Latest custom women's thobe and dress designs added at Thobe Al-Meeza in Al Aziziya, Qatar.",
  });
}

export default async function NewArrivalsPage({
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
  const newArrivalItems = snapshot.products.filter((p) => p.is_new_arrival);
  const result = filterCatalog(
    newArrivalItems,
    {
      q: str("q"),
      category: str("category"),
      size: str("size"),
      minPrice: str("minPrice"),
      maxPrice: str("maxPrice"),
      sort: str("sort") || "newest",
      page: str("page"),
    },
    snapshot.categories
  );

  return (
    <PageShell lang={lang}>
      <ShopListing
        lang={lang}
        title={dict.newArrivalsHeading}
        subtitle={
          lang === "ar"
            ? "أحدث التصاميم المضافة للتفصيل داخل الدار."
            : "The newest designs added for custom tailoring in our atelier."
        }
        basePath={`/${lang}/new-arrivals`}
        categories={snapshot.categories}
        result={result}
        isSampleMode={snapshot.isSampleMode}
        loadError={snapshot.loadError}
        breadcrumbs={[
          { label: dict.navHome, href: `/${lang}` },
          { label: dict.navNewArrivals },
        ]}
      />
    </PageShell>
  );
}
