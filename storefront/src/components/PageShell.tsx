import React, { Suspense } from "react";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadCatalog, type CategoryDef } from "@/lib/catalog";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";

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
  const navCats = categories || (await loadCatalog()).categories;

  return (
    <>
      <a className="skip-link" href="#main">
        {dict.skipToContent}
      </a>
      <Suspense fallback={<header className={`site-header${overlayHeader ? "" : " site-header--solid"}`} aria-hidden="true" />}>
        <SiteHeader lang={lang} overlay={overlayHeader} categories={navCats} />
      </Suspense>
      <main id="main" className={overlayHeader ? undefined : "page-main"}>
        {children}
      </main>
      <SiteFooter lang={lang} />
    </>
  );
}
