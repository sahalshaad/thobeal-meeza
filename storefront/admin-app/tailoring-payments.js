/* Tailoring Advance/Balance Billing, Printable Pickup Slip & Daily Cash Sync */
(() => {
  const money = (v) => `QAR ${Number(v || 0).toFixed(2)}`;
  let ctx = null;
  let activeJob = null;
  let history = [];
  let lastCashNet = 0;
  let bound = false;

  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Payment failed.");
    if (raw.includes("OVERPAYMENT_NOT_ALLOWED")) return "Amount exceeds remaining balance due.";
    if (raw.includes("REFUND_EXCEEDS_PAID")) return "Refund cannot exceed the amount already paid.";
    if (raw.includes("INVALID_AMOUNT")) return "Enter a payment amount greater than zero.";
    if (raw.includes("UNAUTHORIZED")) return "Only Owner or Cashier can record tailoring payments.";
    return raw;
  };

  function printPickupSlip({ job, customerName = "", customerPhone = "", receipt = null }) {
    if (!job) return;
    const bcSvg = window.BARCODE?.code128Svg ? window.BARCODE.code128Svg(job.job_number, { height: 38 }) : "";
    const trackUrl = `${window.location.origin}/en/orders?ref=${encodeURIComponent(job.job_number)}`;
    const w = window.open("", "_blank", "width=420,height=680");
    if (!w) return;
    w.document.write(
      `<!doctype html><html><head><title>Pickup Slip ${esc(job.job_number)}</title>
      <style>body{font-family:system-ui,sans-serif;padding:18px;max-width:340px;margin:0 auto;color:#111} .row{display:flex;justify-content:space-between;padding:4px 0;font-size:13px} .sep{border-top:1px dashed #999;margin:10px 0}</style>
      </head><body>
      <div style="text-align:center">
        <div style="font-size:18px;font-weight:700">Thobe Al-Meeza</div>
        <div style="font-size:11px;color:#555">Building 07, Othman Bin Affan St, Al Aziziya, Qatar<br>C.R. No. 139529 · +974 3134 6654</div>
        <div style="margin-top:8px;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase">${receipt ? `Payment Receipt · ${esc(receipt.receipt_code)}` : "Customer Pickup Slip"}</div>
      </div>
      <div class="sep"></div>
      <div class="row"><span>Job #</span><strong>${esc(job.job_number)}</strong></div>
      <div class="row"><span>Client</span><strong>${esc(customerName || "—")}</strong></div>
      ${customerPhone ? `<div class="row"><span>Phone</span><span>${esc(customerPhone)}</span></div>` : ""}
      <div class="row"><span>Design</span><strong>${esc(job.design_title)}</strong></div>
      ${job.trial_date ? `<div class="row"><span>Trial Date</span><strong>${esc(job.trial_date)}</strong></div>` : ""}
      <div class="row"><span>Delivery Date</span><strong>${esc(job.delivery_date || "—")}</strong></div>
      <div class="sep"></div>
      ${receipt ? `<div class="row"><span>${esc(receipt.payment_type.toUpperCase())} (${esc(receipt.method)})</span><strong>${money(receipt.amount_qar)}</strong></div>` : ""}
      <div class="row"><span>Total Price (no tax)</span><strong>${money(job.total_price_qar)}</strong></div>
      <div class="row"><span>Total Paid</span><strong>${money(receipt ? (receipt.total_paid_qar ?? job.advance_paid_qar) : job.advance_paid_qar)}</strong></div>
      <div class="row" style="font-size:15px;border-top:1px solid #111;padding-top:6px;margin-top:4px"><strong>Balance Due</strong><strong>${money(receipt ? (receipt.balance_due_qar ?? job.balance_due_qar) : job.balance_due_qar)}</strong></div>
      <div style="text-align:center;margin-top:14px">${bcSvg}<div style="font-size:10px;color:#555;margin-top:6px">Track online: ${esc(trackUrl)}</div></div>
      <script>setTimeout(()=>window.print(),250);</script></body></html>`
    );
    w.document.close();
  }

  async function loadJobPayments(jobId) {
    const { data, error } = await db
      .from("tailoring_payments")
      .select("*")
      .eq("tailoring_order_id", jobId)
      .order("paid_at", { ascending: false });
    if (error) throw new Error(friendlyErr(error));
    return data || [];
  }

  function renderModal() {
    if (!activeJob) return;
    const paid = Number(activeJob.advance_paid_qar || 0);
    const total = Number(activeJob.total_price_qar || 0);
    const bal = Math.max(0, total - paid);
    $("#tp-title").textContent = `Payments — ${activeJob.job_number}`;
    $("#tp-sub").textContent = activeJob.design_title;
    $("#tp-total").textContent = money(total);
    $("#tp-paid").textContent = money(paid);
    $("#tp-bal").textContent = money(bal);
    const amtEl = $("#tp-amount");
    if (amtEl) amtEl.value = bal > 0 ? String(bal.toFixed(2)) : "";
    const saveBtn = $("#tp-save-btn");
    const role = ctx?.getRole?.() || "";
    const canWrite = role === "owner" || role === "cashier";
    if (saveBtn) {
      saveBtn.disabled = !canWrite;
      saveBtn.title = canWrite ? "" : "Only Owner or Cashier can record payments.";
    }
    const histEl = $("#tp-history");
    if (histEl) {
      histEl.innerHTML = history.length
        ? history
            .map(
              (p) =>
                `<div style="display:flex;justify-content:space-between;align-items:center;padding:0.45rem 0;border-bottom:1px solid var(--line);font-size:0.8rem">
                  <div><strong>${esc(p.receipt_code)}</strong> · ${esc(p.payment_type)} (${esc(p.method)})<div style="font-size:0.72rem;color:var(--ink-muted)" dir="ltr">${esc(p.business_date)}${p.notes ? ` · ${esc(p.notes)}` : ""}</div></div>
                  <strong dir="ltr" style="${p.payment_type === "refund" ? "color:#7a2323" : ""}">${p.payment_type === "refund" ? "-" : ""}${money(p.amount_qar)}</strong>
                </div>`
            )
            .join("")
        : `<p style="font-size:0.8rem;color:var(--ink-muted);margin:0">No payments recorded yet.</p>`;
    }
  }

  async function openModal(job) {
    if (!db || !job) return;
    activeJob = job;
    try {
      history = await loadJobPayments(job.id);
      renderModal();
      const dlg = $("#tl-pay-dlg");
      if (dlg && !dlg.open) dlg.showModal();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load payments.", true);
    }
  }

  function updateCombinedDrawerCash() {
    const posExpText = String($("#dc-expected")?.textContent || "0").replace(/[^0-9.-]/g, "");
    const posExp = Number(posExpText) || 0;
    const el = $("#dc-expected-combined");
    if (el) el.textContent = money(posExp + lastCashNet);
  }

  async function syncDailyCashTailoring() {
    if (!db) return;
    const dateVal = $("#dc-date")?.value;
    if (!dateVal) return;
    const { data, error } = await db.rpc("get_tailoring_daily_summary", { p_date: dateVal });
    if (error || !data) return;
    lastCashNet = Number(data.cash_net || 0);
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set("#dc-tl-cash", money(data.cash_net));
    set("#dc-tl-card", money(data.card_net));
    set("#dc-tl-transfer", money(data.transfer_net));
    set("#dc-tl-total", money(data.total_net));
    updateCombinedDrawerCash();
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    $("#tl-pay-close")?.addEventListener("click", () => $("#tl-pay-dlg")?.close());

    $("#tp-print-btn")?.addEventListener("click", () => {
      if (!activeJob) return;
      const st = ctx?.getTailoringState?.();
      const c = st?.customers?.find((x) => x.id === activeJob.customer_id);
      printPickupSlip({
        job: activeJob,
        customerName: c?.name || "",
        customerPhone: c?.phone_display || "",
        receipt: null,
      });
    });

    $("#tp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!db || !activeJob) return;
      const btn = $("#tp-save-btn");
      if (btn) btn.disabled = true;
      try {
        const { data: res, error } = await db.rpc("record_tailoring_payment", {
          p_payload: {
            client_tx_id: `tp-${crypto.randomUUID()}`,
            tailoring_order_id: activeJob.id,
            payment_type: $("#tp-type").value,
            method: $("#tp-method").value,
            amount_qar: $("#tp-amount").value,
            notes: $("#tp-notes").value,
          },
        });
        if (error) throw new Error(friendlyErr(error));
        activeJob = {
          ...activeJob,
          advance_paid_qar: res.total_paid_qar,
          balance_due_qar: res.balance_due_qar,
        };
        history = await loadJobPayments(activeJob.id);
        $("#tp-notes").value = "";
        renderModal();
        ctx?.say?.(`Recorded ${res.receipt_code} (${money(res.amount_qar)}).`);
        await ctx?.refreshTailoring?.();
        await syncDailyCashTailoring();
        const st = ctx?.getTailoringState?.();
        const c = st?.customers?.find((x) => x.id === activeJob.customer_id);
        printPickupSlip({
          job: activeJob,
          customerName: c?.name || "",
          customerPhone: c?.phone_display || "",
          receipt: res,
        });
      } catch (err) {
        ctx?.say?.(err?.message || "Could not record payment.", true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#dc-date")?.addEventListener("change", () => {
      syncDailyCashTailoring();
    });
    document.addEventListener("click", (e) => {
      if (e.target.closest('[data-nav="daily-cash"]')) syncDailyCashTailoring();
    });
    const dcExpEl = $("#dc-expected");
    if (dcExpEl && typeof MutationObserver !== "undefined") {
      new MutationObserver(() => updateCombinedDrawerCash()).observe(dcExpEl, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  }

  window.TAILORING_PAYMENTS = {
    init(nextCtx) {
      ctx = nextCtx;
      bindOnce();
      return { openModal, syncDailyCashTailoring, printPickupSlip };
    },
  };
})();
