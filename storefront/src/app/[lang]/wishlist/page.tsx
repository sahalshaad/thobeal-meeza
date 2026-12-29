import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";
import { WishlistView } from "@/components/WishlistView";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/wishlist",
    title: lang === "ar" ? "المفضلة | الثوب الميزع" : "Saved Wishlist | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "استعرضي الفساتين والأثواب التي حفظتها في قائمة المفضلة على جهازك لدى الثوب الميزع."
        : "Review the ready-made thobes and dresses you saved to your wishlist on Thobe Al-Meeza.",
  });
}

export default async function WishlistPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  return (
    <PageShell lang={lang}>
      <section className="section page-section">
        <div className="container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navWishlist}</span></span>
          </nav>
          <header className="page-head">
            <h1 className="page-title">{dict.wishlistTitle}</h1>
            <p className="page-lead">{dict.wishlistSub}</p>
          </header>
          <WishlistView lang={lang} />
        </div>
      </section>
    </PageShell>
  );
}
