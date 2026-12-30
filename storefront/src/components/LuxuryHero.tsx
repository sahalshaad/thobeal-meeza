"use client";

import React, { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { Lang } from "@/lib/site";

export interface HeroSlide {
  desktopSrc: string;
  mobileSrc: string;
  alt: string;
  eyebrow: string;
  heading: string;
  sub: string;
  cta: string;
  href: string;
  flipAr: boolean;
  posDesktop: string;
  posMobile: string;
  thumbSrc: string;
}

export function LuxuryHero({
  lang,
  slides,
  watermarkText,
}: {
  lang: Lang;
  slides: HeroSlide[];
  watermarkText: string;
}) {
  const [index, setIndex] = useState(0);
  const [animKey, setAnimKey] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const total = slides.length;
  const active = slides[index] || slides[0];

  const go = useCallback(
    (next: number) => {
      const wrapped = ((next % total) + total) % total;
      if (wrapped === index) return;
      setIndex(wrapped);
      setAnimKey((k) => k + 1);
    },
    [index, total]
  );

  // Subtle auto-advance (pauses cleanly on reduced motion or single slide)
  useEffect(() => {
    if (total <= 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => {
      setIndex((cur) => (cur + 1) % total);
      setAnimKey((k) => k + 1);
    }, 6800);
    return () => window.clearInterval(t);
  }, [total, index]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || total <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 42) return;
    const dir = lang === "ar" ? (delta > 0 ? 1 : -1) : delta < 0 ? 1 : -1;
    go(index + dir);
  };

  const arrowChar = lang === "ar" ? "←" : "→";
  const prevChar = lang === "ar" ? "›" : "‹";
  const nextChar = lang === "ar" ? "‹" : "›";
  const counterLabel = `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;

  return (
    <section
      className="lux-hero"
      id="top"
      aria-label={active.heading}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Quiet oversized watermark echoing editorial magazine look */}
      <div className="lux-hero-watermark" aria-hidden="true">
        {watermarkText}
      </div>

      <div className="container lux-hero-grid">
        {/* Left / Start editorial copy */}
        <div className="lux-hero-copy" key={`copy-${animKey}`}>
          <p className="lux-hero-eyebrow">{active.eyebrow}</p>
          <h1 className="lux-hero-title">{active.heading}</h1>
          <p className="lux-hero-sub">{active.sub}</p>
          <div className="lux-hero-cta-row">
            <Link href={active.href} className="lux-pill-btn">
              <span>{active.cta}</span>
              <span className="lux-pill-arrow" aria-hidden="true">
                {arrowChar}
              </span>
            </Link>
          </div>
        </div>

        {/* Center focal portrait/product showcase */}
        <div className="lux-hero-media-stage">
          {slides.map((s, i) => {
            const isCurrent = i === index;
            const imgStyle = {
              "--hero-pos-mobile": s.posMobile,
              "--hero-pos-desktop": s.posDesktop,
            } as CSSProperties;
            return (
              <div
                key={`${s.desktopSrc}-${i}`}
                className={`lux-hero-slide${isCurrent ? " is-active" : ""}`}
                aria-hidden={!isCurrent}
              >
                <picture>
                  <source media="(max-width: 819px)" srcSet={s.mobileSrc} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="lux-hero-img"
                    data-flip-ar={s.flipAr ? "true" : "false"}
                    style={imgStyle}
                    src={s.desktopSrc}
                    alt={s.alt}
                    width={960}
                    height={1200}
                    fetchPriority={i === 0 ? "high" : "auto"}
                    decoding={i === 0 ? "sync" : "async"}
                  />
                </picture>
              </div>
            );
          })}
        </div>

        {/* Right / End vertical thumbnail rail + pager */}
        {total > 1 ? (
          <div className="lux-hero-rail" aria-label={lang === "ar" ? "شرائح العرض" : "Hero slides"}>
            <div className="lux-hero-thumbs" role="tablist">
              {slides.map((s, i) => (
                <button
                  key={`thumb-${i}`}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  aria-label={`${lang === "ar" ? "الشريحة" : "Slide"} ${i + 1}`}
                  className={`lux-hero-thumb${i === index ? " is-active" : ""}`}
                  onClick={() => go(i)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.thumbSrc} alt="" />
                  {i === index ? <span className="lux-hero-thumb-bar" key={`bar-${animKey}`} /> : null}
                </button>
              ))}
            </div>

            <div className="lux-hero-pager">
              <button
                type="button"
                className="lux-pager-btn"
                aria-label={lang === "ar" ? "السابق" : "Previous slide"}
                onClick={() => go(index - 1)}
              >
                {prevChar}
              </button>
              <span className="lux-pager-count tabular" dir="ltr">
                {counterLabel}
              </span>
              <button
                type="button"
                className="lux-pager-btn"
                aria-label={lang === "ar" ? "التالي" : "Next slide"}
                onClick={() => go(index + 1)}
              >
                {nextChar}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
