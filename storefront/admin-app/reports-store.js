/* Unified Reports Data Adapter — Sales & Collections, Pending Orders,
   Customer Dues, and Owner-Only Profit Report (POS + Tailoring + Alterations).
   Uses existing Supabase RLS strictly; zero cost/salary reads for non-owners. */
(() => {
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const qatarToday = () => window.CRM_STORE?.qatarToday?.() || new Date().toISOString().slice(0, 10);

  const daysBetween = (earlierIso, laterIso) => {
    if (!earlierIso || !laterIso) return 0;
    const a = Date.parse(`${String(earlierIso).slice(0, 10)}T00:00:00Z`);
    const b = Date.parse(`${String(laterIso).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    return Math.round((b - a) / 86400000);
  };

  // Safe CSV export (neutralizes spreadsheet formula injection)
  function csvCell(val) {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  }

  function downloadCsv(filename, headers, rows) {
    const lines = [headers.map(csvCell).join(",")];
    for (const r of rows) lines.push(r.map(csvCell).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function createSupabaseAdapter() {
    async function loadBaseTailoring() {
      const [jobsRes, altsRes, custRes, empRes] = await Promise.all([
        db.from("tailoring_orders").select("id, job_number, customer_id, design_title, assigned_tailor_id, stage, priority, trial_date, delivery_date, total_price_qar, advance_paid_qar, balance_due_qar, created_at").order("delivery_date", { ascending: true }),
        db.from("tailoring_alterations").select("id, tailoring_order_id, customer_id, description, reason, is_chargeable, fee_qar, paid_qar, assigned_tailor_id, due_date, status, created_at").order("created_at", { ascending: false }),
        db.from("customers").select("id, name, phone_display").order("name", { ascending: true }).then((r) => r, () => ({ data: [] })),
        db.from("employees").select("id, full_name_en, is_tailor, specialty, status").eq("status", "active").order("full_name_en", { ascending: true }).then((r) => r, () => ({ data: [] })),
      ]);
      if (jobsRes.error) throw new Error(jobsRes.error.message);
      if (altsRes.error) throw new Error(altsRes.error.message);
      return {
        jobs: jobsRes.data || [],
        alterations: altsRes.data || [],
        customers: Array.isArray(custRes.data) ? custRes.data : [],
        employees: Array.isArray(empRes.data) ? empRes.data : [],
      };
    }

    async function loadSalesAndCollections(fromDate, toDate) {
      let sQ = db.from("sales").select("id, receipt_no, business_date, customer_name, total, payment_method, status").neq("status", "cancelled").order("business_date", { ascending: false });
      let rQ = db.from("sale_returns").select("id, return_no, business_date, refund_amount, refund_method").order("business_date", { ascending: false });
      let tpQ = db.from("tailoring_payments").select("id, receipt_code, business_date, tailoring_order_id, alteration_id, payment_type, method, amount_qar, notes").order("business_date", { ascending: false });
      if (fromDate) {
        sQ = sQ.gte("business_date", fromDate);
        rQ = rQ.gte("business_date", fromDate);
        tpQ = tpQ.gte("business_date", fromDate);
      }
      if (toDate) {
        sQ = sQ.lte("business_date", toDate);
        rQ = rQ.lte("business_date", toDate);
        tpQ = tpQ.lte("business_date", toDate);
      }
      const [sRes, rRes, tpRes] = await Promise.all([sQ, rQ, tpQ]);
      if (sRes.error) throw new Error(sRes.error.message);
      if (rRes.error) throw new Error(rRes.error.message);
      if (tpRes.error) throw new Error(tpRes.error.message);

      const sales = sRes.data || [];
      const returns = rRes.data || [];
      const tlPays = tpRes.data || [];

      const byMethod = {
        pos: { cash: 0, card: 0, other: 0 },
        posRefunds: { cash: 0, card: 0, other: 0 },
        tailoring: { cash: 0, card: 0, bank_transfer: 0 },
        alteration: { cash: 0, card: 0, bank_transfer: 0 },
        tlRefunds: { cash: 0, card: 0, bank_transfer: 0 },
      };

      const ledger = [];

      for (const s of sales) {
        const amt = Number(s.total || 0);
        const m = s.payment_method === "cash" ? "cash" : s.payment_method === "card" ? "card" : "other";
        byMethod.pos[m] += amt;
        ledger.push({ date: s.business_date, source: "POS Sale", ref: s.receipt_no, method: s.payment_method || "cash", note: s.customer_name || "", amount: round2(amt) });
      }
      for (const r of returns) {
        const amt = Number(r.refund_amount || 0);
        const m = r.refund_method === "cash" ? "cash" : r.refund_method === "card" ? "card" : "other";
        byMethod.posRefunds[m] += amt;
        ledger.push({ date: r.business_date, source: "POS Refund", ref: r.return_no, method: r.refund_method || "cash", note: "", amount: round2(-amt) });
      }
      for (const p of tlPays) {
        const amt = Number(p.amount_qar || 0);
        const m = ["cash", "card", "bank_transfer"].includes(p.method) ? p.method : "cash";
        if (p.payment_type === "refund") {
          byMethod.tlRefunds[m] += amt;
          ledger.push({ date: p.business_date, source: "Tailoring Refund", ref: p.receipt_code, method: m, note: p.notes || "", amount: round2(-amt) });
        } else if (p.tailoring_order_id) {
          byMethod.tailoring[m] += amt;
          ledger.push({ date: p.business_date, source: `Tailoring (${p.payment_type})`, ref: p.receipt_code, method: m, note: p.notes || "", amount: round2(amt) });
        } else {
          byMethod.alteration[m] += amt;
          ledger.push({ date: p.business_date, source: `Alteration (${p.payment_type})`, ref: p.receipt_code, method: m, note: p.notes || "", amount: round2(amt) });
        }
      }

      ledger.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

      const netCash = round2(byMethod.pos.cash - byMethod.posRefunds.cash + byMethod.tailoring.cash + byMethod.alteration.cash - byMethod.tlRefunds.cash);
      const netCard = round2(byMethod.pos.card - byMethod.posRefunds.card + byMethod.tailoring.card + byMethod.alteration.card - byMethod.tlRefunds.card);
      const netTransfer = round2(byMethod.tailoring.bank_transfer + byMethod.alteration.bank_transfer - byMethod.tlRefunds.bank_transfer);
      const netOther = round2(byMethod.pos.other - byMethod.posRefunds.other);
      const posNet = round2(byMethod.pos.cash + byMethod.pos.card + byMethod.pos.other - byMethod.posRefunds.cash - byMethod.posRefunds.card - byMethod.posRefunds.other);
      const tailoringNet = round2(byMethod.tailoring.cash + byMethod.tailoring.card + byMethod.tailoring.bank_transfer + byMethod.alteration.cash + byMethod.alteration.card + byMethod.alteration.bank_transfer - byMethod.tlRefunds.cash - byMethod.tlRefunds.card - byMethod.tlRefunds.bank_transfer);
      const grandNet = round2(netCash + netCard + netTransfer + netOther);

      return { byMethod, netCash, netCard, netTransfer, netOther, posNet, tailoringNet, grandNet, counts: { posSales: sales.length, posReturns: returns.length, tailoringTx: tlPays.length }, ledger };
    }

    async function loadOwnerProfit(fromDate, toDate) {
      const salesColl = await loadSalesAndCollections(fromDate, toDate);

      let eQ = db.from("expenses").select("amount, category, business_date");
      let salQ = db.from("salary_records").select("net_pay, payment_status, payment_date").eq("payment_status", "paid");
      let movQ = db.from("material_stock_movements").select("material_id, movement_type, qty_delta, created_at").in("movement_type", ["tailoring_out", "tailoring_return"]);

      if (fromDate) {
        eQ = eQ.gte("business_date", fromDate);
        salQ = salQ.gte("payment_date", fromDate);
        movQ = movQ.gte("created_at", `${fromDate}T00:00:00+03:00`);
      }
      if (toDate) {
        eQ = eQ.lte("business_date", toDate);
        salQ = salQ.lte("payment_date", toDate);
        movQ = movQ.lte("created_at", `${toDate}T23:59:59+03:00`);
      }

      const [eRes, salRes, movRes, mcRes, sRes, rRes, siRes, sicRes, riRes] = await Promise.all([
        eQ,
        salQ,
        movQ,
        db.from("material_costs").select("material_id, avg_unit_cost"),
        (fromDate || toDate)
          ? (() => {
              let q = db.from("sales").select("id, status, business_date").neq("status", "cancelled");
              if (fromDate) q = q.gte("business_date", fromDate);
              if (toDate) q = q.lte("business_date", toDate);
              return q;
            })()
          : db.from("sales").select("id, status").neq("status", "cancelled"),
        (fromDate || toDate)
          ? (() => {
              let q = db.from("sale_returns").select("id, business_date");
              if (fromDate) q = q.gte("business_date", fromDate);
              if (toDate) q = q.lte("business_date", toDate);
              return q;
            })()
          : db.from("sale_returns").select("id"),
        db.from("sale_items").select("id, sale_id, qty"),
        db.from("sale_item_costs").select("sale_item_id, unit_cost_snapshot"),
        db.from("sale_return_items").select("return_id, sale_item_id, qty, condition"),
      ]);

      if (eRes.error) throw new Error(eRes.error.message);
      if (salRes.error) throw new Error(salRes.error.message);

      const saleIdSet = new Set((sRes.data || []).map((s) => s.id));
      const retIdSet = new Set((rRes.data || []).map((r) => r.id));
      const unitCostMap = Object.fromEntries((sicRes.data || []).map((c) => [c.sale_item_id, Number(c.unit_cost_snapshot || 0)]));
      let posCogs = 0;
      for (const si of siRes.data || []) {
        if (saleIdSet.has(si.sale_id)) posCogs += (unitCostMap[si.id] || 0) * Number(si.qty || 0);
      }
      for (const ri of riRes.data || []) {
        if (retIdSet.has(ri.return_id) && ri.condition === "resellable") {
          posCogs -= (unitCostMap[ri.sale_item_id] || 0) * Number(ri.qty || 0);
        }
      }
      posCogs = round2(Math.max(0, posCogs));

      const matCostMap = Object.fromEntries((mcRes.data || []).map((m) => [m.material_id, Number(m.avg_unit_cost || 0)]));
      let tailoringFabricCost = 0;
      for (const mv of movRes.data || []) {
        // tailoring_out has negative qty_delta; tailoring_return has positive qty_delta
        const netOutQty = -Number(mv.qty_delta || 0);
        tailoringFabricCost += netOutQty * (matCostMap[mv.material_id] || 0);
      }
      tailoringFabricCost = round2(Math.max(0, tailoringFabricCost));

      const operatingExpenses = round2((eRes.data || []).reduce((a, e) => a + Number(e.amount || 0), 0));
      const paidSalaries = round2((salRes.data || []).reduce((a, s) => a + Number(s.net_pay || 0), 0));
      const totalCogs = round2(posCogs + tailoringFabricCost);
      const netRevenue = salesColl.grandNet;
      const grossProfit = round2(netRevenue - totalCogs);
      const netProfit = round2(grossProfit - operatingExpenses - paidSalaries);
      const marginPct = netRevenue > 0 ? round2((netProfit / netRevenue) * 100) : 0;

      return {
        posNet: salesColl.posNet,
        tailoringNet: salesColl.tailoringNet,
        netRevenue,
        posCogs,
        tailoringFabricCost,
        totalCogs,
        grossProfit,
        operatingExpenses,
        paidSalaries,
        netProfit,
        marginPct,
      };
    }

    return {
      qatarToday,
      daysBetween,
      downloadCsv,
      loadBaseTailoring,
      loadSalesAndCollections,
      loadOwnerProfit,
    };
  }

  window.REPORTS_STORE = { createSupabaseAdapter, downloadCsv, daysBetween, qatarToday };
})();
