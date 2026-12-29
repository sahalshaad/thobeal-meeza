import Link from "next/link";
import { headers } from "next/headers";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import { PageShell } from "@/components/PageShell";

export default async function NotFound() {
  const hdrs = await headers();
  const lang: Lang = hdrs.get("x-lang") === "ar" ? "ar" : "en";
  const dict = getDict(lang);

  return (
    <PageShell lang={lang}>
      <section className="section page-section">
        <div className="container narrow-container" style={{ textAlign: "center" }}>
          <p className="page-eyebrow">404</p>
          <h1 className="page-title">{dict.notFoundTitle}</h1>
          <p className="page-lead" style={{ marginInline: "auto" }}>
            {dict.notFoundBody}
          </p>
          <div className="center-action" style={{ gap: "0.75rem", flexWrap: "wrap", marginTop: "1.75rem" }}>
            <Link href={`/${lang}`} className="btn-solid">
              {dict.backHome}
            </Link>
            <Link href={`/${lang}/shop`} className="btn-outline">
              {dict.browseAll}
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
