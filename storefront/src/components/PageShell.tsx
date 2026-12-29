import React, { Suspense } from "react";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadCatalog, type CategoryDef } from "@/lib/catalog";
import { loadStoreSettings } from "@/lib/orders";
import { PromoBar } from "./PromoBar";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";
import { CartDrawer } from "./CartDrawer";

export async function PageShell({
  lang,
  overlayHeader = false,
  categories,
  children,
}: {
  lang: Lang;
  overlayHeader?: boolean;
  categories?: CategoryDef[];
  children: React.ReactNode;
}) {
  const dict = getDict(lang);
  const [catalog, settings] = await Promise.all([loadCatalog(), loadStoreSettings()]);
  const navCats = categories || catalog.categories;
  const liveOffer = catalog.activeOffers[0] || null;

  return (
    <>
      <a className="skip-link" href="#main">
        {dict.skipToContent}
      </a>
      <PromoBar lang={lang} settings={settings} liveOffer={liveOffer} />
      <Suspense fallback={<header className={`site-header${overlayHeader ? "" : " site-header--solid"}`} aria-hidden="true" />}>
        <SiteHeader lang={lang} overlay={overlayHeader} categories={navCats} />
      </Suspense>
      <main id="main" className={overlayHeader ? undefined : "page-main"}>
        {children}
      </main>
      <SiteFooter lang={lang} />
      <CartDrawer lang={lang} settings={settings} />
    </>
  );
}
