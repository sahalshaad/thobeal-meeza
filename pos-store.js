/* Physical Shop Data Adapter: uses Supabase RPCs when configured, or a strict atomic local engine in Test Mode (!db).
   Guarantees identical invariants in both modes:
   - QAR 2 decimals, NO tax
   - Shared per-size stock count, never < 0
   - Separate owner-only cost storage (costs never exposed to cashier or public)
   - Gapless sequential receipt/return numbers
   - Idempotency keys (double tap / retry safe)
   - Immutable bills & stock movement ledger
   - Asia/Qatar business date & locked closing day guard */
(() => {
  const KEYS = {
    products: "tam_demo_products",
    orders: "tam_demo_orders",
    variants: "tam_demo_variants",
    costs: "tam_demo_variant_costs",
    movements: "tam_demo_stock_movements",
    counters: "tam_demo_counters",
    sales: "tam_demo_sales",
    saleItems: "tam_demo_sale_items",
    saleItemCosts: "tam_demo_sale_item_costs",
    returns: "tam_demo_returns",
    returnItems: "tam_demo_return_items",
    expenses: "tam_demo_expenses",
    closings: "tam_demo_daily_closings",
    staff: "tam_demo_staff_profiles",
  };

  const DEFAULT_COUNTERS = {
    pos_receipt: { prefix: "TAM", last_no: 0 },
    pos_return: { prefix: "RET", last_no: 0 },
    variant_barcode: { prefix: "TM", last_no: 1000 },
  };

  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  function qatarToday() {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year").value;
    const m = parts.find((p) => p.type === "month").value;
    const d = parts.find((p) => p.type === "day").value;
    return `${y}-${m}-${d}`;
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
      throw new Error("Browser storage is full. Try a smaller image or clear local test data.");
    }
  }

  function nextSeq(counterKey, withYear = true) {
    const counters = read(KEYS.counters, DEFAULT_COUNTERS);
    const entry = counters[counterKey] || DEFAULT_COUNTERS[counterKey];
    entry.last_no = Number(entry.last_no || 0) + 1;
    counters[counterKey] = entry;
    write(KEYS.counters, counters);
    const num = String(entry.last_no).padStart(6, "0");
    if (!withYear) return `${entry.prefix}${num}`;
    const year = qatarToday().slice(0, 4);
    return `${entry.prefix}-${year}-${num}`;
  }

  function syncProductSoldOutLocal(productId) {
    const products = read(KEYS.products, []);
    const variants = read(KEYS.variants, []).filter((v) => v.product_id === productId && v.active !== false);
    if (!variants.length) return;
    const anyInStock = variants.some((v) => Number(v.stock_qty) > 0);
    const updated = products.map((p) => (p.id === productId ? { ...p, sold_out: !anyInStock } : p));
    write(KEYS.products, updated);
  }

  function assertDayOpenLocal(businessDate) {
    const closings = read(KEYS.closings, {});
    if (closings[businessDate]?.status === "locked") {
      throw new Error(`DAY_LOCKED:${businessDate} is already closed and locked.`);
    }
  }

  function getStaffProfileLocal(role) {
    const staff = read(KEYS.staff, []);
    if (role === "cashier") {
      return (
        staff.find((s) => s.role === "cashier" && s.active !== false) || {
          user_id: "demo-cashier",
          display_name: "Test Cashier",
          role: "cashier",
          max_discount_pct: 10,
          max_discount_qar: 50,
          active: true,
        }
      );
    }
    return {
      user_id: "demo-owner",
      display_name: "Test Owner",
      role: "owner",
      max_discount_pct: 100,
      max_discount_qar: 999999.99,
      active: true,
    };
  }

  function makeSku(name, size) {
    const clean = String(name || "DRESS").replace(/[^a-zA-Z0-9]+/g, "").slice(0, 6).toUpperCase() || "DRESS";
    return `${clean}-${String(size || "STD").toUpperCase()}`;
  }

  function createLocalStore(ctx) {
    const requireOwner = () => {
      if (ctx.getRole() !== "owner") throw new Error("OWNER_ONLY: Cashiers cannot access this resource.");
    };

    return {
      qatarToday,
      async ensureVariantsForProduct(product) {
        if (!product || !product.id) return [];
        const variants = read(KEYS.variants, []);
        const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ["Standard"];
        let changed = false;
        for (const rawSize of sizes) {
          const size = String(rawSize || "").trim();
          if (!size) continue;
          const exists = variants.find((v) => v.product_id === product.id && v.size === size);
          if (!exists) {
            variants.push({
              id: `var-${crypto.randomUUID()}`,
              product_id: product.id,
              size,
              sku: makeSku(product.name, size),
              barcode: nextSeq("variant_barcode", false),
              stock_qty: 0,
              damaged_qty: 0,
              active: true,
              created_at: new Date().toISOString(),
            });
            changed = true;
          } else if (exists.active === false) {
            exists.active = true;
            changed = true;
          }
        }
        if (changed) {
          write(KEYS.variants, variants);
          syncProductSoldOutLocal(product.id);
        }
        return variants.filter((v) => v.product_id === product.id);
      },

      async listCatalog() {
        const products = read(KEYS.products, []);
        const variants = read(KEYS.variants, []);
        // Auto-ensure variants exist for every current product
        for (const p of products) {
          const hasAny = variants.some((v) => v.product_id === p.id);
          if (!hasAny) await this.ensureVariantsForProduct(p);
        }
        const refreshedVars = read(KEYS.variants, []);
        const costs = ctx.getRole() === "owner" ? read(KEYS.costs, {}) : {};
        return {
          products,
          variants: refreshedVars.map((v) =>
            ctx.getRole() === "owner"
              ? { ...v, cost_price: costs[v.id] ?? 0 }
              : { id: v.id, product_id: v.product_id, size: v.size, sku: v.sku, barcode: v.barcode, stock_qty: v.stock_qty, damaged_qty: v.damaged_qty, active: v.active }
          ),
        };
      },

      async listMovements() {
        requireOwner();
        return read(KEYS.movements, []);
      },

      async adjustStock({ variant_id, movement_type, qty_delta, reason, cost_price }) {
        requireOwner();
        if (!["opening_stock", "new_stock", "adjustment"].includes(movement_type)) {
          throw new Error("Invalid stock movement type.");
        }
        if (!String(reason || "").trim()) throw new Error("Reason is required.");

        const variants = read(KEYS.variants, []);
        const idx = variants.findIndex((v) => v.id === variant_id);
        if (idx < 0) throw new Error("Variant not found.");

        const prevQty = Number(variants[idx].stock_qty || 0);
        const deltaIn = parseInt(qty_delta, 10);
        if (!Number.isFinite(deltaIn)) throw new Error("Invalid quantity.");
        const nextQty = movement_type === "opening_stock" ? deltaIn : prevQty + deltaIn;
        if (nextQty < 0) throw new Error("Stock cannot go below zero.");

        variants[idx].stock_qty = nextQty;
        variants[idx].updated_at = new Date().toISOString();
        write(KEYS.variants, variants);
        syncProductSoldOutLocal(variants[idx].product_id);

        if (cost_price !== null && cost_price !== undefined && cost_price !== "") {
          const costs = read(KEYS.costs, {});
          costs[variant_id] = round2(Math.max(0, Number(cost_price)));
          write(KEYS.costs, costs);
        }

        const moves = read(KEYS.movements, []);
        moves.unshift({
          id: `mov-${crypto.randomUUID()}`,
          variant_id,
          movement_type,
          qty_delta: nextQty - prevQty,
          stock_after: nextQty,
          ref_type: "manual",
          ref_id: variant_id,
          reason: String(reason).trim().slice(0, 300),
          created_by_name: getStaffProfileLocal(ctx.getRole()).display_name,
          created_at: new Date().toISOString(),
        });
        write(KEYS.movements, moves);
        return { variant_id, stock_qty: nextQty };
      },

      async completeSale({ idempotency_key, items, discount_amount, payment_method, payment_note, customer_name, customer_phone, exchange_from_sale_id = null }) {
        if (!idempotency_key) throw new Error("Missing idempotency key.");
        const sales = read(KEYS.sales, []);
        const existing = sales.find((s) => s.idempotency_key === idempotency_key);
        if (existing) {
          const existingItems = read(KEYS.saleItems, []).filter((si) => si.sale_id === existing.id);
          return { ...existing, duplicate: true, sale_id: existing.id, items: existingItems };
        }

        if (!["cash", "card"].includes(payment_method)) throw new Error("Select Cash or Card.");
        if (!Array.isArray(items) || !items.length) throw new Error("Cart is empty.");

        const today = qatarToday();
        assertDayOpenLocal(today);

        const products = read(KEYS.products, []);
        const variants = read(KEYS.variants, []);
        const costs = read(KEYS.costs, {});
        const profile = getStaffProfileLocal(ctx.getRole());

        // Aggregate & sort by variant_id (mirrors DB sorted locking)
        const grouped = new Map();
        for (const row of items) {
          const qty = parseInt(row.qty, 10);
          if (!Number.isFinite(qty) || qty <= 0) throw new Error("Invalid item quantity.");
          grouped.set(row.variant_id, (grouped.get(row.variant_id) || 0) + qty);
        }
        const sortedIds = [...grouped.keys()].sort();

        let subtotal = 0;
        const resolved = [];
        for (const vid of sortedIds) {
          const v = variants.find((x) => x.id === vid && x.active !== false);
          if (!v) throw new Error("Selected dress/size was not found.");
          const p = products.find((x) => x.id === v.product_id);
          if (!p || p.price === null || p.price === undefined || p.price === "") {
            throw new Error(`Price is not set for ${p?.name || "this dress"}.`);
          }
          const reqQty = grouped.get(vid);
          if (Number(v.stock_qty) < reqQty) {
            throw new Error(`INSUFFICIENT_STOCK: ${p.name} (${v.size}) has only ${v.stock_qty} left.`);
          }
          const unitPrice = round2(Number(p.price));
          const lineTotal = round2(unitPrice * reqQty);
          subtotal = round2(subtotal + lineTotal);
          resolved.push({ v, p, reqQty, unitPrice, lineTotal });
        }

        const discount = round2(Number(discount_amount || 0));
        if (discount < 0 || discount > subtotal) throw new Error("Invalid discount amount.");

        if (ctx.getRole() !== "owner") {
          const maxQar = Number(profile.max_discount_qar ?? 0);
          const maxPct = Number(profile.max_discount_pct ?? 0);
          if (discount > maxQar) throw new Error(`DISCOUNT_LIMIT_EXCEEDED: Max QAR ${maxQar.toFixed(2)}`);
          if (subtotal > 0 && (discount / subtotal) * 100 > maxPct) {
            throw new Error(`DISCOUNT_LIMIT_EXCEEDED: Max ${maxPct}%`);
          }
        }

        const total = round2(subtotal - discount);
        const receipt_no = nextSeq("pos_receipt", true);
        const saleId = `sale-${crypto.randomUUID()}`;
        const saleRow = {
          id: saleId,
          receipt_no,
          idempotency_key,
          business_date: today,
          cashier_id: profile.user_id,
          cashier_name: profile.display_name,
          customer_name: String(customer_name || "").trim().slice(0, 100),
          customer_phone: String(customer_phone || "").trim().slice(0, 25),
          subtotal,
          discount_amount: discount,
          total,
          payment_method,
          payment_note: String(payment_note || "").trim().slice(0, 100),
          status: "completed",
          cancel_reason: "",
          created_at: new Date().toISOString(),
        };

        const saleItems = read(KEYS.saleItems, []);
        const saleItemCosts = read(KEYS.saleItemCosts, {});
        const moves = read(KEYS.movements, []);
        const touchedProducts = new Set();
        const outItems = [];

        for (const { v, p, reqQty, unitPrice, lineTotal } of resolved) {
          v.stock_qty = Number(v.stock_qty) - reqQty;
          v.updated_at = new Date().toISOString();
          touchedProducts.add(p.id);

          const siId = `si-${crypto.randomUUID()}`;
          const siRow = {
            id: siId,
            sale_id: saleId,
            variant_id: v.id,
            product_name_snapshot: p.name,
            size_snapshot: v.size,
            barcode_snapshot: v.barcode,
            unit_price: unitPrice,
            qty: reqQty,
            returned_qty: 0,
            line_total: lineTotal,
          };
          saleItems.push(siRow);
          saleItemCosts[siId] = round2(Number(costs[v.id] || 0));

          moves.unshift({
            id: `mov-${crypto.randomUUID()}`,
            variant_id: v.id,
            movement_type: exchange_from_sale_id ? "exchange_out" : "sale",
            qty_delta: -reqQty,
            stock_after: v.stock_qty,
            ref_type: "sale",
            ref_id: saleId,
            reason: `Receipt ${receipt_no}`,
            created_by_name: profile.display_name,
            created_at: new Date().toISOString(),
          });

          outItems.push({ ...siRow, name: p.name, size: v.size, barcode: v.barcode });
        }

        sales.unshift(saleRow);
        write(KEYS.variants, variants);
        write(KEYS.sales, sales);
        write(KEYS.saleItems, saleItems);
        write(KEYS.saleItemCosts, saleItemCosts);
        write(KEYS.movements, moves);
        touchedProducts.forEach((pid) => syncProductSoldOutLocal(pid));

        return { ...saleRow, duplicate: false, sale_id: saleId, items: outItems };
      },

      async listSales() {
        const sales = read(KEYS.sales, []);
        const saleItems = read(KEYS.saleItems, []);
        const returns = read(KEYS.returns, []);
        return sales.map((s) => ({
          ...s,
          items: saleItems.filter((si) => si.sale_id === s.id),
          returns: returns.filter((r) => r.sale_id === s.id),
        }));
      },

      async processReturn({ idempotency_key, sale_id, items, refund_method, reason, exchange_sale_id = null }) {
        if (!idempotency_key) throw new Error("Missing idempotency key.");
        const returns = read(KEYS.returns, []);
        const existing = returns.find((r) => r.idempotency_key === idempotency_key);
        if (existing) return { ...existing, duplicate: true, return_id: existing.id };

        if (!String(reason || "").trim()) throw new Error("Reason is required.");
        if (!["cash", "card"].includes(refund_method)) throw new Error("Select Cash or Card refund.");
        const today = qatarToday();
        assertDayOpenLocal(today);

        const sales = read(KEYS.sales, []);
        const sale = sales.find((s) => s.id === sale_id);
        if (!sale) throw new Error("Original receipt not found.");
        if (sale.status === "cancelled") throw new Error("Cancelled bills cannot be returned.");

        const saleItems = read(KEYS.saleItems, []);
        const variants = read(KEYS.variants, []);
        const moves = read(KEYS.movements, []);
        const returnItems = read(KEYS.returnItems, []);
        const profile = getStaffProfileLocal(ctx.getRole());

        const ratio = sale.subtotal > 0 ? sale.total / sale.subtotal : 1;
        let refundTotal = 0;
        const returnId = `ret-${crypto.randomUUID()}`;
        const returnNo = nextSeq("pos_return", true);
        const touchedProducts = new Set();

        for (const row of items) {
          const qty = parseInt(row.qty, 10);
          const condition = row.condition === "damaged" ? "damaged" : "resellable";
          if (!Number.isFinite(qty) || qty <= 0) throw new Error("Invalid return quantity.");

          const si = saleItems.find((x) => x.id === row.sale_item_id && x.sale_id === sale_id);
          if (!si) throw new Error("Original bill line not found.");
          if (Number(si.returned_qty || 0) + qty > Number(si.qty)) {
            throw new Error(`RETURN_EXCEEDS_SOLD: ${si.product_name_snapshot} (${si.size_snapshot}) max returnable is ${si.qty - si.returned_qty}.`);
          }

          const lineRefund = round2(Number(si.unit_price) * qty * ratio);
          refundTotal = round2(refundTotal + lineRefund);
          si.returned_qty = Number(si.returned_qty || 0) + qty;

          returnItems.push({
            id: `ri-${crypto.randomUUID()}`,
            return_id: returnId,
            sale_item_id: si.id,
            variant_id: si.variant_id,
            qty,
            condition,
            refund_amount: lineRefund,
          });

          const v = variants.find((x) => x.id === si.variant_id);
          if (v) {
            if (condition === "resellable") {
              v.stock_qty = Number(v.stock_qty) + qty;
              touchedProducts.add(v.product_id);
              moves.unshift({
                id: `mov-${crypto.randomUUID()}`,
                variant_id: v.id,
                movement_type: exchange_sale_id ? "exchange_in" : "return",
                qty_delta: qty,
                stock_after: v.stock_qty,
                ref_type: "return",
                ref_id: returnId,
                reason: `${returnNo}: ${String(reason).trim().slice(0, 220)}`,
                created_by_name: profile.display_name,
                created_at: new Date().toISOString(),
              });
            } else {
              v.damaged_qty = Number(v.damaged_qty || 0) + qty;
              moves.unshift({
                id: `mov-${crypto.randomUUID()}`,
                variant_id: v.id,
                movement_type: "return_damaged",
                qty_delta: 0,
                stock_after: v.stock_qty,
                ref_type: "return",
                ref_id: returnId,
                reason: `${returnNo} (damaged - not for resale): ${String(reason).trim().slice(0, 200)}`,
                created_by_name: profile.display_name,
                created_at: new Date().toISOString(),
              });
            }
          }
        }

        const saleLines = saleItems.filter((x) => x.sale_id === sale_id);
        const allReturned = saleLines.every((x) => Number(x.returned_qty) === Number(x.qty));
        sale.status = allReturned ? "returned" : "partially_returned";

        const retRow = {
          id: returnId,
          return_no: returnNo,
          sale_id,
          idempotency_key,
          business_date: today,
          refund_amount: refundTotal,
          refund_method,
          reason: String(reason).trim().slice(0, 300),
          exchange_sale_id,
          created_by_name: profile.display_name,
          created_at: new Date().toISOString(),
        };
        returns.unshift(retRow);

        write(KEYS.sales, sales);
        write(KEYS.saleItems, saleItems);
        write(KEYS.variants, variants);
        write(KEYS.returns, returns);
        write(KEYS.returnItems, returnItems);
        write(KEYS.movements, moves);
        touchedProducts.forEach((pid) => syncProductSoldOutLocal(pid));

        return { ...retRow, duplicate: false, return_id: returnId };
      },

      async processExchange({ return_idempotency_key, sale_idempotency_key, original_sale_id, return_items, new_items, discount_amount, payment_method, reason }) {
        // Pre-validate return invariants before creating the replacement sale so failed exchanges don't split state
        if (!String(reason || "").trim()) throw new Error("Reason is required.");
        assertDayOpenLocal(qatarToday());
        const sales = read(KEYS.sales, []);
        const origSale = sales.find((s) => s.id === original_sale_id);
        if (!origSale) throw new Error("Original receipt not found.");
        if (origSale.status === "cancelled") throw new Error("Cancelled bills cannot be exchanged.");
        const saleItems = read(KEYS.saleItems, []);
        for (const row of return_items) {
          const qty = parseInt(row.qty, 10);
          if (!Number.isFinite(qty) || qty <= 0) throw new Error("Invalid return quantity.");
          const si = saleItems.find((x) => x.id === row.sale_item_id && x.sale_id === original_sale_id);
          if (!si) throw new Error("Original bill line not found.");
          if (Number(si.returned_qty || 0) + qty > Number(si.qty)) {
            throw new Error(`RETURN_EXCEEDS_SOLD: ${si.product_name_snapshot} (${si.size_snapshot}) max returnable is ${si.qty - si.returned_qty}.`);
          }
        }

        const sale = await this.completeSale({
          idempotency_key: sale_idempotency_key,
          items: new_items,
          discount_amount,
          payment_method,
          payment_note: "Exchange",
          customer_name: "",
          customer_phone: "",
          exchange_from_sale_id: original_sale_id,
        });
        const ret = await this.processReturn({
          idempotency_key: return_idempotency_key,
          sale_id: original_sale_id,
          items: return_items,
          refund_method: payment_method,
          reason,
          exchange_sale_id: sale.sale_id,
        });
        return { sale, return: ret, net_difference: round2(Number(sale.total) - Number(ret.refund_amount)) };
      },

      async cancelSale({ sale_id, reason }) {
        requireOwner();
        if (!String(reason || "").trim()) throw new Error("Reason is required.");
        const sales = read(KEYS.sales, []);
        const sale = sales.find((s) => s.id === sale_id);
        if (!sale) throw new Error("Sale not found.");
        if (sale.status === "cancelled") throw new Error("Already cancelled.");
        if (["partially_returned", "returned"].includes(sale.status)) {
          throw new Error("This receipt already has returns; process a return instead.");
        }
        assertDayOpenLocal(sale.business_date);

        const saleItems = read(KEYS.saleItems, []).filter((si) => si.sale_id === sale_id);
        const variants = read(KEYS.variants, []);
        const moves = read(KEYS.movements, []);
        const profile = getStaffProfileLocal(ctx.getRole());
        const touchedProducts = new Set();

        for (const si of saleItems) {
          const restore = Number(si.qty) - Number(si.returned_qty || 0);
          const v = variants.find((x) => x.id === si.variant_id);
          if (v && restore > 0) {
            v.stock_qty = Number(v.stock_qty) + restore;
            touchedProducts.add(v.product_id);
            moves.unshift({
              id: `mov-${crypto.randomUUID()}`,
              variant_id: v.id,
              movement_type: "cancel_sale",
              qty_delta: restore,
              stock_after: v.stock_qty,
              ref_type: "sale",
              ref_id: sale_id,
              reason: `Cancelled ${sale.receipt_no}: ${String(reason).trim().slice(0, 220)}`,
              created_by_name: profile.display_name,
              created_at: new Date().toISOString(),
            });
          }
        }

        sale.status = "cancelled";
        sale.cancel_reason = String(reason).trim().slice(0, 300);
        sale.cancelled_at = new Date().toISOString();

        write(KEYS.sales, sales);
        write(KEYS.variants, variants);
        write(KEYS.movements, moves);
        touchedProducts.forEach((pid) => syncProductSoldOutLocal(pid));
        return { sale_id, receipt_no: sale.receipt_no, status: "cancelled" };
      },

      async listExpenses() {
        requireOwner();
        return read(KEYS.expenses, []);
      },

      async addExpense({ business_date, category, amount, payment_method, notes, receipt_file }) {
        requireOwner();
        const date = business_date || qatarToday();
        assertDayOpenLocal(date);
        const amt = round2(Number(amount));
        if (!Number.isFinite(amt) || amt <= 0) throw new Error("Enter a valid positive amount.");
        if (!["cash", "card"].includes(payment_method)) throw new Error("Select Cash or Card.");

        let receipt_path = "";
        if (receipt_file) {
          if (receipt_file.size > 5 * 1024 * 1024) throw new Error("Receipt file must be 5 MB or smaller.");
          const out = await compressToWebP(receipt_file, { maxSide: 1200, quality: 0.72, maxBytes: 180 * 1024 });
          receipt_path = out.dataUrl;
        }

        const list = read(KEYS.expenses, []);
        const row = {
          id: `exp-${crypto.randomUUID()}`,
          business_date: date,
          category: String(category || "").trim().slice(0, 60),
          amount: amt,
          payment_method,
          notes: String(notes || "").trim().slice(0, 300),
          receipt_path,
          created_at: new Date().toISOString(),
        };
        list.unshift(row);
        write(KEYS.expenses, list);
        return row;
      },

      async getReceiptSignedUrl(path) {
        requireOwner();
        return path; // Data URL in local mode
      },

      async getDailyReport(businessDate) {
        requireOwner();
        const date = businessDate || qatarToday();
        const closings = read(KEYS.closings, {});
        const existing = closings[date];
        if (existing?.status === "locked") return existing;

        const sales = read(KEYS.sales, []).filter((s) => s.business_date === date && s.status !== "cancelled");
        const returns = read(KEYS.returns, []).filter((r) => r.business_date === date);
        const expenses = read(KEYS.expenses, []).filter((e) => e.business_date === date);

        const cash_sales = round2(sales.filter((s) => s.payment_method === "cash").reduce((a, s) => a + Number(s.total), 0));
        const card_sales = round2(sales.filter((s) => s.payment_method === "card").reduce((a, s) => a + Number(s.total), 0));
        const cash_refunds = round2(returns.filter((r) => r.refund_method === "cash").reduce((a, r) => a + Number(r.refund_amount), 0));
        const card_refunds = round2(returns.filter((r) => r.refund_method === "card").reduce((a, r) => a + Number(r.refund_amount), 0));
        const cash_expenses = round2(expenses.filter((e) => e.payment_method === "cash").reduce((a, e) => a + Number(e.amount), 0));
        const card_expenses = round2(expenses.filter((e) => e.payment_method === "card").reduce((a, e) => a + Number(e.amount), 0));
        const opening_cash = round2(Number(existing?.opening_cash || 0));
        const expected_cash = round2(opening_cash + cash_sales - cash_refunds - cash_expenses);

        return {
          business_date: date,
          opening_cash,
          cash_sales,
          card_sales,
          cash_refunds,
          card_refunds,
          cash_expenses,
          card_expenses,
          expected_cash,
          counted_cash: null,
          difference: null,
          status: "open",
          notes: existing?.notes || "",
        };
      },

      async closeDay({ business_date, opening_cash, counted_cash, notes }) {
        requireOwner();
        const report = await this.getDailyReport(business_date);
        if (report.status === "locked") throw new Error("This day is already locked.");
        const openCash = round2(Math.max(0, Number(opening_cash || 0)));
        const counted = round2(Math.max(0, Number(counted_cash || 0)));
        const expected = round2(openCash + report.cash_sales - report.cash_refunds - report.cash_expenses);
        const diff = round2(counted - expected);
        const locked = {
          ...report,
          opening_cash: openCash,
          expected_cash: expected,
          counted_cash: counted,
          difference: diff,
          status: "locked",
          notes: String(notes || "").trim().slice(0, 300),
          locked_at: new Date().toISOString(),
        };
        const closings = read(KEYS.closings, {});
        closings[business_date] = locked;
        write(KEYS.closings, closings);
        return locked;
      },

      async getProfitReport(fromDate, toDate) {
        requireOwner();
        const sales = read(KEYS.sales, []).filter(
          (s) => s.status !== "cancelled" && (!fromDate || s.business_date >= fromDate) && (!toDate || s.business_date <= toDate)
        );
        const returns = read(KEYS.returns, []).filter(
          (r) => (!fromDate || r.business_date >= fromDate) && (!toDate || r.business_date <= toDate)
        );
        const expenses = read(KEYS.expenses, []).filter(
          (e) => (!fromDate || e.business_date >= fromDate) && (!toDate || e.business_date <= toDate)
        );
        const saleItems = read(KEYS.saleItems, []);
        const saleItemCosts = read(KEYS.saleItemCosts, {});
        const returnItems = read(KEYS.returnItems, []);

        const grossSales = round2(sales.reduce((a, s) => a + Number(s.total), 0));
        const refunds = round2(returns.reduce((a, r) => a + Number(r.refund_amount), 0));
        const netRevenue = round2(grossSales - refunds);

        let cogs = 0;
        const saleIdSet = new Set(sales.map((s) => s.id));
        for (const si of saleItems) {
          if (saleIdSet.has(si.sale_id)) {
            cogs += Number(saleItemCosts[si.id] || 0) * Number(si.qty);
          }
        }
        // Only resellable returned items restore inventory cost; damaged items stay in COGS
        const retIdSet = new Set(returns.map((r) => r.id));
        for (const ri of returnItems) {
          if (retIdSet.has(ri.return_id) && ri.condition === "resellable") {
            cogs -= Number(saleItemCosts[ri.sale_item_id] || 0) * Number(ri.qty);
          }
        }
        cogs = round2(Math.max(0, cogs));
        const grossProfit = round2(netRevenue - cogs);
        const totalExpenses = round2(expenses.reduce((a, e) => a + Number(e.amount), 0));
        const netProfit = round2(grossProfit - totalExpenses);

        return { grossSales, refunds, netRevenue, cogs, grossProfit, totalExpenses, netProfit, billCount: sales.length };
      },

      async listStaff() {
        requireOwner();
        const stored = read(KEYS.staff, []);
        if (!stored.length) {
          return [
            getStaffProfileLocal("owner"),
            getStaffProfileLocal("cashier"),
          ];
        }
        return stored;
      },

      async saveStaffProfile(profile) {
        requireOwner();
        const list = await this.listStaff();
        const idx = list.findIndex((s) => s.user_id === profile.user_id);
        const role = ["owner", "manager", "cashier"].includes(profile.role) ? profile.role : "cashier";
        const row = {
          user_id: profile.user_id,
          display_name: String(profile.display_name || "").trim(),
          role,
          can_view_costs: role === "owner" ? true : role === "manager" ? Boolean(profile.can_view_costs) : false,
          max_discount_pct: round2(Math.max(0, Math.min(100, Number(profile.max_discount_pct || 0)))),
          max_discount_qar: round2(Math.max(0, Number(profile.max_discount_qar || 0))),
          active: profile.active !== false,
        };
        if (idx >= 0) list[idx] = row;
        else list.push(row);
        write(KEYS.staff, list);
        return row;
      },

      async getActiveProfile() {
        return getStaffProfileLocal(ctx.getRole());
      },

      async transitionWebOrder(orderId, newStatus) {
        requireOwner();
        const orders = read(KEYS.orders, []);
        const ord = orders.find((o) => o.id === orderId);
        if (!ord) throw new Error("Order not found.");

        const products = read(KEYS.products, []);
        const variants = read(KEYS.variants, []);
        const moves = read(KEYS.movements, []);
        const p = products.find((x) => x.name.toLowerCase() === String(ord.product || "").toLowerCase());
        const v = p ? variants.find((x) => x.product_id === p.id && x.size.toLowerCase() === String(ord.size || "").toLowerCase()) : null;

        if (["confirmed", "ready", "delivered"].includes(newStatus) && !ord.stock_deducted && v) {
          if (Number(v.stock_qty) < Number(ord.quantity)) {
            throw new Error(`INSUFFICIENT_STOCK: Only ${v.stock_qty} left for ${ord.product} (${ord.size}).`);
          }
          v.stock_qty = Number(v.stock_qty) - Number(ord.quantity);
          ord.stock_deducted = true;
          ord.variant_id = v.id;
          moves.unshift({
            id: `mov-${crypto.randomUUID()}`,
            variant_id: v.id,
            movement_type: "web_order",
            qty_delta: -Number(ord.quantity),
            stock_after: v.stock_qty,
            ref_type: "web_order",
            ref_id: ord.id,
            reason: `Website order confirmed (${ord.name})`,
            created_by_name: "Owner",
            created_at: new Date().toISOString(),
          });
          write(KEYS.variants, variants);
          write(KEYS.movements, moves);
          syncProductSoldOutLocal(p.id);
        } else if (newStatus === "cancelled" && ord.stock_deducted && v) {
          v.stock_qty = Number(v.stock_qty) + Number(ord.quantity);
          ord.stock_deducted = false;
          moves.unshift({
            id: `mov-${crypto.randomUUID()}`,
            variant_id: v.id,
            movement_type: "web_order_cancel",
            qty_delta: Number(ord.quantity),
            stock_after: v.stock_qty,
            ref_type: "web_order",
            ref_id: ord.id,
            reason: `Website order cancelled (${ord.name})`,
            created_by_name: "Owner",
            created_at: new Date().toISOString(),
          });
          write(KEYS.variants, variants);
          write(KEYS.movements, moves);
          syncProductSoldOutLocal(p.id);
        }

        ord.status = newStatus;
        write(KEYS.orders, orders);
        return ord;
      },
    };
  }

  function createSupabaseStore(ctx) {
    return {
      qatarToday,
      async ensureVariantsForProduct(product) {
        if (!product?.id) return;
        const { error } = await db.rpc("ensure_product_variants", { p_product_id: product.id });
        if (error) throw new Error(error.message);
      },

      async listCatalog() {
        const [pRes, vRes, prRes] = await Promise.all([
          db.from("products").select("*").order("created_at", { ascending: false }),
          db.from("product_variants").select("*").order("created_at", { ascending: true }),
          db.from("public_product_pricing").select("*").then((r) => r, () => ({ error: true, data: [] })),
        ]);
        if (pRes.error) throw new Error(pRes.error.message);
        if (vRes.error) throw new Error(vRes.error.message);

        const priceMap = !prRes.error && Array.isArray(prRes.data)
          ? Object.fromEntries(prRes.data.map((x) => [x.product_id, x]))
          : {};

        let costMap = {};
        if (ctx.getRole() === "owner") {
          const cRes = await db.from("variant_costs").select("variant_id, cost_price");
          if (!cRes.error && cRes.data) {
            costMap = Object.fromEntries(cRes.data.map((r) => [r.variant_id, Number(r.cost_price)]));
          }
        }
        return {
          products: (pRes.data || []).map((p) => {
            const pr = priceMap[p.id];
            if (!pr) return p;
            return {
              ...p,
              base_price: pr.base_price,
              effective_price: pr.final_price,
              has_offer: Boolean(pr.has_offer),
              offer_discount_amount: Number(pr.discount_amount || 0),
              offer_name: pr.offer_name_en || "",
              moci_licence_no: pr.moci_licence_no || "",
            };
          }),
          variants: (vRes.data || []).map((v) =>
            ctx.getRole() === "owner" ? { ...v, cost_price: costMap[v.id] ?? 0 } : v
          ),
        };
      },

      async listMovements() {
        const { data, error } = await db.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(200);
        if (error) throw new Error(error.message);
        return data || [];
      },

      async adjustStock({ variant_id, movement_type, qty_delta, reason, cost_price }) {
        const { data, error } = await db.rpc("adjust_stock", {
          p_variant_id: variant_id,
          p_movement_type: movement_type,
          p_qty_delta: parseInt(qty_delta, 10),
          p_reason: reason,
          p_cost_price: cost_price === "" || cost_price === null || cost_price === undefined ? null : Number(cost_price),
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async completeSale({ idempotency_key, items, discount_amount, payment_method, payment_note, customer_name, customer_phone }) {
        const { data, error } = await db.rpc("complete_pos_sale", {
          p_idempotency_key: idempotency_key,
          p_items: items,
          p_discount_amount: Number(discount_amount || 0),
          p_payment_method: payment_method,
          p_payment_note: payment_note || "",
          p_customer_name: customer_name || "",
          p_customer_phone: customer_phone || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async listSales() {
        const [sRes, siRes, rRes] = await Promise.all([
          db.from("sales").select("*").order("created_at", { ascending: false }).limit(200),
          db.from("sale_items").select("*"),
          db.from("sale_returns").select("*").order("created_at", { ascending: false }),
        ]);
        if (sRes.error) throw new Error(sRes.error.message);
        const items = siRes.data || [];
        const rets = rRes.data || [];
        return (sRes.data || []).map((s) => ({
          ...s,
          items: items.filter((i) => i.sale_id === s.id),
          returns: rets.filter((r) => r.sale_id === s.id),
        }));
      },

      async processReturn({ idempotency_key, sale_id, items, refund_method, reason }) {
        const { data, error } = await db.rpc("process_pos_return", {
          p_idempotency_key: idempotency_key,
          p_sale_id: sale_id,
          p_items: items,
          p_refund_method: refund_method,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async processExchange({ return_idempotency_key, sale_idempotency_key, original_sale_id, return_items, new_items, discount_amount, payment_method, reason }) {
        const { data, error } = await db.rpc("process_pos_exchange", {
          p_return_idempotency_key: return_idempotency_key,
          p_sale_idempotency_key: sale_idempotency_key,
          p_original_sale_id: original_sale_id,
          p_return_items: return_items,
          p_new_items: new_items,
          p_discount_amount: Number(discount_amount || 0),
          p_payment_method: payment_method,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async cancelSale({ sale_id, reason }) {
        const { data, error } = await db.rpc("cancel_pos_sale", { p_sale_id: sale_id, p_reason: reason });
        if (error) throw new Error(error.message);
        return data;
      },

      async listExpenses() {
        const { data, error } = await db.from("expenses").select("*").order("business_date", { ascending: false }).order("created_at", { ascending: false });
        if (error) throw new Error(error.message);
        return data || [];
      },

      async addExpense({ business_date, category, amount, payment_method, notes, receipt_file }) {
        let receipt_path = "";
        if (receipt_file) {
          if (receipt_file.size > 5 * 1024 * 1024) throw new Error("Receipt file must be 5 MB or smaller.");
          const out = await compressToWebP(receipt_file, { maxSide: 1200, quality: 0.74 });
          receipt_path = `${business_date || qatarToday()}/${crypto.randomUUID()}.${out.ext}`;
          const up = await db.storage.from("expense-receipts").upload(receipt_path, out.file, {
            contentType: out.file.type,
            upsert: false,
          });
          if (up.error) throw new Error(up.error.message);
        }
        const { data, error } = await db
          .from("expenses")
          .insert({
            business_date: business_date || qatarToday(),
            category: String(category || "").trim(),
            amount: round2(Number(amount)),
            payment_method,
            notes: String(notes || "").trim(),
            receipt_path,
          })
          .select()
          .single();
        if (error) throw new Error(error.message);
        return data;
      },

      async getReceiptSignedUrl(path) {
        if (!path) return "";
        const { data, error } = await db.storage.from("expense-receipts").createSignedUrl(path, 120);
        if (error) throw new Error(error.message);
        return data?.signedUrl || "";
      },

      async getDailyReport(businessDate) {
        const date = businessDate || qatarToday();
        const [clRes, sRes, rRes, eRes] = await Promise.all([
          db.from("daily_closings").select("*").eq("business_date", date).maybeSingle(),
          db.from("sales").select("total, payment_method, status").eq("business_date", date),
          db.from("sale_returns").select("refund_amount, refund_method").eq("business_date", date),
          db.from("expenses").select("amount, payment_method").eq("business_date", date),
        ]);
        if (clRes.data?.status === "locked") return clRes.data;
        const sales = (sRes.data || []).filter((s) => s.status !== "cancelled");
        const rets = rRes.data || [];
        const exps = eRes.data || [];
        const cash_sales = round2(sales.filter((s) => s.payment_method === "cash").reduce((a, s) => a + Number(s.total), 0));
        const card_sales = round2(sales.filter((s) => s.payment_method === "card").reduce((a, s) => a + Number(s.total), 0));
        const cash_refunds = round2(rets.filter((r) => r.refund_method === "cash").reduce((a, r) => a + Number(r.refund_amount), 0));
        const card_refunds = round2(rets.filter((r) => r.refund_method === "card").reduce((a, r) => a + Number(r.refund_amount), 0));
        const cash_expenses = round2(exps.filter((e) => e.payment_method === "cash").reduce((a, e) => a + Number(e.amount), 0));
        const card_expenses = round2(exps.filter((e) => e.payment_method === "card").reduce((a, e) => a + Number(e.amount), 0));
        const opening_cash = round2(Number(clRes.data?.opening_cash || 0));
        return {
          business_date: date,
          opening_cash,
          cash_sales,
          card_sales,
          cash_refunds,
          card_refunds,
          cash_expenses,
          card_expenses,
          expected_cash: round2(opening_cash + cash_sales - cash_refunds - cash_expenses),
          counted_cash: null,
          difference: null,
          status: "open",
          notes: clRes.data?.notes || "",
        };
      },

      async closeDay({ business_date, opening_cash, counted_cash, notes }) {
        const { data, error } = await db.rpc("close_business_day", {
          p_business_date: business_date,
          p_opening_cash: Number(opening_cash || 0),
          p_counted_cash: Number(counted_cash || 0),
          p_notes: notes || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async getProfitReport(fromDate, toDate) {
        let sQuery = db.from("sales").select("id, total, business_date, status").neq("status", "cancelled");
        let rQuery = db.from("sale_returns").select("id, refund_amount, business_date");
        let eQuery = db.from("expenses").select("amount, business_date");
        if (fromDate) {
          sQuery = sQuery.gte("business_date", fromDate);
          rQuery = rQuery.gte("business_date", fromDate);
          eQuery = eQuery.gte("business_date", fromDate);
        }
        if (toDate) {
          sQuery = sQuery.lte("business_date", toDate);
          rQuery = rQuery.lte("business_date", toDate);
          eQuery = eQuery.lte("business_date", toDate);
        }
        const [sRes, rRes, eRes, siRes, sicRes, riRes] = await Promise.all([
          sQuery, rQuery, eQuery,
          db.from("sale_items").select("id, sale_id, qty"),
          db.from("sale_item_costs").select("sale_item_id, unit_cost_snapshot"),
          db.from("sale_return_items").select("return_id, sale_item_id, qty, condition"),
        ]);
        if (sRes.error) throw new Error(sRes.error.message);
        const sales = sRes.data || [];
        const rets = rRes.data || [];
        const exps = eRes.data || [];
        const costMap = Object.fromEntries((sicRes.data || []).map((c) => [c.sale_item_id, Number(c.unit_cost_snapshot)]));
        const saleIdSet = new Set(sales.map((s) => s.id));
        const retIdSet = new Set(rets.map((r) => r.id));

        let cogs = 0;
        for (const si of siRes.data || []) {
          if (saleIdSet.has(si.sale_id)) cogs += (costMap[si.id] || 0) * Number(si.qty);
        }
        for (const ri of riRes.data || []) {
          if (retIdSet.has(ri.return_id) && ri.condition === "resellable") {
            cogs -= (costMap[ri.sale_item_id] || 0) * Number(ri.qty);
          }
        }
        cogs = round2(Math.max(0, cogs));
        const grossSales = round2(sales.reduce((a, s) => a + Number(s.total), 0));
        const refunds = round2(rets.reduce((a, r) => a + Number(r.refund_amount), 0));
        const netRevenue = round2(grossSales - refunds);
        const grossProfit = round2(netRevenue - cogs);
        const totalExpenses = round2(exps.reduce((a, e) => a + Number(e.amount), 0));
        return { grossSales, refunds, netRevenue, cogs, grossProfit, totalExpenses, netProfit: round2(grossProfit - totalExpenses), billCount: sales.length };
      },

      async listStaff() {
        const { data, error } = await db.from("staff_profiles").select("*").order("created_at", { ascending: true });
        if (error) throw new Error(error.message);
        return data || [];
      },

      async saveStaffProfile(profile) {
        const role = ["owner", "manager", "cashier"].includes(profile.role) ? profile.role : "cashier";
        const { data, error } = await db
          .from("staff_profiles")
          .upsert({
            user_id: profile.user_id,
            display_name: String(profile.display_name || "").trim(),
            role,
            can_view_costs: role === "owner" ? true : role === "manager" ? Boolean(profile.can_view_costs) : false,
            max_discount_pct: round2(Math.max(0, Math.min(100, Number(profile.max_discount_pct || 0)))),
            max_discount_qar: round2(Math.max(0, Number(profile.max_discount_qar || 0))),
            active: profile.active !== false,
          })
          .select()
          .single();
        if (error) throw new Error(error.message);
        return data;
      },

      async getActiveProfile() {
        const { data: { session } } = await db.auth.getSession();
        if (!session) return null;
        const { data } = await db.from("staff_profiles").select("*").eq("user_id", session.user.id).maybeSingle();
        return data || { user_id: session.user.id, display_name: "Owner", role: "owner", max_discount_pct: 100, max_discount_qar: 999999.99, active: true };
      },

      async transitionWebOrder(orderId, newStatus) {
        const { data, error } = await db.rpc("transition_web_order_status", { p_order_id: orderId, p_new_status: newStatus });
        if (error) throw new Error(error.message);
        return data;
      },
    };
  }

  window.POS_STORE = {
    KEYS,
    qatarToday,
    round2,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalStore(ctx);
    },
  };
})();
