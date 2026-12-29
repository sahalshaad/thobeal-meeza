import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SITE, isLang, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { buildPageMetadata } from "@/lib/seo";
import { PageShell } from "@/components/PageShell";

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang: raw } = await params;
  if (!isLang(raw)) return {};
  const lang: Lang = raw;
  return buildPageMetadata({
    lang,
    path: "/privacy",
    title: lang === "ar" ? "سياسة الخصوصية | الثوب الميزع" : "Privacy Policy | Thobe Al-Meeza",
    description:
      lang === "ar"
        ? "كيف يتعامل موقع الثوب الميزع مع طلبات الاستفسار وبيانات المفضلة المحفوظة محلياً."
        : "How Thobe Al-Meeza handles enquiry submissions and wishlist items saved locally on your device.",
  });
}

export default async function PrivacyPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const dict = getDict(lang);

  return (
    <PageShell lang={lang}>
      <section className="section page-section">
        <div className="container narrow-container">
          <nav className="breadcrumbs" aria-label={lang === "ar" ? "مسار التنقل" : "Breadcrumb"}>
            <span><Link href={`/${lang}`}>{dict.navHome}</Link></span>
            <span><span className="bc-sep" aria-hidden="true">/</span><span aria-current="page">{dict.navPrivacy}</span></span>
          </nav>

          <header className="page-head">
            <p className="page-eyebrow">{dict.privacyEyebrow}</p>
            <h1 className="page-title">{dict.privacyTitle}</h1>
          </header>

          <div className="prose-block">
            {lang === "ar" ? (
              <>
                <h2>البيانات التي نجمعها</h2>
                <p>عند إرسال طلب حجز عبر الموقع، نجمع فقط الاسم ورقم الجوال والمقاس والكمية والملاحظات الاختيارية للتواصل معك وتأكيد التوفر والاستلام.</p>
                <h2>قائمة المفضلة</h2>
                <p>تُحفظ العناصر التي تضيفينها إلى المفضلة محلياً في متصفحك فقط (localStorage) ولا يتم إرسالها إلى أي طرف ثالث.</p>
                <h2>المراسلة عبر واتساب</h2>
                <p>عند الضغط على زر الاستفسار عبر واتساب، تنتقلين إلى خدمة واتساب الخارجية الخاضعة لسياسة الخصوصية الخاصة بها.</p>
                <h2>التواصل بخصوص الخصوصية</h2>
                <p>للاستفسار أو طلب حذف بيانات طلبك، راسلينا على {SITE.email}.</p>
              </>
            ) : (
              <>
                <h2>Information we collect</h2>
                <p>When you submit an order request on our site, we collect only your name, phone/WhatsApp number, selected dress, size, quantity, and optional notes to confirm availability and pickup.</p>
                <h2>Wishlist storage</h2>
                <p>Saved wishlist items are stored locally in your browser (localStorage) on your device and are not shared with third parties.</p>
                <h2>WhatsApp enquiries</h2>
                <p>Selecting WhatsApp enquiry opens WhatsApp externally, where your message is governed by WhatsApp&apos;s own privacy policy.</p>
                <h2>Contact about privacy</h2>
                <p>To ask about or remove an order request, email us at {SITE.email}.</p>
              </>
            )}
          </div>
        </div>
      </section>
    </PageShell>
  );
}
