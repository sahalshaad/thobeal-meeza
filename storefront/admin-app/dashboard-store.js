/* Live Dashboard Data Adapter (Owner-Only).
   Supabase: calls atomic OWNER_ONLY RPC `get_dashboard_summary(p_from, p_to)`.
   Test Mode (!db): computes identical totals directly from localStorage — zero sample data. */
(() => {
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

  function qatarToday() {
    if (window.POS_STORE?.qatarToday) return window.POS_STORE.qatarToday();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    return `${parts.find((p) => p.type === "year").value}-${parts.find((p) => p.type === "month").value}-${parts.find((p) => p.type === "day").value}`;
  }

  function addDays(dateStr, delta) {
    const d = new Date(`${dateStr}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  function read(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      return JSON.parse(raw) ?? structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function createLocalStore(ctx) {
    return {
      qatarToday,
      addDays,
      async getSummary(fromDate, toDate) {
        if (ctx.getRole() !== "owner") {
          throw new Error("OWNER_ONLY: Dashboard metrics and costs are restricted to the Owner.");
        }
        const today = qatarToday();
        const monthStart = `${today.slice(0, 7)}-01`;
        const to = toDate || today;
        const from = fromDate ? (fromDate > to ? to : fromDate) : addDays(today, -29);

        const sales = read("tam_demo_sales", []).filter((s) => s.status !== "cancelled");
        const saleItems = read("tam_demo_sale_items", []);
        const returns = read("tam_demo_returns", []);
        const products = read("tam_demo_products", []);
        const variants = read("tam_demo_variants", []).filter((v) => v.active !== false);
        const varCosts = read("tam_demo_variant_costs", {});
        const materials = read("tam_demo_materials", []).filter((m) => m.active !== false);
        const matCosts = read("tam_demo_material_costs", {});
        const suppliers = read("tam_demo_suppliers", []).filter((s) => s.active !== false);
        const purchases = read("tam_demo_purchases", []).filter((p) => p.status !== "cancelled");
        const payments = read("tam_demo_supplier_payments", []);
        const prodOrders = read("tam_demo_prod_orders", []);
        const prodLines = read("tam_demo_prod_lines", []);
        const prodComps = read("tam_demo_prod_completions", []);
        const webOrders = read("tam_demo_orders", []);

        const netFor = (lo, hi) => {
          const sList = sales.filter((s) => s.business_date >= lo && s.business_date <= hi);
          const gross = sList.reduce((a, s) => a + Number(s.total || 0), 0);
          const ref = returns
            .filter((r) => r.business_date >= lo && r.business_date <= hi)
            .reduce((a, r) => a + Number(r.refund_amount || 0), 0);
          return { net: Math.max(0, round2(gross - ref)), bills: sList.length };
        };

        const todayStats = netFor(today, today);
        const monthStats = netFor(monthStart, today);
        const rangeStats = netFor(from, to);

        const prodMap = new Map(products.map((p) => [p.id, p]));
        let stockCost = 0;
        let stockRetail = 0;
        let stockUnits = 0;
        const catMap = new Map();

        for (const v of variants) {
          const p = prodMap.get(v.product_id);
          if (!p) continue;
          const qty = Number(v.stock_qty || 0);
          const cost = Number(varCosts[v.id] || 0);
          const price = Number(p.price || 0);
          stockUnits += qty;
          stockCost += qty * cost;
          stockRetail += qty * price;

          const cat = String(p.category || "").trim() || "Uncategorized";
          if (!catMap.has(cat)) catMap.set(cat, { category: cat, units: 0, cost_value: 0, retail_value: 0, sizes: new Map() });
          const c = catMap.get(cat);
          c.units += qty;
          c.cost_value += qty * cost;
          c.retail_value += qty * price;
          c.sizes.set(v.size, (c.sizes.get(v.size) || 0) + qty);
        }

        const stock_by_category = [...catMap.values()]
          .map((c) => ({
            category: c.category,
            units: c.units,
            cost_value: round2(c.cost_value),
            retail_value: round2(c.retail_value),
            sizes_summary: [...c.sizes.entries()]
              .sort(([a], [b]) => String(a).localeCompare(String(b)))
              .map(([sz, q]) => `${sz}: ${q}`)
              .join(" · "),
          }))
          .sort((a, b) => b.units - a.units || a.category.localeCompare(b.category));

        const matValue = round2(materials.reduce((a, m) => a + Number(m.stock_qty || 0) * Number(matCosts[m.id]?.avg_unit_cost || 0), 0));
        const supPurchased = purchases.reduce((a, p) => a + Number(p.total || 0), 0);
        const supPaid = payments.reduce((a, p) => a + Number(p.amount || 0), 0);
        const supOwed = Math.max(0, round2(supPurchased - supPaid));

        // Daily series (cap 92 days for clean chart)
        const minFrom = addDays(to, -91);
        const sFrom = from < minFrom ? minFrom : from;
        const series = [];
        for (let cur = sFrom; cur <= to; cur = addDays(cur, 1)) {
          const day = netFor(cur, cur);
          series.push({ date: cur, net_sales: day.net, bills: day.bills });
        }

        const pStatus = { planned: 0, cutting: 0, stitching: 0, finishing: 0, completed: 0 };
        const activeOrdIds = new Set();
        for (const o of prodOrders) {
          if (o.status in pStatus) pStatus[o.status] += 1;
          if (["planned", "cutting", "stitching", "finishing"].includes(o.status)) activeOrdIds.add(o.id);
        }
        const remUnits = prodLines
          .filter((l) => activeOrdIds.has(l.order_id))
          .reduce((a, l) => a + Math.max(0, Number(l.planned_qty || 0) - Number(l.completed_qty || 0) - Number(l.cancelled_qty || 0)), 0);

        const lowMat = materials
          .filter((m) => round3(m.stock_qty) <= round3(m.reorder_level))
          .sort((a, b) => (Number(a.stock_qty) - Number(a.reorder_level)) - (Number(b.stock_qty) - Number(b.reorder_level)))
          .slice(0, 5)
          .map((m) => ({ kind: "material", name: m.name, meta: m.unit, qty: round3(m.stock_qty), alert_level: round3(m.reorder_level), target: "materials" }));

        const lowDress = variants
          .filter((v) => prodMap.get(v.product_id)?.active !== false && Number(v.stock_qty) <= 0)
          .slice(0, 5)
          .map((v) => ({ kind: "dress", name: `${prodMap.get(v.product_id)?.name || "Dress"} (${v.size})`, meta: v.sku || "", qty: Number(v.stock_qty || 0), alert_level: 0, target: "inventory" }));

        // Best sellers in selected range (net of returns)
        const rangeSaleIds = new Set(sales.filter((s) => s.business_date >= from && s.business_date <= to).map((s) => s.id));
        const bestMap = new Map();
        for (const si of saleItems) {
          if (!rangeSaleIds.has(si.sale_id)) continue;
          const netQty = Math.max(0, Number(si.qty || 0) - Number(si.returned_qty || 0));
          if (netQty <= 0) continue;
          const nm = si.product_name_snapshot || si.name || "Dress";
          const rev = (Number(si.line_total || 0) / Math.max(1, Number(si.qty || 1))) * netQty;
          const cur = bestMap.get(nm) || { name: nm, units: 0, revenue: 0 };
          cur.units += netQty;
          cur.revenue += rev;
          bestMap.set(nm, cur);
        }
        const best_sellers = [...bestMap.values()]
          .map((b) => ({ ...b, revenue: round2(b.revenue) }))
          .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
          .slice(0, 5);

        const recent_activity = [
          ...sales.map((s) => ({ kind: "sale", title: `Receipt ${s.receipt_no}`, detail: `QAR ${Number(s.total || 0).toFixed(2)} · ${s.payment_method}`, created_at: s.created_at, target: "receipts" })),
          ...webOrders.map((o) => ({ kind: "order", title: `Web order · ${o.name}`, detail: `${o.product} (${o.size || "—"}) x${o.quantity}`, created_at: o.created_at, target: "orders" })),
          ...purchases.map((p) => ({ kind: "purchase", title: `PO ${p.po_no} received`, detail: `QAR ${Number(p.total || 0).toFixed(2)}`, created_at: p.created_at, target: "purchases" })),
          ...prodComps.map((c) => ({ kind: "production", title: "Production batch completed", detail: `+${c.total_qty} dress(es) added to stock`, created_at: c.created_at, target: "production" })),
        ]
          .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
          .slice(0, 8);

        return {
          range: { from, to, today },
          sales_today: todayStats.net,
          bills_today: todayStats.bills,
          sales_month: monthStats.net,
          bills_month: monthStats.bills,
          sales_range: rangeStats.net,
          bills_range: rangeStats.bills,
          stock_cost_value: round2(stockCost),
          stock_retail_value: round2(stockRetail),
          stock_units: stockUnits,
          material_value: matValue,
          material_count: materials.length,
          suppliers_active: suppliers.length,
          suppliers_owed: supOwed,
          production_in_progress: activeOrdIds.size,
          production_remaining_units: remUnits,
          production_status: pStatus,
          stock_by_category,
          sales_series: series,
          low_stock_alerts: [...lowMat, ...lowDress],
          best_sellers,
          recent_activity,
        };
      },
    };
  }

  function createSupabaseStore() {
    return {
      qatarToday,
      addDays,
      async getSummary(fromDate, toDate) {
        const { data, error } = await db.rpc("get_dashboard_summary", {
          p_from: fromDate || null,
          p_to: toDate || null,
        });
        if (error) throw new Error(error.message);
        return data;
      },
    };
  }

  window.DASHBOARD_STORE = {
    qatarToday,
    addDays,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalStore(ctx);
    },
  };
})();
