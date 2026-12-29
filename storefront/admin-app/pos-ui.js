/* Physical Shop UI Controller — Counter Billing, Receipts/Returns/Exchanges,
   Inventory & Movement Log, Code 128 Labels, Expenses, Daily Cash, Profit Report, Staff & Roles */
(() => {
  const money = (v) => window.POS_PRINT.money(v);
  const round2 = (v) => window.POS_STORE.round2(v);

  let ctx = null;
  let store = null;
  let catalog = { products: [], variants: [] };
  let salesList = [];
  let activeProfile = null;
  let cart = []; // [{ variant_id, name, size, barcode, unit_price, qty, stock_qty }]
  let cartIdempotencyKey = crypto.randomUUID();
  let payMethod = "cash";
  let pendingSaleTx = null; // Held on mid-flight network loss for safe idempotent retry
  let currentReceiptSale = null;
  let currentReturnSale = null;
  let returnIdempotencyKey = crypto.randomUUID();
  let labelCopies = {}; // { variant_id: number }
  let scannerBuf = "";
  let scannerTimer = 0;
  let lastKeyTime = 0;

  function isOwner() {
    return ctx?.getRole() === "owner";
  }

  function isOnline() {
    return navigator.onLine !== false;
  }

  function syncOnlineState() {
    const banner = $("#offline-banner");
    const online = isOnline();
    if (banner) banner.hidden = online;
    document.querySelectorAll("[data-net-req]").forEach((btn) => {
      btn.disabled = !online;
    });
  }

  function showTxRecovery(tx, errorMsg) {
    pendingSaleTx = tx;
    const box = $("#tx-recovery");
    if (!box) return;
    $("#tx-recovery-msg").textContent = errorMsg || "Connection dropped while saving this sale. Do NOT re-ring the items — tap Retry / Check status.";
    box.hidden = false;
  }

  function clearTxRecovery() {
    pendingSaleTx = null;
    const box = $("#tx-recovery");
    if (box) box.hidden = true;
  }

  function variantById(id) {
    return catalog.variants.find((v) => v.id === id);
  }

  function productById(id) {
    return catalog.products.find((p) => p.id === id);
  }

  function showErr(err) {
    const text = err?.message || String(err || "Operation failed.");
    ctx.say(text, true);
  }

  // --- Shared Data Loader ---
  async function loadAllPosData() {
    if (!store) return;
    if (["manager", "production_staff"].includes(ctx?.getRole())) {
      syncOnlineState();
      return;
    }
    try {
      activeProfile = await store.getActiveProfile();
      catalog = await store.listCatalog();
      salesList = await store.listSales();
      renderPosGrid();
      renderCart();
      renderReceiptsTable();
      if (isOwner()) {
        await Promise.all([
          renderInventory(),
          renderLabels(),
          renderExpenses(),
          renderDailyCash(),
          renderProfit(),
          renderStaff(),
        ]);
      }
      syncOnlineState();
    } catch (err) {
      showErr(err);
    }
  }

  // --- 1. Counter Billing (#pos) ---
  function addToCart(variant) {
    if (!variant) return;
    const prod = productById(variant.product_id);
    if (!prod) return;
    if (prod.price === null || prod.price === undefined || prod.price === "") {
      ctx.say(`Set a retail price for "${prod.name}" before selling at the counter.`, true);
      return;
    }
    if (Number(variant.stock_qty) <= 0) {
      ctx.say(`"${prod.name} (${variant.size})" is sold out.`, true);
      return;
    }

    const existing = cart.find((c) => c.variant_id === variant.id);
    if (existing) {
      if (existing.qty + 1 > Number(variant.stock_qty)) {
        ctx.say(`Only ${variant.stock_qty} available for "${prod.name} (${variant.size})".`, true);
        return;
      }
      existing.qty += 1;
    } else {
      const chargePrice = prod.has_offer && prod.effective_price !== undefined ? Number(prod.effective_price) : Number(prod.price);
      cart.push({
        variant_id: variant.id,
        name: prod.name,
        size: variant.size,
        barcode: variant.barcode,
        original_unit_price: prod.has_offer ? round2(Number(prod.base_price ?? prod.price)) : round2(chargePrice),
        unit_price: round2(chargePrice),
        offer_name: prod.has_offer ? prod.offer_name || "" : "",
        moci_licence_no: prod.has_offer ? prod.moci_licence_no || "" : "",
        qty: 1,
        stock_qty: Number(variant.stock_qty),
      });
    }
    ctx.say("");
    renderCart();
  }

  function renderPosGrid() {
    const grid = $("#pos-prod-grid");
    if (!grid) return;
    const q = String($("#pos-search")?.value || "").trim().toLowerCase();
    const list = catalog.products.filter((p) => {
      if (!p.active) return false;
      if (!q) return true;
      const vars = catalog.variants.filter((v) => v.product_id === p.id);
      const matchVar = vars.some((v) => String(v.barcode || "").toLowerCase().includes(q) || String(v.sku || "").toLowerCase().includes(q));
      return p.name.toLowerCase().includes(q) || String(p.category || "").toLowerCase().includes(q) || matchVar;
    });

    if (!list.length) {
      grid.innerHTML = `<p class="admin-empty">${catalog.products.length ? "No dresses match this search." : "No dresses added yet. Add a dress and set opening stock in Inventory first."}</p>`;
      return;
    }

    grid.innerHTML = list
      .map((p) => {
        const vars = catalog.variants.filter((v) => v.product_id === p.id && v.active !== false);
        const hasOffer = Boolean(p.has_offer && p.effective_price !== undefined && Number(p.effective_price) < Number(p.base_price ?? p.price));
        const priceLabel = p.price !== null && p.price !== undefined && p.price !== ""
          ? hasOffer
            ? `<s style="opacity:0.55;margin-inline-end:0.35rem">${esc(money(p.base_price ?? p.price))}</s><strong>${esc(money(p.effective_price))}</strong>${p.offer_name ? `<br><small style="color:#8a5a00">${esc(p.offer_name)}${p.moci_licence_no ? ` · Lic ${esc(p.moci_licence_no)}` : ""}</small>` : ""}`
            : esc(money(p.price))
          : "Price not set";
        const sizeButtons = vars.length
          ? vars
              .map(
                (v) =>
                  `<button type="button" class="pos-size-btn" data-pos-add="${esc(v.id)}" ${Number(v.stock_qty) <= 0 || p.price === null || p.price === "" ? "disabled" : ""} title="Barcode ${esc(v.barcode)} · Stock ${Number(v.stock_qty)}">${esc(v.size)}${Number(v.stock_qty) > 0 ? ` <small>(${Number(v.stock_qty)})</small>` : ""}</button>`
              )
              .join("")
          : `<span class="admin-badge">No sizes</span>`;
        return `
          <div class="pos-prod-card">
            <div>
              <h3>${esc(p.name)}</h3>
              <p class="pos-prod-price" dir="ltr">${priceLabel}</p>
            </div>
            <div class="pos-size-row">${sizeButtons}</div>
          </div>`;
      })
      .join("");
  }

  function renderCart() {
    const linesEl = $("#pos-cart-lines");
    if (!linesEl) return;

    if (!cart.length) {
      linesEl.innerHTML = `<p class="admin-empty" style="padding:1rem 0;margin:0">Scan a barcode or tap a dress size to start a bill.</p>`;
    } else {
      linesEl.innerHTML = cart
        .map(
          (c, i) => `
          <div class="pos-cart-row">
            <div>
              <strong>${esc(c.name)}</strong> (${esc(c.size)})<br>
              <span style="color:var(--ink-muted);font-size:0.74rem" dir="ltr">${c.original_unit_price && c.original_unit_price > c.unit_price ? `<s>${money(c.original_unit_price)}</s> ` : ""}${money(c.unit_price)} each${c.moci_licence_no ? ` · Lic ${esc(c.moci_licence_no)}` : ""}</span>
            </div>
            <div class="pos-qty-ctrl">
              <button type="button" data-cart-dec="${i}" aria-label="Decrease quantity">&minus;</button>
              <span>${c.qty}</span>
              <button type="button" data-cart-inc="${i}" aria-label="Increase quantity">+</button>
            </div>
            <div style="text-align:end">
              <strong dir="ltr">${money(c.unit_price * c.qty)}</strong><br>
              <button type="button" class="btn-text" data-cart-rem="${i}" style="min-height:auto;font-size:0.7rem">Remove</button>
            </div>
          </div>`
        )
        .join("");
    }

    const subtotal = round2(cart.reduce((a, c) => a + c.unit_price * c.qty, 0));
    const discountRaw = Number($("#pos-discount")?.value || 0);
    const discount = Number.isFinite(discountRaw) && discountRaw >= 0 ? round2(discountRaw) : 0;
    const total = round2(Math.max(0, subtotal - discount));

    if ($("#pos-subtotal")) $("#pos-subtotal").textContent = money(subtotal);
    if ($("#pos-total")) $("#pos-total").textContent = money(total);

    const limitEl = $("#pos-discount-hint");
    if (limitEl) {
      if (isOwner()) {
        limitEl.textContent = "Owner: no discount limit (no tax applied).";
      } else {
        const pct = Number(activeProfile?.max_discount_pct ?? 0);
        const qar = Number(activeProfile?.max_discount_qar ?? 0);
        limitEl.textContent = `Cashier limit: up to ${pct}% / ${money(qar)} (no tax applied).`;
      }
    }

    const payBtn = $("#pos-complete-btn");
    if (payBtn) payBtn.disabled = !isOnline() || !cart.length || Boolean(pendingSaleTx);
  }

  function handleBarcodeScan(code) {
    const clean = String(code || "").trim().toLowerCase();
    if (!clean) return false;
    const match = catalog.variants.find(
      (v) => String(v.barcode || "").toLowerCase() === clean || String(v.sku || "").toLowerCase() === clean
    );
    if (!match) {
      ctx.say(`No item found for barcode "${code}".`, true);
      return false;
    }
    addToCart(match);
    return true;
  }

  // USB / Bluetooth HID keyboard-burst scanner support
  document.addEventListener("keydown", (e) => {
    if ($("#panel")?.hidden) return;
    const activeView = document.querySelector(".admin-view:not([hidden])")?.dataset.view;
    if (activeView !== "pos") return;
    const tag = document.activeElement?.tagName;
    const isOtherInput = (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && document.activeElement?.id !== "pos-search";
    if (isOtherInput) return;

    const now = Date.now();
    if (e.key === "Enter") {
      if (scannerBuf.length >= 4 && now - lastKeyTime < 120) {
        e.preventDefault();
        const code = scannerBuf;
        scannerBuf = "";
        if ($("#pos-search")) $("#pos-search").value = "";
        handleBarcodeScan(code);
      }
      scannerBuf = "";
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (now - lastKeyTime > 80) scannerBuf = "";
      scannerBuf += e.key;
      lastKeyTime = now;
      clearTimeout(scannerTimer);
      scannerTimer = setTimeout(() => { scannerBuf = ""; }, 200);
    }
  });

  async function executeCompleteSale(tx) {
    const btn = $("#pos-complete-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Saving sale…";
    }
    try {
      const receipt = await store.completeSale(tx);
      clearTxRecovery();
      cart = [];
      cartIdempotencyKey = crypto.randomUUID();
      if ($("#pos-discount")) $("#pos-discount").value = "0.00";
      if ($("#pos-cust-name")) $("#pos-cust-name").value = "";
      if ($("#pos-cust-phone")) $("#pos-cust-phone").value = "";
      if ($("#pos-pay-note")) $("#pos-pay-note").value = "";
      ctx.say(receipt.duplicate ? `Recovered saved receipt ${receipt.receipt_no}.` : `Sale saved — Receipt ${receipt.receipt_no}.`);
      await loadAllPosData();
      ctx.refreshStore();
      openReceiptModal(receipt);
    } catch (err) {
      const msg = String(err?.message || err);
      const isNet = !isOnline() || /failed to fetch|networkerror|timeout|load failed/i.test(msg);
      if (isNet) {
        showTxRecovery(tx, "Connection lost while saving sale. Do NOT re-ring — reconnect and tap Retry / Check status.");
      } else {
        clearTxRecovery();
        ctx.say(msg, true);
      }
    } finally {
      if (btn) {
        btn.textContent = "Complete Sale";
        btn.disabled = !isOnline() || !cart.length || Boolean(pendingSaleTx);
      }
    }
  }

  // --- Receipt Modal (80mm / A4, EN / AR / Bilingual) ---
  function renderReceiptPreview() {
    if (!currentReceiptSale) return;
    const format = $("#rc-format")?.value || "80mm";
    const lang = $("#rc-lang")?.value || "bilingual";
    $("#rc-preview").innerHTML = window.POS_PRINT.buildReceiptHtml(currentReceiptSale, {
      format,
      lang,
      returns: currentReceiptSale.returns || [],
    });
  }

  function openReceiptModal(sale) {
    currentReceiptSale = sale;
    renderReceiptPreview();
    $("#receipt-dlg")?.showModal();
  }

  // --- 2. Receipts, Returns, Exchanges & Cancellations (#receipts) ---
  function renderReceiptsTable() {
    const el = $("#receipts-table");
    if (!el) return;
    const q = String($("#receipts-search")?.value || "").trim().toLowerCase();
    const list = salesList.filter((s) => {
      if (!q) return true;
      const itemText = (s.items || []).map((i) => `${i.product_name_snapshot || i.name} ${i.barcode_snapshot || i.barcode}`).join(" ");
      return `${s.receipt_no} ${s.customer_name} ${s.customer_phone} ${itemText}`.toLowerCase().includes(q);
    });

    if (!list.length) {
      el.innerHTML = `<tbody><tr><td class="admin-empty">${salesList.length ? "No receipts match this search." : "No counter sales yet."}</td></tr></tbody>`;
      return;
    }

    el.innerHTML =
      `<thead><tr><th>Receipt</th><th>Date</th><th>Payment</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((s) => {
          const canReturn = s.status !== "cancelled" && s.status !== "returned";
          const canCancel = isOwner() && s.status === "completed";
          return `<tr>
            <td><strong dir="ltr">${esc(s.receipt_no)}</strong>${s.customer_name ? `<br><small>${esc(s.customer_name)}</small>` : ""}</td>
            <td dir="ltr">${esc(window.POS_PRINT.formatDate(s.created_at))}</td>
            <td style="text-transform:uppercase;font-size:0.74rem">${esc(s.payment_method)}</td>
            <td dir="ltr"><strong>${money(s.total)}</strong></td>
            <td><span class="admin-badge ${s.status === "cancelled" ? "is-sold-out" : s.status === "completed" ? "is-shown" : ""}">${esc(s.status.replace("_", " "))}</span></td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-rc-view="${esc(s.id)}">Reprint</button>
              ${canReturn ? `<button type="button" class="btn-outline" data-rc-ret="${esc(s.id)}">Return / Exchange</button>` : ""}
              ${canCancel ? `<button type="button" class="btn-outline" data-rc-cancel="${esc(s.id)}">Cancel</button>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function openReturnModal(sale) {
    currentReturnSale = sale;
    returnIdempotencyKey = crypto.randomUUID();
    $("#ret-heading").textContent = `Return / Exchange — ${sale.receipt_no}`;
    $("#ret-lines").innerHTML = (sale.items || [])
      .map((it) => {
        const sold = Number(it.qty);
        const already = Number(it.returned_qty || 0);
        const max = Math.max(0, sold - already);
        return `<tr>
          <td><strong>${esc(it.product_name_snapshot || it.name)}</strong> (${esc(it.size_snapshot || it.size)})<br><small dir="ltr">${money(it.unit_price)}</small></td>
          <td>${sold} / ${already} returned</td>
          <td><input type="number" min="0" max="${max}" value="0" data-ret-item="${esc(it.id)}" ${max === 0 ? "disabled" : ""} style="width:70px;min-height:36px;padding:0.25rem 0.45rem;border:1px solid var(--line-strong)"></td>
          <td><select data-ret-cond="${esc(it.id)}" ${max === 0 ? "disabled" : ""} style="min-height:36px;padding:0.25rem 0.45rem;border:1px solid var(--line-strong)">
            <option value="resellable">Resellable (back to stock)</option>
            <option value="damaged">Damaged (not for resale)</option>
          </select></td>
        </tr>`;
      })
      .join("");

    // Optional exchange dropdown
    const exSelect = $("#ret-exchange-var");
    if (exSelect) {
      const opts = catalog.variants
        .filter((v) => v.active !== false && Number(v.stock_qty) > 0)
        .map((v) => {
          const p = productById(v.product_id);
          return `<option value="${esc(v.id)}">${esc(p?.name || "Dress")} (${esc(v.size)}) — ${money(p?.price || 0)} · Stock ${v.stock_qty}</option>`;
        });
      exSelect.innerHTML = `<option value="">None (refund only)</option>` + opts.join("");
    }
    $("#ret-reason").value = "";
    $("#return-dlg")?.showModal();
  }

  // --- 3. Inventory & Stock Movement Log (#inventory, Owner-only) ---
  async function renderInventory() {
    const tbl = $("#inv-table");
    const movTbl = $("#mov-table");
    if (!tbl || !movTbl) return;

    const q = String($("#inv-search")?.value || "").trim().toLowerCase();
    const rows = catalog.variants.filter((v) => {
      if (!q) return true;
      const p = productById(v.product_id);
      return `${p?.name || ""} ${v.size} ${v.barcode} ${v.sku}`.toLowerCase().includes(q);
    });

    if (!rows.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${catalog.variants.length ? "No variants match search." : "Add a dress first to generate size variants & barcodes."}</td></tr></tbody>`;
    } else {
      tbl.innerHTML =
        `<thead><tr><th>Dress</th><th>Size</th><th>Barcode</th><th>On Hand</th><th>Damaged</th><th>Cost (QAR)</th><th>Retail (QAR)</th><th>Action</th></tr></thead><tbody>` +
        rows
          .map((v) => {
            const p = productById(v.product_id);
            return `<tr>
              <td><strong>${esc(p?.name || "—")}</strong></td>
              <td>${esc(v.size)}</td>
              <td><code dir="ltr">${esc(v.barcode)}</code></td>
              <td><strong>${Number(v.stock_qty)}</strong></td>
              <td>${Number(v.damaged_qty || 0)}</td>
              <td dir="ltr">${money(v.cost_price || 0)}</td>
              <td dir="ltr">${p?.price !== null && p?.price !== undefined && p?.price !== "" ? money(p.price) : "—"}</td>
              <td><button type="button" class="btn-outline" data-stk-adj="${esc(v.id)}" style="min-height:32px;padding:0.2rem 0.65rem;font-size:0.7rem">Adjust</button></td>
            </tr>`;
          })
          .join("") +
        `</tbody>`;
    }

    const moves = await store.listMovements();
    if (!moves.length) {
      movTbl.innerHTML = `<tbody><tr><td class="admin-empty">No stock movements logged yet.</td></tr></tbody>`;
    } else {
      movTbl.innerHTML =
        `<thead><tr><th>Time</th><th>Item</th><th>Type</th><th>Delta</th><th>After</th><th>Reason</th><th>User</th></tr></thead><tbody>` +
        moves
          .slice(0, 80)
          .map((m) => {
            const v = variantById(m.variant_id);
            const p = v ? productById(v.product_id) : null;
            const delta = Number(m.qty_delta);
            return `<tr>
              <td dir="ltr" style="white-space:nowrap">${esc(window.POS_PRINT.formatDate(m.created_at))}</td>
              <td>${esc(p?.name || "—")} ${v ? `(${esc(v.size)})` : ""}</td>
              <td><span class="admin-badge">${esc(m.movement_type.replaceAll("_", " "))}</span></td>
              <td dir="ltr"><strong>${delta > 0 ? `+${delta}` : delta}</strong></td>
              <td>${Number(m.stock_after)}</td>
              <td>${esc(m.reason)}</td>
              <td>${esc(m.created_by_name || "Owner")}</td>
            </tr>`;
          })
          .join("") +
        `</tbody>`;
    }
  }

  // --- 4. Barcode Labels (#labels, Owner-only) ---
  function renderLabels() {
    const tbl = $("#labels-table");
    if (!tbl) return;
    if (!catalog.variants.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No dress variants available yet.</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Dress</th><th>Size</th><th>Barcode Preview</th><th>Stock</th><th>Copies</th></tr></thead><tbody>` +
      catalog.variants
        .map((v) => {
          const p = productById(v.product_id);
          const copies = labelCopies[v.id] ?? 0;
          return `<tr>
            <td><strong>${esc(p?.name || "—")}</strong></td>
            <td>${esc(v.size)}</td>
            <td class="pos-barcode-cell">${window.CODE128.svg(v.barcode, { height: 28, moduleWidth: 1.2 })}</td>
            <td>${Number(v.stock_qty)}</td>
            <td><input type="number" min="0" max="100" value="${copies}" data-label-qty="${esc(v.id)}" style="width:74px;min-height:36px;padding:0.25rem 0.5rem;border:1px solid var(--line-strong)"></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  // --- 5. Expenses (#expenses, Owner-only) ---
  async function renderExpenses() {
    const tbl = $("#expenses-table");
    if (!tbl) return;
    if ($("#exp-date") && !$("#exp-date").value) $("#exp-date").value = store.qatarToday();
    const list = await store.listExpenses();
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No expenses recorded yet.</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Date</th><th>Category</th><th>Amount</th><th>Method</th><th>Notes</th><th>Receipt</th></tr></thead><tbody>` +
      list
        .map(
          (e) => `<tr>
            <td dir="ltr">${esc(e.business_date)}</td>
            <td><strong>${esc(e.category)}</strong></td>
            <td dir="ltr">${money(e.amount)}</td>
            <td style="text-transform:uppercase;font-size:0.74rem">${esc(e.payment_method)}</td>
            <td>${esc(e.notes || "—")}</td>
            <td>${e.receipt_path ? `<button type="button" class="btn-outline" data-exp-view="${esc(e.receipt_path)}" style="min-height:32px;padding:0.2rem 0.65rem;font-size:0.7rem">View</button>` : "—"}</td>
          </tr>`
        )
        .join("") +
      `</tbody>`;
  }

  // --- 6. Daily Cash Closing (#daily-cash, Owner-only) ---
  async function renderDailyCash() {
    const dateInput = $("#dc-date");
    if (!dateInput) return;
    if (!dateInput.value) dateInput.value = store.qatarToday();
    const rep = await store.getDailyReport(dateInput.value);
    const locked = rep.status === "locked";

    const badge = $("#dc-status-badge");
    if (badge) {
      badge.textContent = locked ? "Locked" : "Open";
      badge.className = `admin-badge${locked ? " is-sold-out" : " is-shown"}`;
    }
    if ($("#dc-opening")) {
      $("#dc-opening").value = Number(rep.opening_cash || 0).toFixed(2);
      $("#dc-opening").disabled = locked;
    }
    if ($("#dc-cash-sales")) $("#dc-cash-sales").textContent = money(rep.cash_sales);
    if ($("#dc-card-sales")) $("#dc-card-sales").textContent = money(rep.card_sales);
    if ($("#dc-cash-refunds")) $("#dc-cash-refunds").textContent = `-${money(rep.cash_refunds)}`;
    if ($("#dc-card-refunds")) $("#dc-card-refunds").textContent = `-${money(rep.card_refunds)}`;
    if ($("#dc-cash-exp")) $("#dc-cash-exp").textContent = `-${money(rep.cash_expenses)}`;
    if ($("#dc-card-exp")) $("#dc-card-exp").textContent = `-${money(rep.card_expenses)}`;

    const countedEl = $("#dc-counted");
    if (countedEl) {
      if (locked && rep.counted_cash !== null) countedEl.value = Number(rep.counted_cash).toFixed(2);
      countedEl.disabled = locked;
    }
    if ($("#dc-notes")) {
      $("#dc-notes").value = rep.notes || "";
      $("#dc-notes").disabled = locked;
    }
    if ($("#dc-lock-btn")) {
      $("#dc-lock-btn").disabled = locked || !isOnline();
      $("#dc-lock-btn").textContent = locked ? "Day Locked" : "Close & Lock Day";
    }

    const updateExpected = () => {
      const openVal = Number($("#dc-opening")?.value || 0);
      const expected = round2(openVal + rep.cash_sales - rep.cash_refunds - rep.cash_expenses);
      if ($("#dc-expected")) $("#dc-expected").textContent = money(expected);
      const countedVal = $("#dc-counted")?.value;
      const diffEl = $("#dc-diff");
      if (diffEl) {
        if (countedVal === "" || countedVal === null) {
          diffEl.textContent = "—";
          diffEl.className = "";
        } else {
          const diff = round2(Number(countedVal) - expected);
          diffEl.textContent = money(diff);
          diffEl.className = diff === 0 ? "pos-diff-pos" : "pos-diff-neg";
        }
      }
    };
    updateExpected();
    if ($("#dc-opening")) $("#dc-opening").oninput = updateExpected;
    if ($("#dc-counted")) $("#dc-counted").oninput = updateExpected;
  }

  // --- 7. Profit Report (#profit, Owner-only) ---
  async function renderProfit() {
    const today = store.qatarToday();
    if ($("#pf-from") && !$("#pf-from").value) $("#pf-from").value = `${today.slice(0, 7)}-01`;
    if ($("#pf-to") && !$("#pf-to").value) $("#pf-to").value = today;
    const rep = await store.getProfitReport($("#pf-from")?.value, $("#pf-to")?.value);
    if ($("#pr-gross")) $("#pr-gross").textContent = money(rep.grossSales);
    if ($("#pr-refunds")) $("#pr-refunds").textContent = money(rep.refunds);
    if ($("#pr-net-rev")) $("#pr-net-rev").textContent = money(rep.netRevenue);
    if ($("#pr-cogs")) $("#pr-cogs").textContent = money(rep.cogs);
    if ($("#pr-gross-profit")) $("#pr-gross-profit").textContent = money(rep.grossProfit);
    if ($("#pr-expenses")) $("#pr-expenses").textContent = money(rep.totalExpenses);
    if ($("#pr-net-profit")) $("#pr-net-profit").textContent = money(rep.netProfit);
    if ($("#pr-bills")) $("#pr-bills").textContent = String(rep.billCount);
  }

  // --- 8. Staff & Roles (#staff, Owner-only) ---
  async function renderStaff() {
    const tbl = $("#staff-table");
    if (!tbl) return;
    const list = await store.listStaff();
    tbl.innerHTML =
      `<thead><tr><th>User ID</th><th>Name</th><th>Role</th><th>View Costs</th><th>Max %</th><th>Max QAR</th><th>Status</th><th>Action</th></tr></thead><tbody>` +
      list
        .map(
          (s, i) => `<tr>
            <td><code style="font-size:0.7rem">${esc(s.user_id)}</code></td>
            <td><strong>${esc(s.display_name || "—")}</strong></td>
            <td><span class="admin-badge ${s.role === "owner" ? "is-shown" : ""}">${esc(s.role)}</span></td>
            <td><span class="admin-badge ${s.role === "owner" || s.can_view_costs ? "is-shown" : ""}">${s.role === "owner" || s.can_view_costs ? "Yes" : "No"}</span></td>
            <td>${Number(s.max_discount_pct || 0)}%</td>
            <td dir="ltr">${money(s.max_discount_qar || 0)}</td>
            <td>${s.active !== false ? "Active" : "Disabled"}</td>
            <td><button type="button" class="btn-outline" data-staff-edit="${i}" style="min-height:32px;padding:0.2rem 0.65rem;font-size:0.7rem">Edit</button></td>
          </tr>`
        )
        .join("") +
      `</tbody>`;
    tbl._rows = list;
  }

  // --- Event Binding ---
  function bindEvents() {
    window.addEventListener("online", syncOnlineState);
    window.addEventListener("offline", syncOnlineState);

    $("#tx-retry-btn")?.addEventListener("click", () => {
      if (pendingSaleTx) executeCompleteSale(pendingSaleTx);
    });
    $("#tx-discard-btn")?.addEventListener("click", () => {
      clearTxRecovery();
      cartIdempotencyKey = crypto.randomUUID();
      renderCart();
    });

    $("#pos-search")?.addEventListener("input", renderPosGrid);
    $("#pos-search")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const code = e.target.value.trim();
        if (handleBarcodeScan(code)) e.target.value = "";
      }
    });

    $("#pos-prod-grid")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pos-add]");
      if (btn) addToCart(variantById(btn.dataset.posAdd));
    });

    $("#pos-cart-lines")?.addEventListener("click", (e) => {
      const dec = e.target.closest("[data-cart-dec]");
      const inc = e.target.closest("[data-cart-inc]");
      const rem = e.target.closest("[data-cart-rem]");
      if (dec) {
        const i = Number(dec.dataset.cartDec);
        if (cart[i].qty <= 1) cart.splice(i, 1);
        else cart[i].qty -= 1;
        renderCart();
      } else if (inc) {
        const i = Number(inc.dataset.cartInc);
        if (cart[i].qty + 1 <= cart[i].stock_qty) cart[i].qty += 1;
        else ctx.say(`Only ${cart[i].stock_qty} available.`, true);
        renderCart();
      } else if (rem) {
        cart.splice(Number(rem.dataset.cartRem), 1);
        renderCart();
      }
    });

    $("#pos-discount")?.addEventListener("input", renderCart);

    $("#pos-pay-toggle")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pay]");
      if (!btn) return;
      payMethod = btn.dataset.pay === "card" ? "card" : "cash";
      $("#pos-pay-toggle").querySelectorAll("[data-pay]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      if ($("#pos-card-note-wrap")) $("#pos-card-note-wrap").hidden = payMethod !== "card";
    });

    $("#pos-complete-btn")?.addEventListener("click", () => {
      if (!cart.length || !isOnline()) return;
      const tx = {
        idempotency_key: cartIdempotencyKey,
        items: cart.map((c) => ({ variant_id: c.variant_id, qty: c.qty })),
        discount_amount: Number($("#pos-discount")?.value || 0),
        payment_method: payMethod,
        payment_note: $("#pos-pay-note")?.value || "",
        customer_name: $("#pos-cust-name")?.value || "",
        customer_phone: $("#pos-cust-phone")?.value || "",
      };
      executeCompleteSale(tx);
    });

    // Receipt modal
    $("#rc-format")?.addEventListener("change", renderReceiptPreview);
    $("#rc-lang")?.addEventListener("change", renderReceiptPreview);
    $("#rc-print-btn")?.addEventListener("click", () => {
      if (!currentReceiptSale) return;
      window.POS_PRINT.printReceipt(currentReceiptSale, {
        format: $("#rc-format")?.value || "80mm",
        lang: $("#rc-lang")?.value || "bilingual",
        returns: currentReceiptSale.returns || [],
      });
    });
    $("#rc-close-btn")?.addEventListener("click", () => $("#receipt-dlg")?.close());

    // Receipts & Returns
    $("#receipts-search")?.addEventListener("input", renderReceiptsTable);
    $("#receipts-table")?.addEventListener("click", async (e) => {
      const viewBtn = e.target.closest("[data-rc-view]");
      const retBtn = e.target.closest("[data-rc-ret]");
      const cancelBtn = e.target.closest("[data-rc-cancel]");

      if (viewBtn) {
        const s = salesList.find((x) => x.id === viewBtn.dataset.rcView);
        if (s) openReceiptModal(s);
      } else if (retBtn) {
        const s = salesList.find((x) => x.id === retBtn.dataset.rcRet);
        if (s) openReturnModal(s);
      } else if (cancelBtn) {
        const s = salesList.find((x) => x.id === cancelBtn.dataset.rcCancel);
        if (!s) return;
        const reason = window.prompt(`Reason for cancelling ${s.receipt_no} (bill is never deleted):`);
        if (!reason || !reason.trim()) return;
        try {
          await store.cancelSale({ sale_id: s.id, reason: reason.trim() });
          ctx.say(`Receipt ${s.receipt_no} cancelled and stock restored.`);
          await loadAllPosData();
          ctx.refreshStore();
        } catch (err) {
          showErr(err);
        }
      }
    });

    $("#ret-close-btn")?.addEventListener("click", () => $("#return-dlg")?.close());
    $("#return-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!currentReturnSale || !isOnline()) return;
      const reason = $("#ret-reason").value.trim();
      const refundMethod = $("#ret-method").value;
      const items = [];
      document.querySelectorAll("[data-ret-item]").forEach((inp) => {
        const qty = parseInt(inp.value || "0", 10);
        if (qty > 0) {
          const cond = document.querySelector(`[data-ret-cond="${inp.dataset.retItem}"]`)?.value || "resellable";
          items.push({ sale_item_id: inp.dataset.retItem, qty, condition: cond });
        }
      });
      if (!items.length) {
        ctx.say("Enter a return quantity of at least 1.", true);
        return;
      }
      const exVar = $("#ret-exchange-var")?.value || "";
      try {
        if (exVar) {
          const res = await store.processExchange({
            return_idempotency_key: returnIdempotencyKey,
            sale_idempotency_key: crypto.randomUUID(),
            original_sale_id: currentReturnSale.id,
            return_items: items,
            new_items: [{ variant_id: exVar, qty: 1 }],
            discount_amount: 0,
            payment_method: refundMethod,
            reason,
          });
          ctx.say(`Exchange completed (${res.return.return_no} / ${res.sale.receipt_no}) · Net: ${money(res.net_difference)}.`);
        } else {
          const res = await store.processReturn({
            idempotency_key: returnIdempotencyKey,
            sale_id: currentReturnSale.id,
            items,
            refund_method: refundMethod,
            reason,
          });
          ctx.say(`Return ${res.return_no} processed · Refund: ${money(res.refund_amount)}.`);
        }
        $("#return-dlg")?.close();
        await loadAllPosData();
        ctx.refreshStore();
      } catch (err) {
        showErr(err);
      }
    });

    // Inventory & Stock Adjustments
    $("#inv-search")?.addEventListener("input", renderInventory);
    $("#inv-table")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-stk-adj]");
      if (!btn) return;
      const v = variantById(btn.dataset.stkAdj);
      if (!v) return;
      const p = productById(v.product_id);
      $("#stk-variant-id").value = v.id;
      $("#stk-heading").textContent = `${p?.name || "Dress"} — Size ${v.size}`;
      $("#stk-current").textContent = `Current stock: ${v.stock_qty} · Barcode: ${v.barcode}`;
      $("#stk-qty").value = "0";
      $("#stk-cost").value = Number(v.cost_price || 0).toFixed(2);
      $("#stk-reason").value = "";
      $("#stock-dlg")?.showModal();
    });

    $("#stk-close-btn")?.addEventListener("click", () => $("#stock-dlg")?.close());
    $("#stock-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return;
      try {
        await store.adjustStock({
          variant_id: $("#stk-variant-id").value,
          movement_type: $("#stk-type").value,
          qty_delta: $("#stk-qty").value,
          reason: $("#stk-reason").value.trim(),
          cost_price: $("#stk-cost").value,
        });
        $("#stock-dlg")?.close();
        ctx.say("Stock updated and logged.");
        await loadAllPosData();
        ctx.refreshStore();
      } catch (err) {
        showErr(err);
      }
    });

    // Labels
    $("#labels-table")?.addEventListener("input", (e) => {
      const vid = e.target.dataset.labelQty;
      if (vid) labelCopies[vid] = Math.max(0, Math.min(100, parseInt(e.target.value || "0", 10)));
    });
    $("#labels-match-stock")?.addEventListener("click", () => {
      catalog.variants.forEach((v) => { labelCopies[v.id] = Math.max(0, Number(v.stock_qty)); });
      renderLabels();
    });
    $("#labels-print-btn")?.addEventListener("click", () => {
      const selected = catalog.variants
        .map((v) => {
          const p = productById(v.product_id);
          return { name: p?.name || "Dress", size: v.size, barcode: v.barcode, price: p?.price, copies: labelCopies[v.id] || 0 };
        })
        .filter((l) => l.copies > 0);
      if (!selected.length) {
        ctx.say("Enter at least 1 label copy to print.", true);
        return;
      }
      window.POS_PRINT.printLabels(selected, { format: $("#labels-format")?.value || "thermal-40x30" });
    });

    // Expenses
    $("#expense-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return;
      const f = e.target;
      try {
        await store.addExpense({
          business_date: f.elements.business_date.value,
          category: f.elements.category.value,
          amount: f.elements.amount.value,
          payment_method: f.elements.payment_method.value,
          notes: f.elements.notes.value,
          receipt_file: f.elements.receipt.files?.[0] || null,
        });
        f.reset();
        $("#exp-date").value = store.qatarToday();
        ctx.say("Expense recorded.");
        await renderExpenses();
        await renderDailyCash();
        await renderProfit();
      } catch (err) {
        showErr(err);
      }
    });

    $("#expenses-table")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-exp-view]");
      if (!btn) return;
      try {
        const url = await store.getReceiptSignedUrl(btn.dataset.expView);
        if (url) window.open(url, "_blank", "noopener,noreferrer");
      } catch (err) {
        showErr(err);
      }
    });

    // Daily Cash
    $("#dc-date")?.addEventListener("change", renderDailyCash);
    $("#dc-lock-btn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (btn.textContent === "Close & Lock Day") {
        btn.textContent = "Confirm lock day";
        return;
      }
      try {
        const res = await store.closeDay({
          business_date: $("#dc-date").value,
          opening_cash: $("#dc-opening").value,
          counted_cash: $("#dc-counted").value,
          notes: $("#dc-notes").value,
        });
        ctx.say(`Day ${res.business_date} locked · Expected ${money(res.expected_cash)} · Diff ${money(res.difference)}.`);
        await renderDailyCash();
      } catch (err) {
        btn.textContent = "Close & Lock Day";
        showErr(err);
      }
    });

    // Profit
    $("#profit-run-btn")?.addEventListener("click", renderProfit);

    // Staff
    $("#staff-table")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-staff-edit]");
      if (!btn) return;
      const s = $("#staff-table")._rows?.[Number(btn.dataset.staffEdit)];
      if (!s) return;
      const f = $("#staff-form");
      f.elements.user_id.value = s.user_id;
      f.elements.display_name.value = s.display_name;
      f.elements.role.value = s.role;
      if (f.elements.can_view_costs) f.elements.can_view_costs.checked = s.role === "owner" || Boolean(s.can_view_costs);
      f.elements.max_discount_pct.value = s.max_discount_pct;
      f.elements.max_discount_qar.value = s.max_discount_qar;
      f.elements.active.checked = s.active !== false;
      f.elements.display_name.focus();
    });

    $("#staff-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveStaffProfile({
          user_id: f.elements.user_id.value.trim(),
          display_name: f.elements.display_name.value.trim(),
          role: f.elements.role.value,
          can_view_costs: Boolean(f.elements.can_view_costs?.checked),
          max_discount_pct: f.elements.max_discount_pct.value,
          max_discount_qar: f.elements.max_discount_qar.value,
          active: f.elements.active.checked,
        });
        f.reset();
        ctx.say("Staff role & discount limit saved.");
        await renderStaff();
      } catch (err) {
        showErr(err);
      }
    });
  }

  window.POS_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.POS_STORE.create(ctx);
      bindEvents();
      return {
        refresh: loadAllPosData,
        store,
        ensureProductVariants: (p) => store.ensureVariantsForProduct(p),
        transitionWebOrder: (id, status) => store.transitionWebOrder(id, status),
      };
    },
  };
})();
