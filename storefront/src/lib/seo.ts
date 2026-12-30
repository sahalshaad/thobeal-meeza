import type { Metadata } from "next";
import { SITE, type Lang } from "./site";

export function buildPageMetadata({
  lang,
  path,
  title,
  description,
  image = "/img/og-cover.jpg",
  type = "website",
}: {
  lang: Lang;
  path: string; // e.g. "" | "/shop" | "/shop/evening" | "/product/slug"
  title: string;
  description: string;
  image?: string;
  type?: "website" | "article";
}): Metadata {
  const cleanPath = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  const enUrl = `${SITE.url}/en${cleanPath}`;
  const arUrl = `${SITE.url}/ar${cleanPath}`;
  const canonical = lang === "ar" ? arUrl : enUrl;
  const imgUrl = image.startsWith("http") ? image : `${SITE.url}${image.startsWith("/") ? image : `/${image}`}`;

  return {
    title,
    description,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
    alternates: {
      canonical,
      languages: {
        en: enUrl,
        ar: arUrl,
        "x-default": enUrl,
      },
    },
    openGraph: {
      type,
      siteName: lang === "ar" ? SITE.legalAr : SITE.legalEn,
      locale: lang === "ar" ? "ar_QA" : "en_US",
      alternateLocale: lang === "ar" ? ["en_US"] : ["ar_QA"],
      url: canonical,
      title,
      description,
      images: [{ url: imgUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imgUrl],
    },
  };
}

export function storeJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE.url}/#website`,
        url: `${SITE.url}/en`,
        name: SITE.legalEn,
        alternateName: SITE.legalAr,
        inLanguage: ["en", "ar"],
      },
      {
        "@type": ["LocalBusiness", "ClothingStore"],
        "@id": `${SITE.url}/#store`,
        name: SITE.legalEn,
        alternateName: [SITE.legalAr, SITE.brandAr],
        description:
          "Custom women's tailoring atelier in Al Aziziya, Qatar. Bring your own fabric or select from ours for made-to-measure thobes, dresses, fittings, and alterations.",
        url: `${SITE.url}/en`,
        image: [`${SITE.url}/img/og-cover.jpg`, `${SITE.url}/img/detail-embroidery.jpg`],
        telephone: "+97431346654",
        email: SITE.email,
        identifier: {
          "@type": "PropertyValue",
          name: "Commercial Registration (C.R. No.)",
          value: SITE.crNo,
        },
        address: {
          "@type": "PostalAddress",
          streetAddress: "Building 07, Othman Bin Affan Street",
          addressLocality: "Al Aziziya",
          addressCountry: "QA",
        },
        openingHoursSpecification: [
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"],
            opens: "10:00",
            closes: "22:00",
          },
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: ["Friday"],
            opens: "16:00",
            closes: "22:00",
          },
        ],
        sameAs: [`https://instagram.com/${SITE.instagram}`],
      },
    ],
  };
}

export function breadcrumbJsonLd(items: Array<{ name: string; url: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
