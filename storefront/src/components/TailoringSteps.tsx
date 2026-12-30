import Link from "next/link";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";

export function TailoringSteps({ lang }: { lang: Lang }) {
  const dict = getDict(lang);
  const arrowChar = lang === "ar" ? "←" : "→";

  const steps = [
    { num: "01", title: dict.step1Title, body: dict.step1Body },
    { num: "02", title: dict.step2Title, body: dict.step2Body },
    { num: "03", title: dict.step3Title, body: dict.step3Body },
  ];

  return (
    <section className="lux-section" id="how-it-works">
      <div className="container">
        <div className="lux-center-head">
          <p className="lux-label">{dict.stepsLabel}</p>
          <h2 className="lux-heading">{dict.stepsHeading}</h2>
        </div>

        <div className="lux-commit-grid">
          {steps.map((step) => (
            <article
              key={step.num}
              className="lux-commit-card"
              style={{
                background: "var(--lux-surface, #f5f5f3)",
                borderRadius: "var(--radius-lux-card, 18px)",
                padding: "1.65rem 1.35rem",
              }}
            >
              <div className="lux-commit-top">
                <span
                  className="lux-commit-icon tabular"
                  aria-hidden="true"
                  style={{ background: "#ffffff", fontSize: "0.78rem", fontWeight: 600 }}
                >
                  {step.num}
                </span>
                <h3 className="lux-commit-title">{step.title}</h3>
                <p className="lux-commit-sub">{step.body}</p>
              </div>
            </article>
          ))}
        </div>

        <div className="center-action" style={{ marginTop: "2rem" }}>
          <Link href={`/${lang}/book-appointment`} className="lux-pill-btn lux-pill-btn--sm">
            <span>{lang === "ar" ? "احجزي موعد مقاسات" : "Book Measurement Visit"}</span>
            <span className="lux-pill-arrow" aria-hidden="true">
              {arrowChar}
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
