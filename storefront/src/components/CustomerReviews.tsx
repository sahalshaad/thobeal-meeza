"use client";

import React, { useMemo, useState } from "react";
import type { Lang } from "@/lib/site";
import { submitCustomerReview, type CustomerReview } from "@/lib/catalog";

const SERVICE_TAGS: Array<{ value: string; en: string; ar: string }> = [
  { value: "tailoring", en: "Custom Tailoring", ar: "تفصيل حسب الطلب" },
  { value: "fitting", en: "Measurements & Fitting", ar: "المقاسات والبروفة" },
  { value: "alteration", en: "Alteration", ar: "تعديل" },
  { value: "fabric", en: "Fabrics", ar: "الأقمشة" },
  { value: "design", en: "Design", ar: "التصميم" },
];

export function StarRow({ rating, size = 14 }: { rating: number; size?: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="rv-stars" aria-label={`${rating.toFixed(1)} / 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg
          key={n}
          viewBox="0 0 24 24"
          width={size}
          height={size}
          fill={n <= rounded ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M12 2.5l2.9 6.1 6.7.8-4.9 4.6 1.2 6.6L12 17.3 6.1 20.6l1.2-6.6-4.9-4.6 6.7-.8z" />
        </svg>
      ))}
    </span>
  );
}

export function CustomerReviewsSection({
  lang,
  reviews,
  productId = null,
  designName = "",
  eyebrow,
  heading,
}: {
  lang: Lang;
  reviews: CustomerReview[];
  productId?: string | null;
  designName?: string;
  eyebrow?: string;
  heading?: string;
}) {
  const isAr = lang === "ar";
  const [formOpen, setFormOpen] = useState(false);
  const [reviewerName, setReviewerName] = useState("");
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [serviceTag, setServiceTag] = useState(productId ? "design" : "tailoring");
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; err: boolean } | null>(null);

  const stats = useMemo(() => {
    const count = reviews.length;
    if (!count) return { count: 0, avg: 0, dist: [0, 0, 0, 0, 0] };
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    const dist = [5, 4, 3, 2, 1].map((st) => reviews.filter((r) => r.rating === st).length);
    return { count, avg: sum / count, dist };
  }, [reviews]);

  const tagLabel = (val: string) => {
    const found = SERVICE_TAGS.find((t) => t.value === val);
    return found ? (isAr ? found.ar : found.en) : val;
  };

  const fmtDate = (iso: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(isAr ? "ar-QA" : "en-GB", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    const { ok, error } = await submitCustomerReview({
      product_id: productId,
      reviewer_name: reviewerName,
      rating,
      title,
      comment,
      service_tag: serviceTag,
    });
    setSubmitting(false);
    if (!ok) {
      const msg =
        error?.includes("DUPLICATE_REVIEW")
          ? isAr
            ? "تم إرسال هذا التقييم مسبقاً وهو قيد المراجعة."
            : "This review was already submitted and is pending approval."
          : isAr
          ? "تعذّر إرسال التقييم حالياً. تحققي من الاسم والتعليق ثم أعيدي المحاولة."
          : "Could not submit review right now. Please check your name and message and try again.";
      setStatusMsg({ text: msg, err: true });
      return;
    }
    setReviewerName("");
    setTitle("");
    setComment("");
    setRating(5);
    setStatusMsg({
      text: isAr
        ? "شكراً لمشاركتك! سيظهر تقييمك بعد مراجعته واعتماده من فريق الدار."
        : "Thank you for sharing! Your review will appear once approved by our atelier team.",
      err: false,
    });
  };

  return (
    <section className="rv-section" id="customer-reviews">
      <div className="container">
        <div className="rv-head">
          <div>
            <p className="lux-label">{eyebrow || (isAr ? "آراء العميلات" : "Customer Reviews")}</p>
            <h2 className="lux-heading">
              {heading ||
                (productId
                  ? isAr
                    ? "تقييمات التصميم والخدمة"
                    : "Design & Service Reviews"
                  : isAr
                  ? "تجربة عميلاتنا مع الدار"
                  : "What Clients Say About Our Service")}
            </h2>
          </div>

          <button
            type="button"
            className="lux-pill-btn lux-pill-btn--sm"
            onClick={() => {
              setFormOpen((v) => !v);
              setStatusMsg(null);
            }}
          >
            <span>{formOpen ? (isAr ? "إغلاق النموذج" : "Close Form") : isAr ? "أضيفي تقييمك" : "Write a Review"}</span>
            <span className="lux-pill-arrow" aria-hidden="true">{formOpen ? "×" : isAr ? "←" : "→"}</span>
          </button>
        </div>

        {/* Interactive Review Submission Drawer Card */}
        {formOpen ? (
          <div className="rv-form-card">
            <p className="rv-form-sub">
              {designName
                ? isAr
                  ? `شاركي تجربتك مع "${designName}" أو خدمة التفصيل لدينا.`
                  : `Share your experience with "${designName}" or our tailoring service.`
                : isAr
                ? "شاركي تجربتك مع خدمات التفصيل والمقاسات في الثوب الميزع."
                : "Share your experience with our tailoring, fittings, and service at Thobe Al-Meeza."}
            </p>
            <form onSubmit={handleSubmit} className="ct-form-grid">
              <div className="ct-field">
                <label htmlFor="rv-name">{isAr ? "الاسم *" : "Your Name *"}</label>
                <input
                  id="rv-name"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder={isAr ? "مثال: فاطمة الكواري" : "e.g. Fatima A."}
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                />
              </div>

              <div className="ct-field">
                <label htmlFor="rv-tag">{isAr ? "الخدمة" : "Service"}</label>
                <select id="rv-tag" value={serviceTag} onChange={(e) => setServiceTag(e.target.value)}>
                  {SERVICE_TAGS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {isAr ? t.ar : t.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ct-field ct-field--full">
                <span style={{ fontSize: "0.78rem", fontWeight: 500, color: "var(--lux-ink)" }}>
                  {isAr ? "التقييم *" : "Your Rating *"}
                </span>
                <div className="rv-picker" role="group" aria-label={isAr ? "اختاري عدد النجوم" : "Select star rating"}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const active = (hoverRating || rating) >= n;
                    return (
                      <button
                        key={n}
                        type="button"
                        className={`rv-picker-btn${active ? " is-active" : ""}`}
                        aria-label={`${n} / 5`}
                        aria-pressed={rating === n}
                        onMouseEnter={() => setHoverRating(n)}
                        onMouseLeave={() => setHoverRating(0)}
                        onClick={() => setRating(n)}
                      >
                        <svg viewBox="0 0 24 24" width="22" height="22" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                          <path d="M12 2.5l2.9 6.1 6.7.8-4.9 4.6 1.2 6.6L12 17.3 6.1 20.6l1.2-6.6-4.9-4.6 6.7-.8z" />
                        </svg>
                      </button>
                    );
                  })}
                  <span className="rv-picker-label tabular">{rating}.0 / 5</span>
                </div>
              </div>

              <div className="ct-field ct-field--full">
                <label htmlFor="rv-title">{isAr ? "عنوان مختصر (اختياري)" : "Short Headline (optional)"}</label>
                <input
                  id="rv-title"
                  maxLength={120}
                  placeholder={isAr ? "مثال: تفصيل دقيق وتشطيب راقٍ" : "e.g. Clean fit and careful finishing"}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="ct-field ct-field--full">
                <label htmlFor="rv-comment">{isAr ? "رأيك في الخدمة أو التصميم *" : "Your Review *"}</label>
                <textarea
                  id="rv-comment"
                  rows={3}
                  required
                  minLength={5}
                  maxLength={800}
                  placeholder={
                    isAr
                      ? "أخبرينا عن جودة الخياطة، دقة المقاس، والالتزام بالموعد…"
                      : "Tell us about stitching quality, fit accuracy, and timing…"
                  }
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>

              <div className="ct-field ct-field--full" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: "0.75rem" }}>
                <button type="submit" className="lux-pill-btn lux-pill-btn--sm" disabled={submitting}>
                  <span>{submitting ? (isAr ? "جارٍ الإرسال…" : "Submitting…") : isAr ? "إرسال التقييم" : "Submit Review"}</span>
                </button>
                <span style={{ fontSize: "0.75rem", color: "var(--lux-muted)" }}>
                  {isAr ? "يُعرض التقييم بعد موافقة الإدارة." : "Published after atelier moderation."}
                </span>
              </div>
            </form>

            {statusMsg ? (
              <p className={`form-status${statusMsg.err ? " is-error" : " is-ok"}`} role="status" style={{ marginTop: "0.9rem" }}>
                {statusMsg.text}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Real rating summary + review cards (ZERO fake reviews when empty!) */}
        {stats.count === 0 ? (
          <div className="rv-empty-card">
            <StarRow rating={0} size={18} />
            <h3>{isAr ? "لا توجد تقييمات منشورة بعد" : "No published reviews yet"}</h3>
            <p>
              {isAr
                ? "ننشر فقط تجارب العميلات الحقيقية. إذا زرتِ دارنا في العزيزية، شاركينا رأيك في التفصيل والخدمة."
                : "We only display real client reviews. If you visited our Al Aziziya atelier, be the first to share your experience."}
            </p>
          </div>
        ) : (
          <div className="rv-layout">
            <aside className="rv-summary-card">
              <p className="rv-avg tabular">{stats.avg.toFixed(1)}</p>
              <StarRow rating={stats.avg} size={17} />
              <p className="rv-count">
                {isAr
                  ? `بناءً على ${stats.count} ${stats.count === 1 ? "تقييم" : "تقييمات"}`
                  : `Based on ${stats.count} ${stats.count === 1 ? "review" : "reviews"}`}
              </p>
              <div className="rv-bars">
                {[5, 4, 3, 2, 1].map((star, idx) => {
                  const n = stats.dist[idx];
                  const pct = stats.count ? Math.round((n / stats.count) * 100) : 0;
                  return (
                    <div key={star} className="rv-bar-row">
                      <span className="tabular">{star}★</span>
                      <div className="rv-bar-track">
                        <div className="rv-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="tabular rv-bar-num">{n}</span>
                    </div>
                  );
                })}
              </div>
            </aside>

            <div className="rv-grid">
              {reviews.map((rv) => (
                <article key={rv.id} className="rv-card">
                  <div className="rv-card-top">
                    <StarRow rating={rv.rating} size={13} />
                    <span className="rv-tag">{tagLabel(rv.service_tag)}</span>
                  </div>
                  {rv.title ? <h3 className="rv-card-title">{rv.title}</h3> : null}
                  <p className="rv-card-body">{rv.comment}</p>
                  <div className="rv-card-foot">
                    <strong>{rv.reviewer_name}</strong>
                    <span className="rv-card-date">
                      {rv.verified_visit ? (isAr ? "عميلة موثقة · " : "Verified client · ") : ""}
                      {fmtDate(rv.created_at)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
