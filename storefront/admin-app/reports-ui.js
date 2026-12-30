/* Unified Reports UI Controller (#reports)
   4 tabs: Sales & Collections, Pending Orders, Customer Dues (+ WhatsApp reminder),
   and Owner-only Profit Report — with CSV export on every tab. */
(() => {
  const money = (v) => `QAR ${Number(v || 0).toFixed(2)}`;
  const waUrl = (phone, msg) => window.CRM_STORE?.waChatUrl?.(phone, msg) || "";
  const STAGES = ["received", "cutting", "stitching", "finishing", "trial", "alteration", "ready"];

  let ctx = null;
  let store = null;
  let bound = false;
  let activeTab = "pending";
  let cache = {
    base: null,
    sales: null,
    profit: null,
    duesRows: [],
    pendingRows: [],
  };

  const isOwner = () => ctx?.getRole?.() === "owner";
  const canSeeSales = () => ["owner", "cashier"].includes(ctx?.getRole?.() || "");
  const canSeeProfit = () => isOwner();

  function ensureDates() {
    const today = store.qatarToday();
    const fromEl = $("#rep-from");
    const toEl = $("#rep-to");
    if (fromEl && !fromEl.value) fromEl.value = `${today.slice(0, 7)}-01`;
    if (toEl && !toEl.value) toEl.value = today;
  }

  function syncTabButtons() {
    const showSales = canSeeSales();
    const showProfit = canSeeProfit();
    document.querySelectorAll('[data-rep-tab="sales"]').forEach((b) => { b.hidden = !showSales; });
    document.querySelectorAll('[data-rep-tab="profit"]').forEach((b) => { b.hidden = !showProfit; });

    if (activeTab === "sales" && !showSales) activeTab = "pending";
    if (activeTab === "profit" && !showProfit) activeTab = "pending";

    document.querySelectorAll("[data-rep-tab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.repTab === activeTab));
    });
    document.querySelectorAll("[data-rep-panel]").forEach((p) => {
      p.hidden = p.dataset.repPanel !== activeTab;
    });
    const rangeWrap = $("#rep-range-wrap");
    if (rangeWrap) rangeWrap.hidden = !["sales", "profit"].includes(activeTab);
  }

  function renderSales() {
    const s = cache.sales;
    if (!s) return;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set("#rep-s-grand", money(s.grandNet));
    set("#rep-s-pos", money(s.posNet));
    set("#rep-s-tl", money(s.tailoringNet));
    set("#rep-s-cash", money(s.netCash));
    set("#rep-s-card", money(s.netCard));
    set("#rep-s-tr", money(s.netTransfer));
    set("#rep-s-cnt", `${s.counts.posSales} POS · ${s.counts.tailoringTx} tailoring`);

    const tbl = $("#rep-sales-table");
    if (!tbl) return;
    if (!s.ledger.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No sales or tailoring collections recorded in this date range.</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Date</th><th>Source</th><th>Ref #</th><th>Method</th><th>Note / Client</th><th style="text-align:right">Amount</th></tr></thead><tbody>` +
      s.ledger
        .map(
          (row) => `<tr>
            <td class="admin-nowrap" dir="ltr">${esc(row.date || "")}</td>
            <td>${esc(row.source)}</td>
            <td class="admin-nowrap" dir="ltr"><strong>${esc(row.ref || "")}</strong></td>
            <td>${esc(String(row.method || "").replaceAll("_", " "))}</td>
            <td>${esc(row.note || "—")}</td>
            <td dir="ltr" style="text-align:right;font-weight:600;${row.amount < 0 ? "color:#7a2323" : ""}">${money(row.amount)}</td>
          </tr>`
        )
        .join("") +
      `</tbody>`;
  }

  function renderPending() {
    const base = cache.base;
    if (!base) return;
    const today = store.qatarToday();
    const custMap = Object.fromEntries(base.customers.map((c) => [c.id, c]));
    const empMap = Object.fromEntries(base.employees.map((e) => [e.id, e]));

    const activeJobs = base.jobs.filter((j) => !["delivered", "cancelled"].includes(j.stage));
    const openAlts = base.alterations.filter((a) => !["delivered", "cancelled"].includes(a.status));
    const dueToday = activeJobs.filter((j) => j.delivery_date === today);
    const overdue = activeJobs.filter((j) => j.delivery_date && j.delivery_date < today);
    const trialsToday = activeJobs.filter((j) => j.trial_date === today);

    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set("#rep-p-active", String(activeJobs.length));
    set("#rep-p-due", String(dueToday.length));
    set("#rep-p-late", String(overdue.length));
    set("#rep-p-trials", String(trialsToday.length));
    set("#rep-p-alts", String(openAlts.length));

    const stageTbl = $("#rep-p-stage-table");
    if (stageTbl) {
      stageTbl.innerHTML =
        `<thead><tr><th>Stage</th><th>Jobs</th><th>Due Today</th><th>Overdue</th></tr></thead><tbody>` +
        STAGES.map((st) => {
          const rows = activeJobs.filter((j) => j.stage === st);
          const late = rows.filter((j) => j.delivery_date && j.delivery_date < today).length;
          const due = rows.filter((j) => j.delivery_date === today).length;
          return `<tr><td style="text-transform:capitalize"><strong>${esc(st)}</strong></td><td>${rows.length}</td><td>${due}</td><td style="${late ? "color:#7a2323;font-weight:600" : ""}">${late}</td></tr>`;
        }).join("") +
        `</tbody>`;
    }

    const tailorTbl = $("#rep-p-tailor-table");
    if (tailorTbl) {
      const grouped = new Map();
      for (const e of base.employees) {
        if (e.is_tailor) grouped.set(e.id, { name: e.full_name_en, active: 0, late: 0, alts: 0 });
      }
      for (const j of activeJobs) {
        const key = j.assigned_tailor_id || "__unassigned";
        if (!grouped.has(key)) grouped.set(key, { name: empMap[key]?.full_name_en || "Unassigned", active: 0, late: 0, alts: 0 });
        const g = grouped.get(key);
        g.active += 1;
        if (j.delivery_date && j.delivery_date < today) g.late += 1;
      }
      for (const a of openAlts) {
        const key = a.assigned_tailor_id || "__unassigned";
        if (!grouped.has(key)) grouped.set(key, { name: empMap[key]?.full_name_en || "Unassigned", active: 0, late: 0, alts: 0 });
        grouped.get(key).alts += 1;
      }
      const list = [...grouped.values()];
      tailorTbl.innerHTML = list.length
        ? `<thead><tr><th>Tailor</th><th>Active Jobs</th><th>Overdue</th><th>Open Alterations</th></tr></thead><tbody>` +
          list.map((g) => `<tr><td><strong>${esc(g.name)}</strong></td><td>${g.active}</td><td style="${g.late ? "color:#7a2323;font-weight:600" : ""}">${g.late}</td><td>${g.alts}</td></tr>`).join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No tailors or pending jobs yet.</td></tr></tbody>`;
    }

    cache.pendingRows = activeJobs.map((j) => {
      const c = custMap[j.customer_id];
      const t = empMap[j.assigned_tailor_id];
      const status = j.delivery_date && j.delivery_date < today ? "Overdue" : j.delivery_date === today ? "Due today" : "On track";
      return {
        job_number: j.job_number,
        client: c?.name || "Client",
        phone: c?.phone_display || "",
        design: j.design_title,
        stage: j.stage,
        tailor: t?.full_name_en || "Unassigned",
        trial_date: j.trial_date || "",
        delivery_date: j.delivery_date || "",
        status,
      };
    });

    const listTbl = $("#rep-p-jobs-table");
    if (listTbl) {
      listTbl.innerHTML = cache.pendingRows.length
        ? `<thead><tr><th>Job #</th><th>Client</th><th>Design</th><th>Stage</th><th>Tailor</th><th>Delivery</th><th>Status</th></tr></thead><tbody>` +
          cache.pendingRows
            .map((r) => `<tr>
              <td class="admin-nowrap" dir="ltr"><strong>${esc(r.job_number)}</strong></td>
              <td>${esc(r.client)}</td>
              <td>${esc(r.design)}</td>
              <td style="text-transform:capitalize">${esc(r.stage)}</td>
              <td>${esc(r.tailor)}</td>
              <td class="admin-nowrap" dir="ltr">${esc(r.delivery_date || "—")}</td>
              <td style="${r.status === "Overdue" ? "color:#7a2323;font-weight:600" : ""}">${esc(r.status)}</td>
            </tr>`)
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">All tailoring jobs are delivered or cancelled.</td></tr></tbody>`;
    }
  }

  function renderDues() {
    const base = cache.base;
    if (!base) return;
    const today = store.qatarToday();
    const custMap = Object.fromEntries(base.customers.map((c) => [c.id, c]));
    const rows = [];

    for (const j of base.jobs) {
      if (j.stage === "cancelled") continue;
      const bal = Number(j.balance_due_qar || 0);
      if (bal <= 0) continue;
      const c = custMap[j.customer_id];
      const refDate = j.delivery_date || String(j.created_at || "").slice(0, 10);
      const aged = Math.max(0, store.daysBetween(refDate, today));
      rows.push({
        type: `Job (${j.stage})`,
        ref: j.job_number,
        client: c?.name || "Client",
        phone: c?.phone_display || "",
        due_date: refDate,
        aged_days: aged,
        total: Number(j.total_price_qar || 0),
        paid: Number(j.advance_paid_qar || 0),
        balance: bal,
      });
    }

    for (const a of base.alterations) {
      if (a.status === "cancelled" || !a.is_chargeable) continue;
      const bal = Math.max(0, Number(a.fee_qar || 0) - Number(a.paid_qar || 0));
      if (bal <= 0) continue;
      const c = custMap[a.customer_id];
      const refDate = a.due_date || String(a.created_at || "").slice(0, 10);
      const aged = Math.max(0, store.daysBetween(refDate, today));
      rows.push({
        type: `Alteration (${a.status})`,
        ref: a.description.slice(0, 28),
        client: c?.name || "Client",
        phone: c?.phone_display || "",
        due_date: refDate,
        aged_days: aged,
        total: Number(a.fee_qar || 0),
        paid: Number(a.paid_qar || 0),
        balance: bal,
      });
    }

    rows.sort((a, b) => b.aged_days - a.aged_days || b.balance - a.balance);
    cache.duesRows = rows;

    const totalDue = rows.reduce((acc, r) => acc + r.balance, 0);
    const overDueCount = rows.filter((r) => r.aged_days > 0).length;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set("#rep-d-total", money(totalDue));
    set("#rep-d-items", String(rows.length));
    set("#rep-d-aged", String(overDueCount));

    const tbl = $("#rep-dues-table");
    if (!tbl) return;
    tbl.innerHTML = rows.length
      ? `<thead><tr><th>Ref / Type</th><th>Client</th><th>Due Date</th><th>Aged</th><th style="text-align:right">Total</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance Due</th><th>Remind</th></tr></thead><tbody>` +
        rows
          .map((r) => {
            const msg = `Hello ${r.client} — friendly reminder from Thobe Al-Meeza regarding ${r.ref}. Remaining balance due: ${money(r.balance)}. Thank you!`;
            const wa = r.phone ? waUrl(r.phone, msg) : "";
            return `<tr>
              <td><strong>${esc(r.ref)}</strong><div style="font-size:0.74rem;color:var(--ink-muted)">${esc(r.type)}</div></td>
              <td>${esc(r.client)}<div style="font-size:0.74rem;color:var(--ink-muted)" dir="ltr">${esc(r.phone || "")}</div></td>
              <td class="admin-nowrap" dir="ltr">${esc(r.due_date || "—")}</td>
              <td class="admin-nowrap" style="${r.aged_days > 0 ? "color:#7a2323;font-weight:600" : ""}">${r.aged_days > 0 ? `${r.aged_days}d` : "Current"}</td>
              <td dir="ltr" style="text-align:right">${money(r.total)}</td>
              <td dir="ltr" style="text-align:right">${money(r.paid)}</td>
              <td dir="ltr" style="text-align:right;font-weight:600">${money(r.balance)}</td>
              <td>${wa ? `<a class="btn-outline" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" style="min-height:30px;padding:0.2rem 0.6rem;font-size:0.72rem">WhatsApp</a>` : "—"}</td>
            </tr>`;
          })
          .join("") +
        `</tbody>`
      : `<tbody><tr><td class="admin-empty">Zero unpaid customer balances right now.</td></tr></tbody>`;
  }

  function renderProfit() {
    const p = cache.profit;
    if (!p) return;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set("#rep-pr-rev", money(p.netRevenue));
    set("#rep-pr-cogs", money(p.totalCogs));
    set("#rep-pr-gross", money(p.grossProfit));
    set("#rep-pr-net", money(p.netProfit));
    set("#rep-pr-margin", `${p.marginPct.toFixed(1)}%`);

    set("#rep-pr-pos-net", money(p.posNet));
    set("#rep-pr-tl-net", money(p.tailoringNet));
    set("#rep-pr-pos-cogs", money(p.posCogs));
    set("#rep-pr-mat-cogs", money(p.tailoringFabricCost));
    set("#rep-pr-exp", money(p.operatingExpenses));
    set("#rep-pr-sal", money(p.paidSalaries));
  }

  async function refresh() {
    if (!store) return;
    ensureDates();
    syncTabButtons();
    const fromDate = $("#rep-from")?.value || "";
    const toDate = $("#rep-to")?.value || "";

    try {
      const tasks = [store.loadBaseTailoring().then((d) => { cache.base = d; })];
      if (canSeeSales()) tasks.push(store.loadSalesAndCollections(fromDate, toDate).then((d) => { cache.sales = d; }));
      if (canSeeProfit()) tasks.push(store.loadOwnerProfit(fromDate, toDate).then((d) => { cache.profit = d; }));
      await Promise.all(tasks);
      renderPending();
      renderDues();
      if (canSeeSales()) renderSales();
      if (canSeeProfit()) renderProfit();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load reports.", true);
    }
  }

  function exportActiveCsv() {
    const fromDate = $("#rep-from")?.value || "all";
    const toDate = $("#rep-to")?.value || store.qatarToday();
    if (activeTab === "sales" && cache.sales) {
      store.downloadCsv(
        `thobe-al-meeza-sales-${fromDate}-to-${toDate}.csv`,
        ["Date", "Source", "Ref", "Method", "Note", "Amount_QAR"],
        cache.sales.ledger.map((r) => [r.date, r.source, r.ref, r.method, r.note, r.amount.toFixed(2)])
      );
    } else if (activeTab === "pending") {
      store.downloadCsv(
        `thobe-al-meeza-pending-orders-${store.qatarToday()}.csv`,
        ["Job_Number", "Client", "Phone", "Design", "Stage", "Tailor", "Trial_Date", "Delivery_Date", "Status"],
        cache.pendingRows.map((r) => [r.job_number, r.client, r.phone, r.design, r.stage, r.tailor, r.trial_date, r.delivery_date, r.status])
      );
    } else if (activeTab === "dues") {
      store.downloadCsv(
        `thobe-al-meeza-customer-dues-${store.qatarToday()}.csv`,
        ["Type", "Ref", "Client", "Phone", "Due_Date", "Aged_Days", "Total_QAR", "Paid_QAR", "Balance_Due_QAR"],
        cache.duesRows.map((r) => [r.type, r.ref, r.client, r.phone, r.due_date, r.aged_days, r.total.toFixed(2), r.paid.toFixed(2), r.balance.toFixed(2)])
      );
    } else if (activeTab === "profit" && cache.profit) {
      const p = cache.profit;
      store.downloadCsv(
        `thobe-al-meeza-profit-${fromDate}-to-${toDate}.csv`,
        ["Line_Item", "Amount_QAR"],
        [
          ["POS Net Revenue", p.posNet.toFixed(2)],
          ["Tailoring & Alteration Net Collected", p.tailoringNet.toFixed(2)],
          ["Total Net Revenue", p.netRevenue.toFixed(2)],
          ["POS COGS (snapshot)", p.posCogs.toFixed(2)],
          ["Tailoring Shop Fabric Cost (avg unit cost)", p.tailoringFabricCost.toFixed(2)],
          ["Total COGS", p.totalCogs.toFixed(2)],
          ["Gross Profit", p.grossProfit.toFixed(2)],
          ["Operating Expenses", p.operatingExpenses.toFixed(2)],
          ["Paid Salaries", p.paidSalaries.toFixed(2)],
          ["Net Profit", p.netProfit.toFixed(2)],
          ["Net Margin %", p.marginPct.toFixed(1)],
        ]
      );
    }
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    document.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-rep-tab]");
      if (tab) {
        activeTab = tab.dataset.repTab;
        syncTabButtons();
        return;
      }
      if (e.target.closest('[data-nav="reports"]')) {
        refresh();
      }
    });

    $("#rep-run-btn")?.addEventListener("click", refresh);
    $("#rep-csv-btn")?.addEventListener("click", exportActiveCsv);
  }

  window.REPORTS_UI = {
    init(nextCtx) {
      ctx = nextCtx;
      store = window.REPORTS_STORE.createSupabaseAdapter();
      activeTab = canSeeSales() ? "sales" : "pending";
      bindOnce();
      syncTabButtons();
      return { refresh };
    },
  };
})();
