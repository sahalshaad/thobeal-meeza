/* Owner Live Dashboard UI — Zero sample data, SVG charts (no external libs),
   Date range filter, Global quick search (⌘K / /), Alert bell, Role-gated. */
(() => {
  const money = (v) => (window.POS_PRINT ? window.POS_PRINT.money(v) : `QAR ${Number(v || 0).toFixed(2)}`);
  const fmtQty = (v) => Number(v || 0).toFixed(3).replace(/\.?0+$/, "") || "0";

  let ctx = null;
  let store = null;
  let preset = "30d";
  let lastData = null;

  const isOwner = () => ctx?.getRole() === "owner";

  function relTime(iso) {
    if (!iso) return "";
    const diff = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (diff < 1) return "Just now";
    if (diff < 60) return `${diff}m ago`;
    const h = Math.floor(diff / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  }

  function getRange() {
    const today = store.qatarToday();
    if (preset === "today") return { from: today, to: today };
    if (preset === "7d") return { from: store.addDays(today, -6), to: today };
    if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
    if (preset === "all") return { from: "2020-01-01", to: today };
    if (preset === "custom") {
      return {
        from: $("#dash-from")?.value || store.addDays(today, -29),
        to: $("#dash-to")?.value || today,
      };
    }
    return { from: store.addDays(today, -29), to: today };
  }

  function renderSalesChart(series) {
    const host = $("#dash-sales-chart");
    if (!host) return;
    const total = series.reduce((a, p) => a + Number(p.net_sales || 0), 0);
    if (!series.length || total <= 0) {
      host.innerHTML = `<div class="dash-empty">No sales recorded in this date range yet. Completed counter bills will plot here automatically.</div>`;
      return;
    }
    const W = 540, H = 205, PL = 52, PR = 14, PT = 16, PB = 28;
    const maxV = Math.max(10, ...series.map((p) => Number(p.net_sales || 0)));
    const niceMax = Math.ceil(maxV / 10) * 10;
    const stepX = series.length > 1 ? (W - PL - PR) / (series.length - 1) : 0;
    const px = (i) => (series.length > 1 ? PL + i * stepX : PL + (W - PL - PR) / 2);
    const py = (v) => PT + (1 - Number(v || 0) / niceMax) * (H - PT - PB);

    const pts = series.map((p, i) => `${px(i).toFixed(1)},${py(p.net_sales).toFixed(1)}`);
    const linePath = `M ${pts.join(" L ")}`;
    const areaPath = `${linePath} L ${px(series.length - 1).toFixed(1)},${H - PB} L ${px(0).toFixed(1)},${H - PB} Z`;

    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((t) => {
        const y = PT + (1 - t) * (H - PT - PB);
        const val = Math.round(niceMax * t);
        return `<line x1="${PL}" y1="${y}" x2="${W - PR}" y2="${y}" class="dash-grid-line"/><text x="${PL - 6}" y="${y + 4}" text-anchor="end" class="dash-axis-txt">${val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : val}</text>`;
      })
      .join("");

    const labelStep = Math.max(1, Math.ceil(series.length / 5));
    const xLabels = series
      .map((p, i) => (i === 0 || i === series.length - 1 || i % labelStep === 0 ? `<text x="${px(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="dash-axis-txt">${esc(p.date.slice(5))}</text>` : ""))
      .join("");

    const dots = series
      .map((p, i) => `<circle cx="${px(i).toFixed(1)}" cy="${py(p.net_sales).toFixed(1)}" r="${Number(p.net_sales) > 0 ? 3.5 : 2}" class="dash-dot" data-idx="${i}" tabindex="0" aria-label="${esc(p.date)}: ${money(p.net_sales)}, ${p.bills} bill(s)"/>`)
      .join("");

    host.innerHTML = `
      <div class="dash-chart-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="dash-svg" role="img" aria-label="Daily net sales chart">
          <defs>
            <linearGradient id="dashAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2577E3" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#2577E3" stop-opacity="0.01"/>
            </linearGradient>
          </defs>
          ${grid}
          <path d="${areaPath}" fill="url(#dashAreaGrad)"/>
          <path d="${linePath}" fill="none" stroke="#2577E3" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
          ${dots}
          ${xLabels}
        </svg>
        <div class="dash-tooltip" id="dash-chart-tip" hidden></div>
      </div>`;

    const tip = $("#dash-chart-tip");
    const showTip = (el) => {
      const p = series[Number(el.dataset.idx)];
      if (!p || !tip) return;
      tip.innerHTML = `<strong>${esc(p.date)}</strong><span>${money(p.net_sales)} · ${p.bills} bill(s)</span>`;
      tip.hidden = false;
    };
    host.querySelectorAll(".dash-dot").forEach((dot) => {
      dot.addEventListener("mouseenter", () => showTip(dot));
      dot.addEventListener("focus", () => showTip(dot));
      dot.addEventListener("mouseleave", () => { if (tip) tip.hidden = true; });
      dot.addEventListener("blur", () => { if (tip) tip.hidden = true; });
    });
  }

  function renderProductionDonut(statusObj) {
    const host = $("#dash-prod-donut");
    if (!host) return;
    const rows = [
      { key: "planned", label: "Planned", color: "#93C5FD", count: Number(statusObj?.planned || 0) },
      { key: "cutting", label: "Cutting", color: "#38BDF8", count: Number(statusObj?.cutting || 0) },
      { key: "stitching", label: "Stitching", color: "#2577E3", count: Number(statusObj?.stitching || 0) },
      { key: "finishing", label: "Finishing", color: "#18B8B0", count: Number(statusObj?.finishing || 0) },
      { key: "completed", label: "Completed", color: "#16A34A", count: Number(statusObj?.completed || 0) },
    ];
    const total = rows.reduce((a, r) => a + r.count, 0);
    if (total === 0) {
      host.innerHTML = `<div class="dash-empty">No production orders yet. Create a batch in Production to track progress here.</div>`;
      return;
    }

    const R = 54, C = 2 * Math.PI * R;
    let offset = 0;
    const arcs = rows
      .filter((r) => r.count > 0)
      .map((r) => {
        const len = (r.count / total) * C;
        const arc = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${r.color}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)"/>`;
        offset += len;
        return arc;
      })
      .join("");

    const legend = rows
      .map(
        (r) => `<div class="dash-legend-row"><span class="dash-legend-dot" style="background:${r.color}"></span><span>${esc(r.label)}</span><strong>${r.count}</strong><small>${Math.round((r.count / total) * 100)}%</small></div>`
      )
      .join("");

    host.innerHTML = `
      <div class="dash-donut-layout">
        <svg viewBox="0 0 140 140" class="dash-donut-svg" role="img" aria-label="Production status breakdown">
          <circle cx="70" cy="70" r="${R}" fill="none" stroke="#E6EFF8" stroke-width="18"/>
          ${arcs}
          <text x="70" y="67" text-anchor="middle" class="dash-donut-num">${total}</text>
          <text x="70" y="84" text-anchor="middle" class="dash-donut-lbl">Orders</text>
        </svg>
        <div class="dash-legend">${legend}</div>
      </div>`;
  }

  function renderStockByCategory(cats) {
    const tbl = $("#dash-stock-cat");
    if (!tbl) return;
    if (!cats.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No dress stock recorded yet. Add dresses and enter opening stock under Inventory &amp; Stock.</td></tr></tbody>`;
      return;
    }
    const maxUnits = Math.max(1, ...cats.map((c) => Number(c.units || 0)));
    tbl.innerHTML =
      `<thead><tr><th>Category</th><th>Sizes</th><th>Units</th><th>Share</th><th>Cost Value</th></tr></thead><tbody>` +
      cats
        .map((c) => {
          const pct = Math.round((Number(c.units || 0) / maxUnits) * 100);
          return `<tr>
            <td><strong>${esc(c.category)}</strong></td>
            <td><small class="dash-muted">${esc(c.sizes_summary || "—")}</small></td>
            <td class="admin-nowrap"><strong>${Number(c.units)}</strong></td>
            <td style="min-width:68px"><div class="dash-bar"><span style="width:${pct}%"></span></div></td>
            <td dir="ltr" class="admin-nowrap"><strong>${money(c.cost_value)}</strong></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderLowStock(alerts) {
    const el = $("#dash-low-stock");
    if (!el) return;
    if (!alerts.length) {
      el.innerHTML = `<div class="dash-empty">No low-stock alerts right now. All tracked materials and dresses are stocked.</div>`;
      return;
    }
    el.innerHTML = alerts
      .map(
        (a) => `<button type="button" class="dash-alert-row" data-go="${esc(a.target)}">
          <span class="dash-alert-main"><strong>${esc(a.name)}</strong><small>${esc(a.kind === "material" ? `Alert at ${fmtQty(a.alert_level)} ${a.meta}` : a.meta || "Ready-made dress")}</small></span>
          <span class="dash-alert-pill">${a.kind === "material" ? `${fmtQty(a.qty)} left` : "Sold out"}</span>
        </button>`
      )
      .join("");
  }

  function renderBestSellers(list) {
    const el = $("#dash-best-sellers");
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="dash-empty">No completed sales in this date range yet. Best sellers appear after counter bills are saved.</div>`;
      return;
    }
    const maxUnits = Math.max(1, ...list.map((b) => Number(b.units || 0)));
    el.innerHTML = list
      .map((b) => {
        const pct = Math.round((Number(b.units) / maxUnits) * 100);
        return `<div class="dash-best-row">
          <div class="dash-best-head"><strong>${esc(b.name)}</strong><span dir="ltr">${money(b.revenue)}</span></div>
          <div class="dash-best-sub"><div class="dash-bar dash-bar--teal"><span style="width:${pct}%"></span></div><small>${b.units} sold</small></div>
        </div>`;
      })
      .join("");
  }

  function renderRecentActivity(list) {
    const el = $("#dash-recent");
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="dash-empty">No activity yet. Counter bills, web orders, POs, and completed batches will show here live.</div>`;
      return;
    }
    const icons = {
      sale: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>`,
      order: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M6 2L3 6v14h18V6l-3-4H6z"/><line x1="3" y1="6" x2="21" y2="6"/></svg>`,
      purchase: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="4" width="18" height="16"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="13" y2="13"/></svg>`,
      production: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    };
    el.innerHTML = list
      .map(
        (ev) => `<button type="button" class="dash-act-row" data-go="${esc(ev.target)}">
          <span class="dash-act-icon dash-act-icon--${esc(ev.kind)}">${icons[ev.kind] || icons.order}</span>
          <span class="dash-act-text"><strong>${esc(ev.title)}</strong><small>${esc(ev.detail)}</small></span>
          <span class="dash-act-time">${esc(relTime(ev.created_at))}</span>
        </button>`
      )
      .join("");
  }

  function syncTopBell() {
    const badge = $("#topbar-bell-count");
    if (!badge) return;
    let total = 0;
    document.querySelectorAll(".admin-sidebar-nav .admin-nav-items .admin-nav-count, #nav-crm-count").forEach((b) => {
      if (!b.hidden) total += Math.max(0, Number(b.textContent) || 0);
    });
    badge.textContent = String(total);
    badge.hidden = total === 0;
  }

  function renderAll(d) {
    lastData = d;
    if ($("#dash-sales-today")) $("#dash-sales-today").textContent = money(d.sales_today);
    if ($("#dash-sales-month-sub")) $("#dash-sales-month-sub").textContent = `This month: ${money(d.sales_month)} (${d.bills_month} bills)`;
    if ($("#dash-stock-val")) $("#dash-stock-val").textContent = money(d.stock_cost_value);
    if ($("#dash-stock-sub")) $("#dash-stock-sub").textContent = `${d.stock_units} dress(es) · Materials: ${money(d.material_value)}`;
    if ($("#dash-prod-active")) $("#dash-prod-active").textContent = String(d.production_in_progress);
    if ($("#dash-prod-sub")) $("#dash-prod-sub").textContent = `${d.production_remaining_units} pcs remaining`;
    if ($("#dash-sup-owed")) $("#dash-sup-owed").textContent = money(d.suppliers_owed);
    if ($("#dash-sup-sub")) $("#dash-sup-sub").textContent = `${d.suppliers_active} active supplier(s)`;
    if ($("#dash-range-total")) $("#dash-range-total").textContent = `${money(d.sales_range)} · ${d.bills_range} bill(s)`;

    if ($("#dash-flow-sup")) $("#dash-flow-sup").textContent = `${d.suppliers_active} active`;
    if ($("#dash-flow-mat")) $("#dash-flow-mat").textContent = `${d.material_count} items`;
    if ($("#dash-flow-prod")) $("#dash-flow-prod").textContent = `${d.production_in_progress} active`;
    if ($("#dash-flow-stk")) $("#dash-flow-stk").textContent = `${d.stock_units} pcs`;
    if ($("#dash-flow-sales")) $("#dash-flow-sales").textContent = `${d.bills_range} bills`;

    renderStockByCategory(d.stock_by_category || []);
    renderSalesChart(d.sales_series || []);
    renderProductionDonut(d.production_status || {});
    renderLowStock(d.low_stock_alerts || []);
    renderBestSellers(d.best_sellers || []);
    renderRecentActivity(d.recent_activity || []);
    syncTopBell();
  }

  async function refresh() {
    if (!store || !isOwner()) {
      syncTopBell();
      return;
    }
    try {
      const { from, to } = getRange();
      const summary = await store.getSummary(from, to);
      renderAll(summary);
    } catch (err) {
      ctx?.say(err?.message || "Could not load dashboard metrics.", true);
    }
  }

  function setupGlobalSearch() {
    const input = $("#global-search");
    const menu = $("#global-search-results");
    if (!input || !menu) return;

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.focus();
      } else if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) {
        e.preventDefault();
        input.focus();
      } else if (e.key === "Escape" && !menu.hidden) {
        menu.hidden = true;
      }
    });

    const update = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { menu.hidden = true; return; }
      const links = [...document.querySelectorAll(".admin-sidebar-nav [data-nav]")]
        .filter((a) => !a.hidden && !a.closest("[hidden].admin-nav-group"))
        .map((a) => ({ nav: a.dataset.nav, label: a.textContent.replace(/\d+$/, "").trim() }))
        .filter((x) => x.label.toLowerCase().includes(q))
        .slice(0, 7);

      menu.innerHTML = links.length
        ? links.map((l) => `<button type="button" class="dash-search-item" data-go="${esc(l.nav)}">${esc(l.label)}</button>`).join("")
        : `<div class="dash-search-empty">No matching screen for "${esc(input.value.trim())}".</div>`;
      menu.hidden = false;
    };

    input.addEventListener("input", update);
    input.addEventListener("focus", update);
    menu.addEventListener("click", (e) => {
      if (e.target.closest("[data-go]")) {
        menu.hidden = true;
        input.value = "";
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".admin-global-search")) menu.hidden = true;
    });
  }

  function bindEvents() {
    $("#dash-date-preset")?.addEventListener("change", (e) => {
      preset = e.target.value;
      const customWrap = $("#dash-custom-range");
      if (customWrap) customWrap.hidden = preset !== "custom";
      if (preset !== "custom") refresh();
    });
    $("#dash-apply-range")?.addEventListener("click", refresh);
    $("#topbar-bell")?.addEventListener("click", () => {
      const target = lastData?.low_stock_alerts?.[0]?.target || "orders";
      ctx?.navigate?.(isOwner() ? target : "my-attendance");
    });
    setupGlobalSearch();
  }

  window.DASHBOARD_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.DASHBOARD_STORE.create(ctx);
      bindEvents();
      return { refresh, syncTopBell, store };
    },
  };
})();
