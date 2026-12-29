import React, { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadStoreSettings } from "@/lib/orders";
import { PageShell } from "@/components/PageShell";
import { CheckoutClient } from "@/components/CheckoutClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const dict = getDict(raw);
  return { title: dict.checkoutTitle, robots: { index: false, follow: false } };
}

export default async function CheckoutPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);
  const settings = await loadStoreSettings();

  return (
    <PageShell lang={lang}>
      <section className="section">
        <div className="container">
          <header style={{ marginBottom: "1.75rem" }}>
            <h1 className="page-title">{dict.checkoutTitle}</h1>
            <p className="page-sub">{dict.checkoutSub}</p>
          </header>
          <Suspense fallback={<p style={{ color: "var(--ink-muted)" }}>{dict.checkoutTitle}…</p>}>
            <CheckoutClient lang={lang} initialSettings={settings} />
          </Suspense>
        </div>
      </section>
    </PageShell>
  );
}
