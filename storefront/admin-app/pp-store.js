/* Purchases & Production Data Adapter — Supabase RPCs or atomic local engine (!db).
   Guarantees identical invariants in both modes:
   - QAR 2 decimals for totals/margins/prices/payments; 4 decimals internally for material unit costs. NO TAX.
   - Strict role privacy:
     * cashier: UNAUTHORIZED everywhere
     * manager (can_view_costs=false): materials metadata/qty + production orders only; COSTS_RESTRICTED on suppliers/purchases/costs
     * manager (can_view_costs=true) & owner: full Purchases & Production including frozen costs & margins
   - Weighted moving average material costs; frozen log/batch snapshots never change when future prices change.
   - Atomic sufficiency check (zero partial deductions), idempotency keys, single-stock completion, safe partial cancellation.
   - Completed dresses add to shared POS_STORE product_variants stock once only (movement_type = 'production_in'). */
(() => {
  const KEYS = {
    suppliers: "tam_demo_suppliers",
    materials: "tam_demo_materials",
    materialCosts: "tam_demo_material_costs",
    materialMovements: "tam_demo_material_movements",
    purchases: "tam_demo_purchases",
    purchaseItems: "tam_demo_purchase_items",
    supplierPayments: "tam_demo_supplier_payments",
    prodOrders: "tam_demo_prod_orders",
    prodCostMeta: "tam_demo_prod_cost_meta",
    prodLines: "tam_demo_prod_lines",
    prodMatPlan: "tam_demo_prod_mat_plan",
    prodMatLogs: "tam_demo_prod_mat_logs",
    prodMatLogCosts: "tam_demo_prod_mat_log_costs",
    prodCompletions: "tam_demo_prod_completions",
    prodCompletionItems: "tam_demo_prod_completion_items",
    prodCostSnapshots: "tam_demo_prod_cost_snapshots",
  };

  const POS_KEYS = {
    products: "tam_demo_products",
    variants: "tam_demo_variants",
    costs: "tam_demo_variant_costs",
    movements: "tam_demo_stock_movements",
    counters: "tam_demo_counters",
  };

  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
  const round4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;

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

  function read(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      const parsed = JSON.parse(raw);
      return parsed ?? structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function write(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
    } catch {
      throw new Error("Browser storage is full. Try a smaller file or clear local test data.");
    }
  }

  function nextSeq(counterKey, prefix) {
    const counters = read(POS_KEYS.counters, {});
    const entry = counters[counterKey] || { prefix, last_no: 0 };
    entry.last_no = Number(entry.last_no || 0) + 1;
    counters[counterKey] = entry;
    write(POS_KEYS.counters, counters);
    return `${entry.prefix}-${qatarToday().slice(0, 4)}-${String(entry.last_no).padStart(6, "0")}`;
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (file.size > 5 * 1024 * 1024) return reject(new Error("Invoice file must be 5 MB or smaller."));
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected invoice file."));
      reader.readAsDataURL(file);
    });
  }

  function syncProductSoldOutLocal(productId) {
    const products = read(POS_KEYS.products, []);
    const variants = read(POS_KEYS.variants, []).filter((v) => v.product_id === productId && v.active !== false);
    if (!variants.length) return;
    const anyInStock = variants.some((v) => Number(v.stock_qty) > 0);
    write(POS_KEYS.products, products.map((p) => (p.id === productId ? { ...p, sold_out: !anyInStock } : p)));
  }

  function enrichSuppliers(suppliers, purchases, payments) {
    return suppliers.map((s) => {
      const sPos = purchases.filter((p) => p.supplier_id === s.id);
      const validPos = sPos.filter((p) => p.status !== "cancelled");
      const sPays = payments.filter((pay) => pay.supplier_id === s.id);
      const total_purchased = round2(validPos.reduce((a, p) => a + Number(p.total || 0), 0));
      const total_paid = round2(sPays.reduce((a, pay) => a + Number(pay.amount || 0), 0));
      return {
        ...s,
        po_count: validPos.length,
        total_purchased,
        total_paid,
        amount_owed: round2(Math.max(0, total_purchased - total_paid)),
        purchases: sPos,
        payments: sPays,
      };
    });
  }

  function enrichPurchases(purchases, items, payments, suppliers) {
    const supById = new Map(suppliers.map((s) => [s.id, s]));
    return purchases.map((po) => {
      const poItems = items.filter((i) => i.purchase_id === po.id);
      const poPays = payments.filter((p) => p.purchase_id === po.id);
      const paid = round2(poPays.reduce((a, p) => a + Number(p.amount || 0), 0));
      const total = round2(Number(po.total || 0));
      const owed = po.status === "cancelled" ? 0 : round2(Math.max(0, total - paid));
      return {
        ...po,
        supplier_name: supById.get(po.supplier_id)?.name || "—",
        items: poItems,
        payments: poPays,
        paid,
        owed,
      };
    });
  }

  function createLocalStore(ctx) {
    const canProd = () => {
      const r = ctx.getRole();
      return r === "owner" || r === "manager" || r === "production_staff";
    };
    const canCosts = () => ctx.getRole() === "owner" || (ctx.getRole() === "manager" && Boolean(ctx.canViewCosts()));

    const requireProd = () => {
      if (!canProd()) throw new Error("UNAUTHORIZED: Production is restricted to Owner and Manager.");
    };
    const requireCosts = () => {
      if (!canCosts()) throw new Error("COSTS_RESTRICTED: Cost and supplier records require Owner or Cost-Permitted Manager access.");
    };

    return {
      qatarToday,
      canManageProduction: canProd,
      canViewCosts: canCosts,

      async loadAll() {
        requireProd();
        const showCosts = canCosts();
        const materials = read(KEYS.materials, []);
        const matCosts = showCosts ? read(KEYS.materialCosts, {}) : {};
        const matMoves = read(KEYS.materialMovements, []);
        const products = read(POS_KEYS.products, []);
        const variants = read(POS_KEYS.variants, []);
        const prodOrders = read(KEYS.prodOrders, []);
        const prodLines = read(KEYS.prodLines, []);
        const prodMatPlan = read(KEYS.prodMatPlan, []);
        const prodMatLogs = read(KEYS.prodMatLogs, []);
        const prodCompletions = read(KEYS.prodCompletions, []);
        const prodCompItems = read(KEYS.prodCompletionItems, []);
        const prodCostMeta = showCosts ? read(KEYS.prodCostMeta, {}) : {};
        const prodMatLogCosts = showCosts ? read(KEYS.prodMatLogCosts, {}) : {};
        const prodCostSnapshots = showCosts ? read(KEYS.prodCostSnapshots, []) : [];

        const enrichedMaterials = materials.map((m) => ({
          ...m,
          stock_qty: round3(m.stock_qty),
          reorder_level: round3(m.reorder_level),
          low_stock: round3(m.stock_qty) <= round3(m.reorder_level),
          ...(showCosts
            ? {
                avg_unit_cost: round4(matCosts[m.id]?.avg_unit_cost || 0),
                last_unit_cost: round4(matCosts[m.id]?.last_unit_cost || 0),
              }
            : {}),
        }));

        const matMap = new Map(enrichedMaterials.map((m) => [m.id, m]));
        const prodMap = new Map(products.map((p) => [p.id, p]));

        const enrichedOrders = prodOrders.map((o) => {
          const lines = prodLines.filter((l) => l.order_id === o.id);
          const plan = prodMatPlan.filter((pm) => pm.order_id === o.id).map((pm) => ({
            ...pm,
            material_name: matMap.get(pm.material_id)?.name || "—",
            unit: matMap.get(pm.material_id)?.unit || "",
            available_qty: round3(matMap.get(pm.material_id)?.stock_qty || 0),
          }));
          const logs = prodMatLogs.filter((lg) => lg.order_id === o.id).map((lg) => ({
            ...lg,
            material_name: matMap.get(lg.material_id)?.name || "—",
            unit: matMap.get(lg.material_id)?.unit || "",
            ...(showCosts ? { cost: prodMatLogCosts[lg.id] || { unit_cost_snapshot: 0, total_cost_snapshot: 0 } } : {}),
          }));
          const comps = prodCompletions.filter((c) => c.order_id === o.id).map((c) => ({
            ...c,
            items: prodCompItems.filter((ci) => ci.completion_id === c.id),
            ...(showCosts ? { snapshot: prodCostSnapshots.find((s) => s.completion_id === c.id) || null } : {}),
          }));
          const planned_total = lines.reduce((a, l) => a + Number(l.planned_qty || 0), 0);
          const completed_total = lines.reduce((a, l) => a + Number(l.completed_qty || 0), 0);
          const cancelled_total = lines.reduce((a, l) => a + Number(l.cancelled_qty || 0), 0);
          return {
            ...o,
            product_name: prodMap.get(o.product_id)?.name || "—",
            lines,
            plan,
            logs,
            completions: comps,
            planned_total,
            completed_total,
            cancelled_total,
            remaining_total: Math.max(0, planned_total - completed_total - cancelled_total),
            ...(showCosts ? { cost_meta: prodCostMeta[o.id] || { planned_labour_cost: 0, planned_other_cost: 0, material_cost_allocated: 0, labour_cost_allocated: 0, other_cost_allocated: 0 } } : {}),
          };
        });

        let suppliers = [];
        let purchases = [];
        let costSnapshots = [];
        if (showCosts) {
          const rawSuppliers = read(KEYS.suppliers, []);
          const rawPurchases = read(KEYS.purchases, []);
          const rawPoItems = read(KEYS.purchaseItems, []);
          const rawPayments = read(KEYS.supplierPayments, []);
          purchases = enrichPurchases(rawPurchases, rawPoItems, rawPayments, rawSuppliers);
          suppliers = enrichSuppliers(rawSuppliers, rawPurchases, rawPayments);
          costSnapshots = prodCostSnapshots.map((s) => ({
            ...s,
            product_name: prodMap.get(s.product_id)?.name || "—",
            order_no: prodOrders.find((o) => o.id === s.order_id)?.order_no || "—",
          }));
        }

        return {
          materials: enrichedMaterials,
          materialMovements: matMoves.map((mv) => ({ ...mv, material_name: matMap.get(mv.material_id)?.name || "—", unit: matMap.get(mv.material_id)?.unit || "" })),
          products,
          variants,
          orders: enrichedOrders,
          suppliers,
          purchases,
          costSnapshots,
        };
      },

      async saveSupplier(input) {
        requireCosts();
        const name = String(input.name || "").trim();
        if (!name) throw new Error("Supplier name is required.");
        const list = read(KEYS.suppliers, []);
        const idx = input.id ? list.findIndex((s) => s.id === input.id) : -1;
        const now = new Date().toISOString();
        const row = {
          id: idx >= 0 ? list[idx].id : `sup-${crypto.randomUUID()}`,
          name: name.slice(0, 120),
          contact_name: String(input.contact_name || "").trim().slice(0, 100),
          phone: String(input.phone || "").trim().slice(0, 30),
          email: String(input.email || "").trim().slice(0, 120),
          address: String(input.address || "").trim().slice(0, 240),
          notes: String(input.notes || "").trim().slice(0, 600),
          active: input.active !== false,
          created_at: idx >= 0 ? list[idx].created_at : now,
          updated_at: now,
        };
        if (idx >= 0) list[idx] = row;
        else list.unshift(row);
        write(KEYS.suppliers, list);
        return row;
      },

      async saveMaterial(input) {
        requireProd();
        const name = String(input.name || "").trim();
        if (!name) throw new Error("Material name is required.");
        const category = ["cloth", "crystals", "accessories"].includes(input.category) ? input.category : "cloth";
        const unit = ["metre", "piece", "gram"].includes(input.unit) ? input.unit : "metre";
        const reorder = round3(Math.max(0, Number(input.reorder_level || 0)));
        const list = read(KEYS.materials, []);
        const idx = input.id ? list.findIndex((m) => m.id === input.id) : -1;
        const now = new Date().toISOString();
        const row = {
          id: idx >= 0 ? list[idx].id : `mat-${crypto.randomUUID()}`,
          name: name.slice(0, 120),
          category,
          unit,
          stock_qty: idx >= 0 ? round3(list[idx].stock_qty) : 0,
          reorder_level: reorder,
          notes: String(input.notes || "").trim().slice(0, 300),
          active: input.active !== false,
          created_at: idx >= 0 ? list[idx].created_at : now,
          updated_at: now,
        };
        if (idx >= 0) list[idx] = row;
        else list.unshift(row);
        write(KEYS.materials, list);
        return row;
      },

      async adjustMaterialStock({ material_id, movement_type, qty_delta, reason, unit_cost }) {
        requireProd();
        if (!["opening_stock", "adjustment"].includes(movement_type)) throw new Error("Invalid movement type.");
        if (!String(reason || "").trim()) throw new Error("Reason is required.");
        const mats = read(KEYS.materials, []);
        const mat = mats.find((m) => m.id === material_id);
        if (!mat) throw new Error("Material not found.");
        const deltaRaw = round3(Number(qty_delta || 0));
        const newQty = movement_type === "opening_stock" ? deltaRaw : round3(Number(mat.stock_qty) + deltaRaw);
        if (newQty < 0) throw new Error("NEGATIVE_STOCK_NOT_ALLOWED");

        if (unit_cost !== undefined && unit_cost !== null && unit_cost !== "") {
          requireCosts();
          const c = round4(Math.max(0, Number(unit_cost)));
          const costs = read(KEYS.materialCosts, {});
          const prev = costs[material_id] || { avg_unit_cost: 0, last_unit_cost: 0 };
          costs[material_id] = {
            avg_unit_cost: movement_type === "opening_stock" || Number(mat.stock_qty) === 0 ? c : prev.avg_unit_cost,
            last_unit_cost: c,
            updated_at: new Date().toISOString(),
          };
          write(KEYS.materialCosts, costs);
        }

        const oldQty = round3(mat.stock_qty);
        mat.stock_qty = newQty;
        mat.updated_at = new Date().toISOString();
        write(KEYS.materials, mats);

        const moves = read(KEYS.materialMovements, []);
        moves.unshift({
          id: `mm-${crypto.randomUUID()}`,
          material_id,
          movement_type,
          qty_delta: round3(newQty - oldQty),
          stock_after: newQty,
          ref_type: "manual",
          ref_id: material_id,
          reason: String(reason).trim().slice(0, 300),
          created_by: ctx.getRole(),
          created_at: new Date().toISOString(),
        });
        write(KEYS.materialMovements, moves);
        return { material_id, stock_qty: newQty };
      },

      async recordPurchase({ idempotency_key, supplier_id, business_date, items, initial_payment, payment_method, invoice_file, notes }) {
        requireCosts();
        const purchases = read(KEYS.purchases, []);
        const existing = purchases.find((p) => p.idempotency_key === idempotency_key);
        if (existing) return { purchase_id: existing.id, po_no: existing.po_no, total: existing.total, replayed: true };

        const suppliers = read(KEYS.suppliers, []);
        if (!suppliers.some((s) => s.id === supplier_id)) throw new Error("SUPPLIER_NOT_FOUND");
        if (!Array.isArray(items) || !items.length) throw new Error("ITEMS_REQUIRED");

        const mats = read(KEYS.materials, []);
        for (const it of items) {
          if (round3(it.qty) <= 0 || round4(it.unit_cost) < 0) throw new Error("INVALID_PURCHASE_LINE");
          if (!mats.some((m) => m.id === it.material_id)) throw new Error("MATERIAL_NOT_FOUND");
        }

        const total = round2(items.reduce((a, it) => a + round2(round3(it.qty) * round4(it.unit_cost)), 0));
        const payAmt = round2(Number(initial_payment || 0));
        if (payAmt > total) throw new Error("OVERPAYMENT_NOT_ALLOWED");
        if (payAmt > 0 && !["cash", "card", "bank_transfer"].includes(payment_method)) throw new Error("INVALID_PAYMENT_METHOD");

        let invoice_path = "";
        if (invoice_file) {
          if (typeof invoice_file === "string") {
            invoice_path = invoice_file;
          } else {
            if (invoice_file.size > 5 * 1024 * 1024) throw new Error("Invoice file must be 5 MB or smaller.");
            const out = await compressToWebP(invoice_file, { maxSide: 1200, quality: 0.72, maxBytes: 180 * 1024 });
            invoice_path = out.dataUrl;
          }
        }

        const poId = `po-${crypto.randomUUID()}`;
        const poNo = nextSeq("purchase_order", "PO");
        const now = new Date().toISOString();
        const bDate = business_date || qatarToday();

        const costs = read(KEYS.materialCosts, {});
        const poItems = read(KEYS.purchaseItems, []);
        const moves = read(KEYS.materialMovements, []);

        for (const it of items) {
          const mat = mats.find((m) => m.id === it.material_id);
          const qty = round3(it.qty);
          const unitCost = round4(it.unit_cost);
          const oldQty = round3(mat.stock_qty);
          const oldAvg = round4(costs[mat.id]?.avg_unit_cost || 0);
          const newQty = round3(oldQty + qty);
          const newAvg = newQty > 0 ? round4(((oldQty * oldAvg) + (qty * unitCost)) / newQty) : unitCost;

          mat.stock_qty = newQty;
          mat.updated_at = now;
          costs[mat.id] = { avg_unit_cost: newAvg, last_unit_cost: unitCost, updated_at: now };

          poItems.push({
            id: `poi-${crypto.randomUUID()}`,
            purchase_id: poId,
            material_id: mat.id,
            material_name_snapshot: mat.name,
            unit_snapshot: mat.unit,
            qty,
            unit_cost: unitCost,
            line_total: round2(qty * unitCost),
          });
          moves.unshift({
            id: `mm-${crypto.randomUUID()}`,
            material_id: mat.id,
            movement_type: "purchase_in",
            qty_delta: qty,
            stock_after: newQty,
            ref_type: "purchase",
            ref_id: poId,
            reason: `Purchase ${poNo}`,
            created_by: ctx.getRole(),
            created_at: now,
          });
        }

        const poRow = {
          id: poId,
          po_no: poNo,
          idempotency_key: idempotency_key || crypto.randomUUID(),
          supplier_id,
          business_date: bDate,
          total,
          status: "received",
          invoice_path,
          notes: String(notes || "").trim().slice(0, 400),
          cancel_reason: "",
          created_by: ctx.getRole(),
          created_at: now,
        };
        purchases.unshift(poRow);

        write(KEYS.materials, mats);
        write(KEYS.materialCosts, costs);
        write(KEYS.purchaseItems, poItems);
        write(KEYS.materialMovements, moves);
        write(KEYS.purchases, purchases);

        if (payAmt > 0) {
          const pays = read(KEYS.supplierPayments, []);
          pays.unshift({
            id: `pay-${crypto.randomUUID()}`,
            idempotency_key: crypto.randomUUID(),
            supplier_id,
            purchase_id: poId,
            business_date: bDate,
            amount: payAmt,
            payment_method,
            note: `Initial payment for ${poNo}`,
            created_by: ctx.getRole(),
            created_at: now,
          });
          write(KEYS.supplierPayments, pays);
        }

        return { purchase_id: poId, po_no: poNo, total, paid: payAmt };
      },

      async recordSupplierPayment({ idempotency_key, supplier_id, purchase_id, amount, payment_method, business_date, note }) {
        requireCosts();
        const pays = read(KEYS.supplierPayments, []);
        const ex = pays.find((p) => p.idempotency_key === idempotency_key);
        if (ex) return { payment_id: ex.id, amount: ex.amount, replayed: true };

        const amt = round2(Number(amount || 0));
        if (amt <= 0) throw new Error("INVALID_AMOUNT");
        if (!["cash", "card", "bank_transfer"].includes(payment_method)) throw new Error("INVALID_PAYMENT_METHOD");

        if (purchase_id) {
          const po = read(KEYS.purchases, []).find((p) => p.id === purchase_id);
          if (!po) throw new Error("PURCHASE_NOT_FOUND");
          if (po.status === "cancelled") throw new Error("PURCHASE_CANCELLED");
          const paid = round2(pays.filter((p) => p.purchase_id === purchase_id).reduce((a, p) => a + Number(p.amount), 0));
          if (paid + amt > Number(po.total)) {
            throw new Error(`OVERPAYMENT_NOT_ALLOWED: Balance owed is QAR ${(Number(po.total) - paid).toFixed(2)}`);
          }
        }

        const row = {
          id: `pay-${crypto.randomUUID()}`,
          idempotency_key: idempotency_key || crypto.randomUUID(),
          supplier_id,
          purchase_id: purchase_id || null,
          business_date: business_date || qatarToday(),
          amount: amt,
          payment_method,
          note: String(note || "").trim().slice(0, 300),
          created_by: ctx.getRole(),
          created_at: new Date().toISOString(),
        };
        pays.unshift(row);
        write(KEYS.supplierPayments, pays);
        return { payment_id: row.id, amount: amt };
      },

      async cancelPurchase({ purchase_id, reason }) {
        requireCosts();
        if (!String(reason || "").trim()) throw new Error("REASON_REQUIRED");
        const purchases = read(KEYS.purchases, []);
        const po = purchases.find((p) => p.id === purchase_id);
        if (!po) throw new Error("PURCHASE_NOT_FOUND");
        if (po.status === "cancelled") throw new Error("ALREADY_CANCELLED");

        const items = read(KEYS.purchaseItems, []).filter((i) => i.purchase_id === purchase_id);
        const mats = read(KEYS.materials, []);
        // Pre-validate all lines before mutating anything (atomic rollback guarantee)
        for (const it of items) {
          const m = mats.find((x) => x.id === it.material_id);
          if (!m || round3(m.stock_qty) < round3(it.qty)) {
            throw new Error(`INSUFFICIENT_MATERIAL_TO_CANCEL: ${m?.name || it.material_name_snapshot} (available ${m?.stock_qty ?? 0}, need ${it.qty})`);
          }
        }

        const costs = read(KEYS.materialCosts, {});
        const moves = read(KEYS.materialMovements, []);
        const now = new Date().toISOString();
        for (const it of items) {
          const m = mats.find((x) => x.id === it.material_id);
          const oldQty = round3(m.stock_qty);
          const newQty = round3(oldQty - round3(it.qty));
          const oldAvg = round4(costs[m.id]?.avg_unit_cost || 0);
          const newAvg = newQty > 0 ? Math.max(0, round4(((oldQty * oldAvg) - (round3(it.qty) * round4(it.unit_cost))) / newQty)) : oldAvg;
          m.stock_qty = newQty;
          m.updated_at = now;
          if (costs[m.id]) costs[m.id] = { ...costs[m.id], avg_unit_cost: newAvg, updated_at: now };

          moves.unshift({
            id: `mm-${crypto.randomUUID()}`,
            material_id: m.id,
            movement_type: "purchase_cancel",
            qty_delta: -round3(it.qty),
            stock_after: newQty,
            ref_type: "purchase",
            ref_id: purchase_id,
            reason: `Cancelled ${po.po_no}: ${String(reason).trim().slice(0, 220)}`,
            created_by: ctx.getRole(),
            created_at: now,
          });
        }
        po.status = "cancelled";
        po.cancel_reason = String(reason).trim().slice(0, 300);
        po.cancelled_at = now;

        write(KEYS.materials, mats);
        write(KEYS.materialCosts, costs);
        write(KEYS.materialMovements, moves);
        write(KEYS.purchases, purchases);
        return { purchase_id, po_no: po.po_no, status: "cancelled" };
      },

      async getInvoiceSignedUrl(path) {
        requireCosts();
        return path; // Data URL in local mode
      },

      async createProductionOrder({ product_id, lines, materials, assigned_worker, due_date, notes, planned_labour_cost, planned_other_cost }) {
        requireProd();
        const products = read(POS_KEYS.products, []);
        const variants = read(POS_KEYS.variants, []);
        if (!products.some((p) => p.id === product_id)) throw new Error("PRODUCT_NOT_FOUND");
        if (!Array.isArray(lines) || !lines.length) throw new Error("SIZE_LINES_REQUIRED");

        const validLines = lines.filter((l) => Number(l.planned_qty) > 0);
        if (!validLines.length) throw new Error("SIZE_LINES_REQUIRED");

        const ordId = `prd-${crypto.randomUUID()}`;
        const ordNo = nextSeq("production_order", "PRD");
        const now = new Date().toISOString();

        const orders = read(KEYS.prodOrders, []);
        orders.unshift({
          id: ordId,
          order_no: ordNo,
          product_id,
          assigned_worker: String(assigned_worker || "").trim().slice(0, 100),
          due_date: due_date || null,
          status: "planned",
          notes: String(notes || "").trim().slice(0, 500),
          cancel_reason: "",
          created_by: ctx.getRole(),
          created_at: now,
          updated_at: now,
        });
        write(KEYS.prodOrders, orders);

        const costMeta = read(KEYS.prodCostMeta, {});
        costMeta[ordId] = {
          planned_labour_cost: canCosts() ? Math.max(0, round2(Number(planned_labour_cost || 0))) : 0,
          planned_other_cost: canCosts() ? Math.max(0, round2(Number(planned_other_cost || 0))) : 0,
          material_cost_allocated: 0,
          labour_cost_allocated: 0,
          other_cost_allocated: 0,
        };
        write(KEYS.prodCostMeta, costMeta);

        const allLines = read(KEYS.prodLines, []);
        for (const l of validLines) {
          const v = variants.find((x) => x.id === l.variant_id && x.product_id === product_id);
          if (!v) throw new Error("VARIANT_NOT_FOUND");
          allLines.push({
            id: `prl-${crypto.randomUUID()}`,
            order_id: ordId,
            variant_id: v.id,
            size_snapshot: v.size,
            planned_qty: Math.round(Number(l.planned_qty)),
            completed_qty: 0,
            cancelled_qty: 0,
          });
        }
        write(KEYS.prodLines, allLines);

        if (Array.isArray(materials) && materials.length) {
          const allPlan = read(KEYS.prodMatPlan, []);
          for (const pm of materials) {
            const qty = round3(Number(pm.planned_qty || 0));
            if (qty > 0) {
              allPlan.push({
                id: `pmp-${crypto.randomUUID()}`,
                order_id: ordId,
                material_id: pm.material_id,
                planned_qty: qty,
              });
            }
          }
          write(KEYS.prodMatPlan, allPlan);
        }

        return { order_id: ordId, order_no: ordNo, status: "planned" };
      },

      async updateProductionStage(order_id, status) {
        requireProd();
        if (!["planned", "cutting", "stitching", "finishing"].includes(status)) throw new Error("INVALID_STAGE");
        const orders = read(KEYS.prodOrders, []);
        const o = orders.find((x) => x.id === order_id);
        if (!o) throw new Error("ORDER_NOT_FOUND");
        if (["completed", "cancelled"].includes(o.status)) throw new Error("ORDER_FINALIZED");
        o.status = status;
        o.updated_at = new Date().toISOString();
        write(KEYS.prodOrders, orders);
        return { order_id, status };
      },

      async logProductionMaterials({ idempotency_key, order_id, lines, reason }) {
        requireProd();
        const logs = read(KEYS.prodMatLogs, []);
        if (logs.some((l) => l.idempotency_key === idempotency_key)) return { order_id, replayed: true };

        const orders = read(KEYS.prodOrders, []);
        const o = orders.find((x) => x.id === order_id);
        if (!o) throw new Error("ORDER_NOT_FOUND");
        if (["completed", "cancelled"].includes(o.status)) throw new Error("ORDER_FINALIZED");
        if (!Array.isArray(lines) || !lines.length) throw new Error("MATERIALS_REQUIRED");

        const mats = read(KEYS.materials, []);
        // Pre-validate ALL lines together (atomic abort — zero partial deductions!)
        const totalsNeeded = new Map();
        for (const l of lines) {
          const used = Math.max(0, round3(Number(l.qty_used || 0)));
          const wasted = Math.max(0, round3(Number(l.qty_wasted || 0)));
          const need = round3(used + wasted);
          if (need <= 0) continue;
          totalsNeeded.set(l.material_id, round3((totalsNeeded.get(l.material_id) || 0) + need));
        }
        if (totalsNeeded.size === 0) throw new Error("ZERO_QTY_LOGGED");

        for (const [mid, totalNeed] of totalsNeeded.entries()) {
          const m = mats.find((x) => x.id === mid);
          if (!m) throw new Error("MATERIAL_NOT_FOUND");
          if (round3(m.stock_qty) < totalNeed) {
            throw new Error(`INSUFFICIENT_MATERIAL: ${m.name} (available ${m.stock_qty}, needed ${totalNeed})`);
          }
        }

        const costs = read(KEYS.materialCosts, {});
        const logCosts = read(KEYS.prodMatLogCosts, {});
        const moves = read(KEYS.materialMovements, []);
        const now = new Date().toISOString();
        let count = 0;

        for (const l of lines) {
          const used = Math.max(0, round3(Number(l.qty_used || 0)));
          const wasted = Math.max(0, round3(Number(l.qty_wasted || 0)));
          if (used + wasted <= 0) continue;
          const m = mats.find((x) => x.id === l.material_id);
          const avgCost = round4(costs[m.id]?.avg_unit_cost || 0);
          const noteText = String(l.note || reason || "").trim().slice(0, 260);

          if (used > 0) {
            m.stock_qty = round3(m.stock_qty - used);
            const lid = `pml-${crypto.randomUUID()}`;
            logs.unshift({ id: lid, idempotency_key, order_id, material_id: m.id, log_type: "use", qty: used, note: noteText, created_by: ctx.getRole(), created_at: now });
            logCosts[lid] = { unit_cost_snapshot: avgCost, total_cost_snapshot: round2(used * avgCost) };
            moves.unshift({ id: `mm-${crypto.randomUUID()}`, material_id: m.id, movement_type: "prod_use", qty_delta: -used, stock_after: m.stock_qty, ref_type: "production_order", ref_id: order_id, reason: `Used in ${o.order_no}`, created_by: ctx.getRole(), created_at: now });
            count++;
          }
          if (wasted > 0) {
            m.stock_qty = round3(m.stock_qty - wasted);
            const lid = `pml-${crypto.randomUUID()}`;
            logs.unshift({ id: lid, idempotency_key, order_id, material_id: m.id, log_type: "waste", qty: wasted, note: noteText, created_by: ctx.getRole(), created_at: now });
            logCosts[lid] = { unit_cost_snapshot: avgCost, total_cost_snapshot: round2(wasted * avgCost) };
            moves.unshift({ id: `mm-${crypto.randomUUID()}`, material_id: m.id, movement_type: "prod_waste", qty_delta: -wasted, stock_after: m.stock_qty, ref_type: "production_order", ref_id: order_id, reason: `Waste in ${o.order_no}`, created_by: ctx.getRole(), created_at: now });
            count++;
          }
          m.updated_at = now;
        }
        o.updated_at = now;

        write(KEYS.materials, mats);
        write(KEYS.prodMatLogs, logs);
        write(KEYS.prodMatLogCosts, logCosts);
        write(KEYS.materialMovements, moves);
        write(KEYS.prodOrders, orders);
        return { order_id, logged_entries: count };
      },

      async completeProductionBatch({ idempotency_key, order_id, lines, labour_cost, other_cost, note }) {
        requireProd();
        const comps = read(KEYS.prodCompletions, []);
        const ex = comps.find((c) => c.idempotency_key === idempotency_key);
        if (ex) return { completion_id: ex.id, order_id: ex.order_id, batch_total: ex.total_qty, replayed: true };

        const orders = read(KEYS.prodOrders, []);
        const o = orders.find((x) => x.id === order_id);
        if (!o) throw new Error("ORDER_NOT_FOUND");
        if (["completed", "cancelled"].includes(o.status)) throw new Error("ORDER_FINALIZED");

        const allLines = read(KEYS.prodLines, []);
        const oLines = allLines.filter((l) => l.order_id === order_id);
        const remBefore = oLines.reduce((a, l) => a + (l.planned_qty - l.completed_qty - l.cancelled_qty), 0);
        const batchLines = (lines || []).map((l) => ({ variant_id: l.variant_id, qty: Math.round(Number(l.qty || 0)) })).filter((l) => l.qty > 0);
        const batchTotal = batchLines.reduce((a, l) => a + l.qty, 0);
        if (batchTotal <= 0) throw new Error("BATCH_QTY_REQUIRED");

        // Pre-validate all size lines before mutating stock
        for (const bl of batchLines) {
          const ol = oLines.find((x) => x.variant_id === bl.variant_id);
          if (!ol) throw new Error("LINE_NOT_FOUND");
          const rem = ol.planned_qty - ol.completed_qty - ol.cancelled_qty;
          if (bl.qty > rem) throw new Error(`OVER_COMPLETION_NOT_ALLOWED: ${rem} remaining for size ${ol.size_snapshot}`);
        }

        // Compute frozen cost snapshot allocation
        const logs = read(KEYS.prodMatLogs, []).filter((l) => l.order_id === order_id);
        const logCosts = read(KEYS.prodMatLogCosts, {});
        const totalMatCost = round2(logs.reduce((a, l) => a + Number(logCosts[l.id]?.total_cost_snapshot || 0), 0));
        const metaAll = read(KEYS.prodCostMeta, {});
        const meta = metaAll[order_id] || { planned_labour_cost: 0, planned_other_cost: 0, material_cost_allocated: 0, labour_cost_allocated: 0, other_cost_allocated: 0 };

        const matUnalloc = Math.max(0, round2(totalMatCost - Number(meta.material_cost_allocated || 0)));
        const matAlloc = batchTotal === remBefore ? matUnalloc : round2(matUnalloc * (batchTotal / remBefore));

        const labAlloc =
          labour_cost !== null && labour_cost !== undefined && labour_cost !== "" && canCosts()
            ? Math.max(0, round2(Number(labour_cost)))
            : batchTotal === remBefore
              ? Math.max(0, round2(Number(meta.planned_labour_cost || 0) - Number(meta.labour_cost_allocated || 0)))
              : round2(Math.max(0, Number(meta.planned_labour_cost || 0) - Number(meta.labour_cost_allocated || 0)) * (batchTotal / remBefore));

        const othAlloc =
          other_cost !== null && other_cost !== undefined && other_cost !== "" && canCosts()
            ? Math.max(0, round2(Number(other_cost)))
            : batchTotal === remBefore
              ? Math.max(0, round2(Number(meta.planned_other_cost || 0) - Number(meta.other_cost_allocated || 0)))
              : round2(Math.max(0, Number(meta.planned_other_cost || 0) - Number(meta.other_cost_allocated || 0)) * (batchTotal / remBefore));

        const unitMat = round2(matAlloc / batchTotal);
        const unitLab = round2(labAlloc / batchTotal);
        const unitOth = round2(othAlloc / batchTotal);
        const unitCost = round2((matAlloc + labAlloc + othAlloc) / batchTotal);

        const product = read(POS_KEYS.products, []).find((p) => p.id === o.product_id);
        const sellPrice = round2(Number(product?.price || 0));
        const marginQar = round2(sellPrice - unitCost);
        const marginPct = sellPrice > 0 ? round2((marginQar / sellPrice) * 100) : 0;

        const compId = `pcp-${crypto.randomUUID()}`;
        const now = new Date().toISOString();
        comps.unshift({ id: compId, idempotency_key: idempotency_key || crypto.randomUUID(), order_id, total_qty: batchTotal, note: String(note || "").trim().slice(0, 300), created_by: ctx.getRole(), created_at: now });

        const compItems = read(KEYS.prodCompletionItems, []);
        const variants = read(POS_KEYS.variants, []);
        const varCosts = read(POS_KEYS.costs, {});
        const stockMoves = read(POS_KEYS.movements, []);

        for (const bl of batchLines) {
          const ol = oLines.find((x) => x.variant_id === bl.variant_id);
          const v = variants.find((x) => x.id === bl.variant_id);
          if (!v) throw new Error("VARIANT_NOT_FOUND");
          const oldStock = Number(v.stock_qty || 0);
          const oldCost = Number(varCosts[v.id] || 0);
          const newStock = oldStock + bl.qty;
          const newVarCost = round2(((oldStock * oldCost) + (bl.qty * unitCost)) / newStock);

          ol.completed_qty += bl.qty;
          v.stock_qty = newStock;
          varCosts[v.id] = newVarCost;

          compItems.push({ id: `pci-${crypto.randomUUID()}`, completion_id: compId, variant_id: v.id, size_snapshot: ol.size_snapshot, qty: bl.qty });
          stockMoves.unshift({
            id: `mv-${crypto.randomUUID()}`,
            variant_id: v.id,
            movement_type: "production_in",
            qty_delta: bl.qty,
            stock_after: newStock,
            ref_type: "production_completion",
            ref_id: compId,
            reason: `Completed in ${o.order_no}`,
            created_by: ctx.getRole(),
            created_at: now,
          });
        }

        metaAll[order_id] = {
          ...meta,
          material_cost_allocated: round2(Number(meta.material_cost_allocated || 0) + matAlloc),
          labour_cost_allocated: round2(Number(meta.labour_cost_allocated || 0) + labAlloc),
          other_cost_allocated: round2(Number(meta.other_cost_allocated || 0) + othAlloc),
        };

        const snaps = read(KEYS.prodCostSnapshots, []);
        snaps.unshift({
          completion_id: compId,
          order_id,
          product_id: o.product_id,
          batch_qty: batchTotal,
          material_cost_total: matAlloc,
          labour_cost_total: labAlloc,
          other_cost_total: othAlloc,
          unit_material_cost: unitMat,
          unit_labour_cost: unitLab,
          unit_other_cost: unitOth,
          total_unit_cost: unitCost,
          selling_price_snapshot: sellPrice,
          margin_qar: marginQar,
          margin_pct: marginPct,
          created_at: now,
        });

        const remAfter = oLines.reduce((a, l) => a + (l.planned_qty - l.completed_qty - l.cancelled_qty), 0);
        const completedTotal = oLines.reduce((a, l) => a + l.completed_qty, 0);
        if (remAfter === 0) o.status = "completed";
        o.updated_at = now;

        write(KEYS.prodCompletions, comps);
        write(KEYS.prodCompletionItems, compItems);
        write(KEYS.prodLines, allLines);
        write(POS_KEYS.variants, variants);
        write(POS_KEYS.costs, varCosts);
        write(POS_KEYS.movements, stockMoves);
        write(KEYS.prodCostMeta, metaAll);
        write(KEYS.prodCostSnapshots, snaps);
        write(KEYS.prodOrders, orders);
        syncProductSoldOutLocal(o.product_id);

        if (canCosts()) {
          return { completion_id: compId, order_no: o.order_no, status: o.status, batch_total: batchTotal, completed_total: completedTotal, unit_cost: unitCost, margin_qar: marginQar, margin_pct: marginPct };
        }
        return { completion_id: compId, order_no: o.order_no, status: o.status, batch_total: batchTotal, completed_total: completedTotal };
      },

      async cancelProductionOrder({ order_id, reason, return_items }) {
        if (!["owner", "manager"].includes(ctx.getRole())) {
          throw new Error("MANAGER_OR_OWNER_ONLY: Only Manager or Owner can cancel production orders.");
        }
        if (!String(reason || "").trim()) throw new Error("REASON_REQUIRED");
        const orders = read(KEYS.prodOrders, []);
        const o = orders.find((x) => x.id === order_id);
        if (!o) throw new Error("ORDER_NOT_FOUND");
        if (["completed", "cancelled"].includes(o.status)) throw new Error("ORDER_FINALIZED");

        const logs = read(KEYS.prodMatLogs, []);
        const logCosts = read(KEYS.prodMatLogCosts, {});
        const mats = read(KEYS.materials, []);
        const rets = (return_items || []).map((r) => ({ material_id: r.material_id, qty: round3(Number(r.qty || 0)) })).filter((r) => r.qty > 0);

        // Pre-validate returnable unused quantities (never returns waste!)
        for (const r of rets) {
          const usedNet = round3(
            logs
              .filter((l) => l.order_id === order_id && l.material_id === r.material_id)
              .reduce((a, l) => a + (l.log_type === "use" ? Number(l.qty) : l.log_type === "return" ? -Number(l.qty) : 0), 0)
          );
          if (r.qty > usedNet) {
            throw new Error(`RETURN_EXCEEDS_UNUSED_MATERIAL: Max returnable is ${usedNet}`);
          }
        }

        const allLines = read(KEYS.prodLines, []);
        let cancelledQty = 0;
        for (const l of allLines) {
          if (l.order_id === order_id) {
            l.cancelled_qty = l.planned_qty - l.completed_qty;
            cancelledQty += l.cancelled_qty;
          }
        }

        const moves = read(KEYS.materialMovements, []);
        const now = new Date().toISOString();
        for (const r of rets) {
          const useLogs = logs.filter((l) => l.order_id === order_id && l.material_id === r.material_id && l.log_type === "use");
          const sumQty = useLogs.reduce((a, l) => a + Number(l.qty), 0);
          const sumCost = useLogs.reduce((a, l) => a + Number(logCosts[l.id]?.total_cost_snapshot || 0), 0);
          const origAvg = sumQty > 0 ? round4(sumCost / sumQty) : 0;

          const m = mats.find((x) => x.id === r.material_id);
          if (!m) continue;
          m.stock_qty = round3(m.stock_qty + r.qty);
          m.updated_at = now;

          const lid = `pml-${crypto.randomUUID()}`;
          logs.unshift({ id: lid, idempotency_key: crypto.randomUUID(), order_id, material_id: m.id, log_type: "return", qty: r.qty, note: `Returned on cancel: ${String(reason).trim().slice(0, 240)}`, created_by: ctx.getRole(), created_at: now });
          logCosts[lid] = { unit_cost_snapshot: origAvg, total_cost_snapshot: -round2(r.qty * origAvg) };
          moves.unshift({ id: `mm-${crypto.randomUUID()}`, material_id: m.id, movement_type: "prod_return", qty_delta: r.qty, stock_after: m.stock_qty, ref_type: "production_order", ref_id: order_id, reason: `Returned from cancelled ${o.order_no}`, created_by: ctx.getRole(), created_at: now });
        }

        o.status = "cancelled";
        o.cancel_reason = String(reason).trim().slice(0, 300);
        o.cancelled_at = now;
        o.updated_at = now;

        write(KEYS.prodLines, allLines);
        write(KEYS.materials, mats);
        write(KEYS.prodMatLogs, logs);
        write(KEYS.prodMatLogCosts, logCosts);
        write(KEYS.materialMovements, moves);
        write(KEYS.prodOrders, orders);
        return { order_id, order_no: o.order_no, status: "cancelled", cancelled_qty: cancelledQty };
      },
    };
  }

  function createSupabaseStore(ctx) {
    const canProd = () => ["owner", "manager", "production_staff"].includes(ctx.getRole());
    const canCosts = () => ctx.getRole() === "owner" || (ctx.getRole() === "manager" && Boolean(ctx.canViewCosts()));

    return {
      qatarToday,
      canManageProduction: canProd,
      canViewCosts: canCosts,

      async loadAll() {
        const showCosts = canCosts();
        const base = await Promise.all([
          db.from("materials").select("*").order("name", { ascending: true }),
          db.from("material_stock_movements").select("*").order("created_at", { ascending: false }).limit(200),
          db.from("products").select("id, name, price, sizes, active, sold_out").order("name", { ascending: true }),
          db.from("product_variants").select("id, product_id, size, sku, stock_qty, active"),
          db.from("production_orders").select("*").order("created_at", { ascending: false }),
          db.from("production_order_lines").select("*"),
          db.from("production_material_plan").select("*"),
          db.from("production_material_logs").select("*").order("created_at", { ascending: false }),
          db.from("production_completions").select("*").order("created_at", { ascending: false }),
          db.from("production_completion_items").select("*"),
        ]);
        const [mRes, mvRes, pRes, vRes, oRes, olRes, pmRes, mlRes, cpRes, ciRes] = base;
        if (mRes.error) throw new Error(mRes.error.message);
        if (oRes.error) throw new Error(oRes.error.message);

        let supRes = { data: [] }, poRes = { data: [] }, piRes = { data: [] }, payRes = { data: [] }, mcRes = { data: [] }, ocmRes = { data: [] }, mlcRes = { data: [] }, csRes = { data: [] };
        if (showCosts) {
          [supRes, poRes, piRes, payRes, mcRes, ocmRes, mlcRes, csRes] = await Promise.all([
            db.from("suppliers").select("*").order("name", { ascending: true }),
            db.from("purchases").select("*").order("created_at", { ascending: false }),
            db.from("purchase_items").select("*"),
            db.from("supplier_payments").select("*").order("created_at", { ascending: false }),
            db.from("material_costs").select("*"),
            db.from("production_order_cost_meta").select("*"),
            db.from("production_material_log_costs").select("*"),
            db.from("production_cost_snapshots").select("*").order("created_at", { ascending: false }),
          ]);
        }

        const costMap = Object.fromEntries((mcRes.data || []).map((c) => [c.material_id, c]));
        const enrichedMaterials = (mRes.data || []).map((m) => ({
          ...m,
          stock_qty: round3(m.stock_qty),
          reorder_level: round3(m.reorder_level),
          low_stock: round3(m.stock_qty) <= round3(m.reorder_level),
          ...(showCosts
            ? {
                avg_unit_cost: round4(costMap[m.id]?.avg_unit_cost || 0),
                last_unit_cost: round4(costMap[m.id]?.last_unit_cost || 0),
              }
            : {}),
        }));
        const matMap = new Map(enrichedMaterials.map((m) => [m.id, m]));
        const prodMap = new Map((pRes.data || []).map((p) => [p.id, p]));
        const metaMap = Object.fromEntries((ocmRes.data || []).map((x) => [x.order_id, x]));
        const mlcMap = Object.fromEntries((mlcRes.data || []).map((x) => [x.log_id, x]));

        const orders = (oRes.data || []).map((o) => {
          const lines = (olRes.data || []).filter((l) => l.order_id === o.id);
          const plan = (pmRes.data || []).filter((pm) => pm.order_id === o.id).map((pm) => ({
            ...pm,
            material_name: matMap.get(pm.material_id)?.name || "—",
            unit: matMap.get(pm.material_id)?.unit || "",
            available_qty: round3(matMap.get(pm.material_id)?.stock_qty || 0),
          }));
          const logs = (mlRes.data || []).filter((lg) => lg.order_id === o.id).map((lg) => ({
            ...lg,
            material_name: matMap.get(lg.material_id)?.name || "—",
            unit: matMap.get(lg.material_id)?.unit || "",
            ...(showCosts ? { cost: mlcMap[lg.id] || { unit_cost_snapshot: 0, total_cost_snapshot: 0 } } : {}),
          }));
          const completions = (cpRes.data || []).filter((c) => c.order_id === o.id).map((c) => ({
            ...c,
            items: (ciRes.data || []).filter((ci) => ci.completion_id === c.id),
            ...(showCosts ? { snapshot: (csRes.data || []).find((s) => s.completion_id === c.id) || null } : {}),
          }));
          const planned_total = lines.reduce((a, l) => a + Number(l.planned_qty || 0), 0);
          const completed_total = lines.reduce((a, l) => a + Number(l.completed_qty || 0), 0);
          const cancelled_total = lines.reduce((a, l) => a + Number(l.cancelled_qty || 0), 0);
          return {
            ...o,
            product_name: prodMap.get(o.product_id)?.name || "—",
            lines,
            plan,
            logs,
            completions,
            planned_total,
            completed_total,
            cancelled_total,
            remaining_total: Math.max(0, planned_total - completed_total - cancelled_total),
            ...(showCosts ? { cost_meta: metaMap[o.id] || { planned_labour_cost: 0, planned_other_cost: 0, material_cost_allocated: 0, labour_cost_allocated: 0, other_cost_allocated: 0 } } : {}),
          };
        });

        const rawSuppliers = supRes.data || [];
        const rawPurchases = poRes.data || [];
        const rawPayments = payRes.data || [];
        return {
          materials: enrichedMaterials,
          materialMovements: (mvRes.data || []).map((mv) => ({ ...mv, material_name: matMap.get(mv.material_id)?.name || "—", unit: matMap.get(mv.material_id)?.unit || "" })),
          products: pRes.data || [],
          variants: vRes.data || [],
          orders,
          suppliers: showCosts ? enrichSuppliers(rawSuppliers, rawPurchases, rawPayments) : [],
          purchases: showCosts ? enrichPurchases(rawPurchases, piRes.data || [], rawPayments, rawSuppliers) : [],
          costSnapshots: showCosts
            ? (csRes.data || []).map((s) => ({
                ...s,
                product_name: prodMap.get(s.product_id)?.name || "—",
                order_no: (oRes.data || []).find((o) => o.id === s.order_id)?.order_no || "—",
              }))
            : [],
        };
      },

      async saveSupplier(input) {
        const payload = {
          name: String(input.name || "").trim().slice(0, 120),
          contact_name: String(input.contact_name || "").trim().slice(0, 100),
          phone: String(input.phone || "").trim().slice(0, 30),
          email: String(input.email || "").trim().slice(0, 120),
          address: String(input.address || "").trim().slice(0, 240),
          notes: String(input.notes || "").trim().slice(0, 600),
          active: input.active !== false,
          updated_at: new Date().toISOString(),
        };
        const { data, error } = input.id
          ? await db.from("suppliers").update(payload).eq("id", input.id).select().single()
          : await db.from("suppliers").insert(payload).select().single();
        if (error) throw new Error(error.message);
        return data;
      },

      async saveMaterial(input) {
        const payload = {
          name: String(input.name || "").trim().slice(0, 120),
          category: ["cloth", "crystals", "accessories"].includes(input.category) ? input.category : "cloth",
          unit: ["metre", "piece", "gram"].includes(input.unit) ? input.unit : "metre",
          reorder_level: round3(Math.max(0, Number(input.reorder_level || 0))),
          notes: String(input.notes || "").trim().slice(0, 300),
          active: input.active !== false,
          updated_at: new Date().toISOString(),
        };
        const { data, error } = input.id
          ? await db.from("materials").update(payload).eq("id", input.id).select().single()
          : await db.from("materials").insert(payload).select().single();
        if (error) throw new Error(error.message);
        return data;
      },

      async adjustMaterialStock({ material_id, movement_type, qty_delta, reason, unit_cost }) {
        const { data, error } = await db.rpc("adjust_material_stock", {
          p_material_id: material_id,
          p_movement_type: movement_type,
          p_qty_delta: round3(qty_delta),
          p_reason: reason,
          p_unit_cost: unit_cost !== undefined && unit_cost !== null && unit_cost !== "" ? round4(unit_cost) : null,
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async recordPurchase({ idempotency_key, supplier_id, business_date, items, initial_payment, payment_method, invoice_file, notes }) {
        let invoice_path = "";
        if (invoice_file && typeof invoice_file !== "string") {
          if (invoice_file.size > 5 * 1024 * 1024) throw new Error("Invoice file must be 5 MB or smaller.");
          const out = await compressToWebP(invoice_file, { maxSide: 1200, quality: 0.74 });
          invoice_path = `${business_date || qatarToday()}/${crypto.randomUUID()}.${out.ext}`;
          const up = await db.storage.from("purchase-invoices").upload(invoice_path, out.file, {
            contentType: out.file.type,
            upsert: false,
          });
          if (up.error) throw new Error(up.error.message);
        }
        const { data, error } = await db.rpc("record_purchase", {
          p_idempotency_key: idempotency_key,
          p_supplier_id: supplier_id,
          p_business_date: business_date || qatarToday(),
          p_items: items,
          p_initial_payment: round2(Number(initial_payment || 0)),
          p_payment_method: payment_method || "cash",
          p_invoice_path: invoice_path,
          p_notes: notes || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async recordSupplierPayment({ idempotency_key, supplier_id, purchase_id, amount, payment_method, business_date, note }) {
        const { data, error } = await db.rpc("record_supplier_payment", {
          p_idempotency_key: idempotency_key,
          p_supplier_id: supplier_id,
          p_purchase_id: purchase_id || null,
          p_amount: round2(Number(amount || 0)),
          p_payment_method: payment_method,
          p_business_date: business_date || qatarToday(),
          p_note: note || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async cancelPurchase({ purchase_id, reason }) {
        const { data, error } = await db.rpc("cancel_purchase", { p_purchase_id: purchase_id, p_reason: reason });
        if (error) throw new Error(error.message);
        return data;
      },

      async getInvoiceSignedUrl(path) {
        if (!path) return "";
        const { data, error } = await db.storage.from("purchase-invoices").createSignedUrl(path, 120);
        if (error) throw new Error(error.message);
        return data?.signedUrl || "";
      },

      async createProductionOrder({ product_id, lines, materials, assigned_worker, due_date, notes, planned_labour_cost, planned_other_cost }) {
        const { data, error } = await db.rpc("create_production_order", {
          p_product_id: product_id,
          p_lines: lines,
          p_materials: materials || [],
          p_assigned_worker: assigned_worker || "",
          p_due_date: due_date || null,
          p_notes: notes || "",
          p_planned_labour_cost: round2(Number(planned_labour_cost || 0)),
          p_planned_other_cost: round2(Number(planned_other_cost || 0)),
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async updateProductionStage(order_id, status) {
        const { data, error } = await db.rpc("update_production_stage", { p_order_id: order_id, p_status: status });
        if (error) throw new Error(error.message);
        return data;
      },

      async logProductionMaterials({ idempotency_key, order_id, lines, reason }) {
        const { data, error } = await db.rpc("log_production_materials", {
          p_idempotency_key: idempotency_key,
          p_order_id: order_id,
          p_lines: lines,
          p_reason: reason || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async completeProductionBatch({ idempotency_key, order_id, lines, labour_cost, other_cost, note }) {
        const { data, error } = await db.rpc("complete_production_batch", {
          p_idempotency_key: idempotency_key,
          p_order_id: order_id,
          p_lines: lines,
          p_labour_cost: labour_cost !== null && labour_cost !== undefined && labour_cost !== "" ? round2(Number(labour_cost)) : null,
          p_other_cost: other_cost !== null && other_cost !== undefined && other_cost !== "" ? round2(Number(other_cost)) : null,
          p_note: note || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async cancelProductionOrder({ order_id, reason, return_items }) {
        const { data, error } = await db.rpc("cancel_production_order", {
          p_order_id: order_id,
          p_reason: reason,
          p_return_items: return_items || [],
        });
        if (error) throw new Error(error.message);
        return data;
      },
    };
  }

  window.PP_STORE = {
    KEYS,
    qatarToday,
    round2,
    round3,
    round4,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalStore(ctx);
    },
  };
})();
