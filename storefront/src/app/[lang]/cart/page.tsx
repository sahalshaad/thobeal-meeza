import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { loadStoreSettings } from "@/lib/orders";
import { PageShell } from "@/components/PageShell";
import { CartView } from "@/components/CartView";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const dict = getDict(raw);
  return { title: dict.cartTitle, robots: { index: false, follow: true } };
}

export default async function CartPage({ params }: { params: Promise<{ lang: string }> }) {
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
            <h1 className="page-title">{dict.cartTitle}</h1>
            <p className="page-sub">{dict.cartSub}</p>
          </header>
          <CartView lang={lang} settings={settings} />
        </div>
      </section>
    </PageShell>
  );
}
