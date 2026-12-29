"use client";

import React, { useEffect } from "react";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";

const ROWS = [
  { size: "S", bust: "92–96", waist: "76–80", length: "142–145" },
  { size: "M", bust: "98–102", waist: "82–86", length: "145–148" },
  { size: "L", bust: "104–110", waist: "88–94", length: "148–152" },
  { size: "XL", bust: "112–118", waist: "96–104", length: "150–155" },
];

export function SizeGuideModal({
  lang,
  open,
  onClose,
}: {
  lang: Lang;
  open: boolean;
  onClose: () => void;
}) {
  const dict = getDict(lang);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="tam-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={dict.sizeGuideTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tam-modal">
        <div className="tam-modal-head">
          <div>
            <h2 className="tam-modal-title">{dict.sizeGuideTitle}</h2>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.82rem", color: "var(--ink-muted)" }}>
              {dict.sizeGuideSub}
            </p>
          </div>
          <button type="button" className="drawer-close" aria-label={dict.close} onClick={onClose}>
            &times;
          </button>
        </div>

        <table className="size-table">
          <thead>
            <tr>
              <th>{dict.sizeColSize}</th>
              <th>{dict.sizeColBust}</th>
              <th>{dict.sizeColWaist}</th>
              <th>{dict.sizeColLength}</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.size}>
                <td>
                  <strong>{r.size}</strong>
                </td>
                <td dir="ltr">{r.bust}</td>
                <td dir="ltr">{r.waist}</td>
                <td dir="ltr">{r.length}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p style={{ margin: "1rem 0 0", fontSize: "0.82rem", color: "var(--ink-muted)", lineHeight: 1.65 }}>
          {dict.sizeGuideFitNote}
        </p>
      </div>
    </div>
  );
}
