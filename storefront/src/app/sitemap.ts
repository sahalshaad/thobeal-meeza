import type { MetadataRoute } from "next";
import { SITE, SUPPORTED_LANGS } from "@/lib/site";
import { loadCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { products, categories } = await loadCatalog();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [];

  const staticPaths = ["", "/shop", "/fabrics", "/book-appointment", "/offers", "/new-arrivals", "/wishlist", "/about", "/contact", "/privacy"];
  for (const path of staticPaths) {
    for (const lang of SUPPORTED_LANGS) {
      entries.push({
        url: `${SITE.url}/${lang}${path}`,
        lastModified: now,
        changeFrequency: path === "" || path === "/shop" || path === "/new-arrivals" ? "daily" : "monthly",
        priority: path === "" ? 1.0 : path === "/shop" ? 0.9 : 0.7,
        alternates: {
          languages: {
            en: `${SITE.url}/en${path}`,
            ar: `${SITE.url}/ar${path}`,
            "x-default": `${SITE.url}/en${path}`,
          },
        },
      });
    }
  }

  for (const cat of categories) {
    const path = `/shop/${encodeURIComponent(cat.slug)}`;
    for (const lang of SUPPORTED_LANGS) {
      entries.push({
        url: `${SITE.url}/${lang}${path}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.8,
        alternates: {
          languages: {
            en: `${SITE.url}/en${path}`,
            ar: `${SITE.url}/ar${path}`,
            "x-default": `${SITE.url}/en${path}`,
          },
        },
      });
    }
    for (const sub of cat.children || []) {
      const subPath = `/shop/${encodeURIComponent(cat.slug)}/${encodeURIComponent(sub.slug)}`;
      for (const lang of SUPPORTED_LANGS) {
        entries.push({
          url: `${SITE.url}/${lang}${subPath}`,
          lastModified: now,
          changeFrequency: "daily",
          priority: 0.78,
          alternates: {
            languages: {
              en: `${SITE.url}/en${subPath}`,
              ar: `${SITE.url}/ar${subPath}`,
              "x-default": `${SITE.url}/en${subPath}`,
            },
          },
        });
      }
    }
  }

  for (const p of products) {
    const path = `/product/${encodeURIComponent(p.slug)}`;
    const modified = p.created_at ? new Date(p.created_at) : now;
    for (const lang of SUPPORTED_LANGS) {
      entries.push({
        url: `${SITE.url}/${lang}${path}`,
        lastModified: Number.isNaN(modified.getTime()) ? now : modified,
        changeFrequency: "weekly",
        priority: 0.85,
        alternates: {
          languages: {
            en: `${SITE.url}/en${path}`,
            ar: `${SITE.url}/ar${path}`,
            "x-default": `${SITE.url}/en${path}`,
          },
        },
      });
    }
  }

  return entries;
}
