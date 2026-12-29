import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE, formatQar, isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import {
  categoryDisplayLabel,
  getProductBySlug,
  productDescription,
  productDisplayName,
} from "@/lib/catalog";
import { breadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { ProductCard } from "@/components/ProductCard";
import { ProductDetailClient } from "@/components/ProductDetailClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>;
}): Promise<Metadata> {
  const { lang: raw, slug } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  const { product } = await getProductBySlug(decodeURIComponent(slug));
  if (!product) {
    return {
      title: lang === "ar" ? "المنتج غير موجود | الثوب الميزع" : "Product Not Found | Thobe Al-Meeza",
      robots: { index: false, follow: false },
    };
  }
  const name = productDisplayName(product, lang);
  const desc =
    productDescription(product, lang) ||
    (lang === "ar"
      ? `${name} — ${formatQar(product.price, lang)} لدى الثوب الميزع في العزيزية، قطر.`
      : `${name} — ${formatQar(product.price, lang)} at Thobe Al-Meeza in Al Aziziya, Qatar.`);

  return buildPageMetadata({
    lang,
    path: `/product/${encodeURIComponent(product.slug)}`,
    title: lang === "ar" ? `${name} | الثوب الميزع` : `${name} | Thobe Al-Meeza`,
    description: desc.slice(0, 160),
    image: product.image_url || "/img/og-cover.jpg",
  });
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>;
}) {
  const { lang: raw, slug } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  const { product, sizeStock, related, snapshot } = await getProductBySlug(decodeURIComponent(slug));
  if (!product) notFound();

  const name = productDisplayName(product, lang);
  const catLabel = categoryDisplayLabel(product.category, lang, snapshot.categories);
  const desc = productDescription(product, lang);

  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    description: desc || name,
    category: catLabel,
    image: product.image_url ? [product.image_url] : [`${SITE.url}/img/og-cover.jpg`],
    brand: { "@type": "Brand", name: SITE.brandEn },
    offers: {
      "@type": "Offer",
      priceCurrency: "QAR",
      ...(product.price !== null ? { price: product.price } : {}),
      availability: product.sold_out
        ? "https://schema.org/OutOfStock"
        : "https://schema.org/InStock",
      url: `${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}`,
    },
  };

  const bcLd = breadcrumbJsonLd([
    { name: dict.navHome, url: `${SITE.url}/${lang}` },
    { name: dict.navShop, url: `${SITE.url}/${lang}/shop` },
    { name: catLabel, url: `${SITE.url}/${lang}/shop/${encodeURIComponent(product.category_slug)}` },
    { name, url: `${SITE.url}/${lang}/product/${encodeURIComponent(product.slug)}` },
  ]);

  return (
    <PageShell lang={lang}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([productJsonLd, bcLd]) }}
      />

      <section className="section page-section">
        <div className="container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><Link href={`/${lang}/shop`}>{dict.navShop}</Link></span>
            <span>
              <span className="bc-sep" aria-hidden="true">/</span>
              <Link href={`/${lang}/shop/${encodeURIComponent(product.category_slug)}`}>{catLabel}</Link>
            </span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{name}</span></span>
          </nav>

          <ProductDetailClient product={product} sizeStock={sizeStock} lang={lang} />

          {related.length > 0 ? (
            <div style={{ marginTop: "4rem" }}>
              <h2 className="section-heading">{dict.relatedHeading}</h2>
              <div className="product-grid">
                {related.map((p) => (
                  <ProductCard key={p.id} product={p} lang={lang} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </PageShell>
  );
}
