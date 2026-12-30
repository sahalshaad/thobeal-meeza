/* Printable Tailoring Workshop Job Card (with frozen measurement snapshot & Code 128 barcode) */
(() => {
  const MEAS_KEYS = [
    ["neck", "Neck"], ["shoulder", "Shoulder"], ["bust", "Bust"], ["underbust", "Underbust"],
    ["waist", "Waist"], ["hip", "Hip"], ["armhole", "Armhole"], ["sleeve_length", "Sleeve"],
    ["bicep", "Bicep"], ["wrist", "Wrist"], ["front_length", "Front Len"],
    ["back_length", "Back Len"], ["full_length", "Full Len"], ["skirt_length", "Skirt Len"],
  ];

  function printJobCard({ job, tailorName = "Unassigned", photoUrl = "" }) {
    if (!job) return;
    const snap = job.measurement_snapshot || {};
    const unit = snap.unit || "cm";
    const measRows = MEAS_KEYS.filter(([k]) => snap[k] !== null && snap[k] !== undefined && snap[k] !== "")
      .map(
        ([k, lbl]) =>
          `<div style="display:flex;justify-content:space-between;padding:4px 8px;border:1px solid #ddd;border-radius:4px"><span>${esc(lbl)}</span><strong>${esc(snap[k])} ${esc(unit)}</strong></div>`
      )
      .join("");

    const bcSvg = window.BARCODE?.code128Svg ? window.BARCODE.code128Svg(job.job_number, { height: 42 }) : "";

    const w = window.open("", "_blank", "width=560,height=780");
    if (!w) return;
    w.document.write(
      `<!doctype html><html><head><title>Job Card ${esc(job.job_number)}</title>
      <style>body{font-family:system-ui,sans-serif;padding:20px;color:#111} .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px} .box{border:1px solid #ccc;border-radius:8px;padding:10px;margin-top:12px}</style>
      </head><body>
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:10px">
        <div>
          <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#555">Thobe Al-Meeza Workshop</div>
          <h1 style="margin:2px 0;font-size:22px">${esc(job.job_number)}</h1>
          <div style="font-size:13px"><strong>${esc(job.design_title)}</strong></div>
        </div>
        <div style="text-align:right">
          ${bcSvg}
          <div style="font-size:11px;margin-top:4px;text-transform:uppercase">${esc(job.priority === "urgent" ? "URGENT" : "NORMAL")}</div>
        </div>
      </div>

      <div class="box grid">
        <div><small style="color:#666">Tailor</small><br><strong>${esc(tailorName)}</strong></div>
        <div><small style="color:#666">Stage</small><br><strong style="text-transform:uppercase">${esc(job.stage)}</strong></div>
        <div><small style="color:#666">Trial / Fitting</small><br><strong>${esc(job.trial_date || "—")}</strong></div>
        <div><small style="color:#666">Delivery Date</small><br><strong>${esc(job.delivery_date || "—")}</strong></div>
        <div style="grid-column:1 / -1"><small style="color:#666">Fabric</small><br><strong>${esc(job.fabric_source.replace("_", " "))}</strong>${job.fabric_meters ? ` · ${esc(job.fabric_meters)}m` : ""}${job.fabric_notes ? ` — ${esc(job.fabric_notes)}` : ""}</div>
      </div>

      <div class="box">
        <div style="font-size:11px;text-transform:uppercase;color:#555;margin-bottom:6px">Frozen Cut Measurements (${esc(snap.profile_name || "None")})</div>
        <div class="grid">${measRows || "<span>No measurement snapshot attached.</span>"}</div>
        ${snap.notes ? `<p style="margin:8px 0 0;font-size:12px"><strong>Fit notes:</strong> ${esc(snap.notes)}</p>` : ""}
      </div>

      ${job.stitching_notes ? `<div class="box"><div style="font-size:11px;text-transform:uppercase;color:#555;margin-bottom:4px">Stitching Notes</div><div style="font-size:12px">${esc(job.stitching_notes)}</div></div>` : ""}
      ${photoUrl ? `<div class="box" style="text-align:center"><div style="font-size:11px;text-transform:uppercase;color:#555;margin-bottom:6px">Reference Photo</div><img src="${esc(photoUrl)}" style="max-width:220px;max-height:260px;object-fit:contain;border-radius:6px"></div>` : ""}
      <script>setTimeout(()=>window.print(), 250);</script></body></html>`
    );
    w.document.close();
  }

  window.TAILORING_PRINT = { printJobCard };
})();
