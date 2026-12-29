import React, { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { PageShell } from "@/components/PageShell";
import { OrderTrackerClient } from "@/components/OrderTrackerClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const dict = getDict(raw);
  return { title: dict.trackerTitle, robots: { index: false, follow: true } };
}

export default async function OrdersPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  return (
    <PageShell lang={lang}>
      <section className="section">
        <div className="container">
          <header style={{ marginBottom: "1.75rem", textAlign: "center" }}>
            <h1 className="page-title">{dict.trackerTitle}</h1>
            <p className="page-sub">{dict.trackerSub}</p>
          </header>
          <Suspense fallback={<p style={{ textAlign: "center", color: "var(--ink-muted)" }}>{dict.trackerTitle}…</p>}>
            <OrderTrackerClient lang={lang} />
          </Suspense>
        </div>
      </section>
    </PageShell>
  );
}
