/* Purchases & Production UI Controller
   Views: #suppliers, #materials, #purchases, #production, #production-costs
   Strictly hides cost/supplier/purchase/margin fields when !store.canViewCosts(). */
(() => {
  const money = (v) => (window.POS_PRINT ? window.POS_PRINT.money(v) : `QAR ${Number(v || 0).toFixed(2)}`);
  const unitCostFmt = (v) => `QAR ${Number(v || 0).toFixed(4)}`;
  const fmtQty = (v) => Number(v || 0).toFixed(3).replace(/\.?0+$/, "") || "0";
  const fmtDate = (iso) => (window.POS_PRINT ? window.POS_PRINT.formatDate(iso) : String(iso || ""));

  let ctx = null;
  let store = null;
  let data = { materials: [], materialMovements: [], products: [], variants: [], orders: [], suppliers: [], purchases: [], costSnapshots: [] };
  let matFilter = "";
  let prodFilter = "";
  let activeOrderId = "";
  let poIdempotencyKey = "";
  let payIdempotencyKey = "";
  let logIdempotencyKey = "";
  let batchIdempotencyKey = "";

  const isOnline = () => navigator.onLine !== false;
  const showErr = (err) => ctx?.say(err?.message || String(err || "Action failed."), true);

  function syncBadges() {
    const lowBadge = $("#nav-mat-low-count");
    if (lowBadge) {
      const lowCount = data.materials.filter((m) => m.low_stock && m.active !== false).length;
      lowBadge.textContent = String(lowCount);
      lowBadge.hidden = !store.canManageProduction() || lowCount === 0;
    }
  }

  // --- 1. Suppliers (#suppliers) ---
  function renderSuppliers() {
    const tbl = $("#pp-sup-table");
    if (!tbl || !store.canViewCosts()) return;
    const totalPurchased = data.suppliers.reduce((a, s) => a + Number(s.total_purchased || 0), 0);
    const totalPaid = data.suppliers.reduce((a, s) => a + Number(s.total_paid || 0), 0);
    const totalOwed = data.suppliers.reduce((a, s) => a + Number(s.amount_owed || 0), 0);
    if ($("#pp-sup-stat-count")) $("#pp-sup-stat-count").textContent = String(data.suppliers.filter((s) => s.active !== false).length);
    if ($("#pp-sup-stat-bought")) $("#pp-sup-stat-bought").textContent = money(totalPurchased);
    if ($("#pp-sup-stat-paid")) $("#pp-sup-stat-paid").textContent = money(totalPaid);
    if ($("#pp-sup-stat-owed")) $("#pp-sup-stat-owed").textContent = money(totalOwed);

    const q = String($("#pp-sup-search")?.value || "").trim().toLowerCase();
    const list = data.suppliers.filter((s) => !q || `${s.name} ${s.contact_name} ${s.phone} ${s.email}`.toLowerCase().includes(q));
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${data.suppliers.length ? "No suppliers match this search." : "No suppliers yet. Click \"+ Add Supplier\" to get started."}</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Supplier</th><th>Contact</th><th>POs</th><th>Purchased</th><th>Paid</th><th>Owed</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map(
          (s) => `<tr>
            <td><strong>${esc(s.name)}</strong>${s.address ? `<br><small style="color:var(--ink-muted)">${esc(s.address)}</small>` : ""}</td>
            <td>${esc(s.contact_name || "—")}${s.phone ? `<br><span dir="ltr" class="admin-nowrap">${esc(s.phone)}</span>` : ""}</td>
            <td class="admin-nowrap">${s.po_count}</td>
            <td dir="ltr" class="admin-nowrap">${money(s.total_purchased)}</td>
            <td dir="ltr" class="admin-nowrap">${money(s.total_paid)}</td>
            <td dir="ltr" class="admin-nowrap"><strong class="${s.amount_owed > 0 ? "pp-owed" : ""}">${money(s.amount_owed)}</strong></td>
            <td><div class="admin-row-actions admin-row-actions--compact">
              <button type="button" class="btn-outline" data-sup-pay="${esc(s.id)}">Pay</button>
              <button type="button" class="btn-outline" data-sup-edit="${esc(s.id)}">Edit</button>
            </div></td>
          </tr>`
        )
        .join("") +
      `</tbody>`;
  }

  function openSupplierModal(sup = null) {
    const f = $("#pp-sup-form");
    if (!f) return;
    f.reset();
    $("#pp-sup-dlg-title").textContent = sup ? `Edit ${sup.name}` : "Add Supplier";
    f.elements.id.value = sup?.id || "";
    f.elements.name.value = sup?.name || "";
    f.elements.contact_name.value = sup?.contact_name || "";
    f.elements.phone.value = sup?.phone || "";
    f.elements.email.value = sup?.email || "";
    f.elements.address.value = sup?.address || "";
    f.elements.notes.value = sup?.notes || "";
    f.elements.active.checked = sup ? sup.active !== false : true;
    const hist = $("#pp-sup-history");
    if (hist) {
      hist.hidden = !sup;
      if (sup) {
        const body = $("#pp-sup-history-body");
        if (body) {
          body.innerHTML = sup.purchases?.length
            ? sup.purchases.map((po) => `<tr><td class="admin-nowrap">${esc(po.po_no)}</td><td class="admin-nowrap">${esc(po.business_date)}</td><td dir="ltr" class="admin-nowrap">${money(po.total)}</td><td><span class="admin-badge">${esc(po.status)}</span></td></tr>`).join("")
            : `<tr><td colspan="4" class="admin-empty">No purchases yet.</td></tr>`;
        }
      }
    }
    $("#pp-sup-dlg")?.showModal();
  }

  function openPaymentModal({ supplier_id, purchase_id = "", maxOwed = null }) {
    const f = $("#pp-pay-form");
    if (!f) return;
    f.reset();
    payIdempotencyKey = crypto.randomUUID();
    const sup = data.suppliers.find((s) => s.id === supplier_id);
    f.elements.supplier_id.value = supplier_id;
    f.elements.purchase_id.value = purchase_id;
    f.elements.business_date.value = store.qatarToday();
    if (maxOwed !== null && maxOwed > 0) f.elements.amount.value = Number(maxOwed).toFixed(2);
    $("#pp-pay-sub").textContent = purchase_id
      ? `Paying against PO balance owed (${money(maxOwed || 0)}) — ${sup?.name || ""}`
      : `Recording payment to ${sup?.name || "supplier"} (owed: ${money(sup?.amount_owed || 0)})`;
    $("#pp-pay-dlg")?.showModal();
  }

  // --- 2. Materials (#materials) ---
  function renderMaterials() {
    const showCosts = store.canViewCosts();
    const tbl = $("#pp-mat-table");
    if (!tbl) return;
    const list = data.materials.filter((m) => {
      if (matFilter === "low") return m.low_stock && m.active !== false;
      if (matFilter) return m.category === matFilter;
      return true;
    });
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${data.materials.length ? "No materials match this filter." : "No materials yet. Add cloth, crystals, or accessories."}</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Material</th><th>Category</th><th>Unit</th><th>Stock</th><th>Alert Level</th>${showCosts ? `<th>Avg Cost</th><th>Last Cost</th>` : ""}<th>Actions</th></tr></thead><tbody>` +
      list
        .map(
          (m) => `<tr>
            <td><strong>${esc(m.name)}</strong>${m.low_stock ? ` <span class="admin-badge is-sold-out">Low Stock</span>` : ""}${m.notes ? `<br><small style="color:var(--ink-muted)">${esc(m.notes)}</small>` : ""}</td>
            <td style="text-transform:capitalize" class="admin-nowrap">${esc(m.category)}</td>
            <td class="admin-nowrap">${esc(m.unit)}</td>
            <td class="admin-nowrap"><strong>${fmtQty(m.stock_qty)}</strong></td>
            <td class="admin-nowrap">${fmtQty(m.reorder_level)}</td>
            ${showCosts ? `<td dir="ltr" class="admin-nowrap">${unitCostFmt(m.avg_unit_cost)}</td><td dir="ltr" class="admin-nowrap">${unitCostFmt(m.last_unit_cost)}</td>` : ""}
            <td><div class="admin-row-actions admin-row-actions--compact">
              <button type="button" class="btn-outline" data-mat-stk="${esc(m.id)}">Adjust Stock</button>
              <button type="button" class="btn-outline" data-mat-edit="${esc(m.id)}">Edit</button>
            </div></td>
          </tr>`
        )
        .join("") +
      `</tbody>`;

    const mvTbl = $("#pp-mat-mov-table");
    if (mvTbl) {
      mvTbl.innerHTML = data.materialMovements.length
        ? `<thead><tr><th>Date</th><th>Material</th><th>Type</th><th>Delta</th><th>After</th><th>Reason</th><th>By</th></tr></thead><tbody>` +
          data.materialMovements
            .slice(0, 120)
            .map(
              (mv) => `<tr>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(mv.created_at))}</td>
                <td><strong>${esc(mv.material_name)}</strong></td>
                <td><span class="admin-badge">${esc(mv.movement_type)}</span></td>
                <td dir="ltr" class="admin-nowrap">${Number(mv.qty_delta) > 0 ? "+" : ""}${fmtQty(mv.qty_delta)} ${esc(mv.unit)}</td>
                <td dir="ltr" class="admin-nowrap">${fmtQty(mv.stock_after)} ${esc(mv.unit)}</td>
                <td style="min-width:220px">${esc(mv.reason)}</td>
                <td class="admin-nowrap">${esc(mv.created_by || "—")}</td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No material stock movements yet.</td></tr></tbody>`;
    }
  }

  function openMaterialModal(mat = null) {
    const f = $("#pp-mat-form");
    if (!f) return;
    f.reset();
    $("#pp-mat-dlg-title").textContent = mat ? `Edit ${mat.name}` : "Add Material";
    f.elements.id.value = mat?.id || "";
    f.elements.name.value = mat?.name || "";
    f.elements.category.value = mat?.category || "cloth";
    f.elements.unit.value = mat?.unit || "metre";
    f.elements.reorder_level.value = mat ? mat.reorder_level : "5";
    f.elements.notes.value = mat?.notes || "";
    $("#pp-mat-dlg")?.showModal();
  }

  function openMaterialStockModal(mat) {
    const f = $("#pp-mat-stk-form");
    if (!f || !mat) return;
    f.reset();
    f.elements.material_id.value = mat.id;
    $("#pp-ms-title").textContent = `Adjust ${mat.name}`;
    $("#pp-ms-current").textContent = `Current stock: ${fmtQty(mat.stock_qty)} ${mat.unit}`;
    const costWrap = $("#pp-ms-cost-wrap");
    if (costWrap) costWrap.hidden = !store.canViewCosts();
    $("#pp-mat-stk-dlg")?.showModal();
  }

  // --- 3. Purchases (#purchases) ---
  function renderPurchases() {
    const tbl = $("#pp-po-table");
    if (!tbl || !store.canViewCosts()) return;
    if (!data.purchases.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No purchases recorded yet. Click "+ New Purchase" to receive materials from a supplier.</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>PO / Date</th><th>Supplier</th><th>Items</th><th>Total</th><th>Paid / Owed</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      data.purchases
        .map((po) => {
          const itemsStr = po.items.map((i) => `${i.material_name_snapshot} (${fmtQty(i.qty)} ${i.unit_snapshot})`).join(", ");
          const payBadge = po.status === "cancelled" ? "cancelled" : po.owed <= 0 ? "Paid" : po.paid > 0 ? "Partial" : "Unpaid";
          return `<tr>
            <td class="admin-nowrap"><strong>${esc(po.po_no)}</strong><br><small style="color:var(--ink-muted)">${esc(po.business_date)}</small></td>
            <td>${esc(po.supplier_name)}</td>
            <td style="min-width:170px">${esc(itemsStr)}${po.cancel_reason ? `<br><small style="color:#7c2d2d">Cancelled: ${esc(po.cancel_reason)}</small>` : ""}</td>
            <td dir="ltr" class="admin-nowrap"><strong>${money(po.total)}</strong></td>
            <td dir="ltr" class="admin-nowrap">${money(po.paid)}<br><small class="${po.owed > 0 ? "pp-owed" : ""}">Owed: ${money(po.owed)}</small></td>
            <td><span class="admin-badge ${payBadge === "Paid" ? "is-shown" : payBadge === "Unpaid" ? "is-sold-out" : ""}">${esc(payBadge)}</span></td>
            <td><div class="admin-row-actions admin-row-actions--compact">
              ${po.invoice_path ? `<button type="button" class="btn-outline" data-po-inv="${esc(po.invoice_path)}">Invoice</button>` : ""}
              ${po.status !== "cancelled" && po.owed > 0 ? `<button type="button" class="btn-outline" data-po-pay="${esc(po.id)}">Pay</button>` : ""}
              ${po.status !== "cancelled" ? `<button type="button" class="btn-outline" data-po-cancel="${esc(po.id)}">Cancel</button>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function addPurchaseLineRow(container) {
    const opts = data.materials.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.unit)})</option>`).join("");
    const row = document.createElement("div");
    row.className = "pp-line-row";
    row.innerHTML = `
      <select class="pp-po-mat" required>${opts || `<option value="">Add a material first</option>`}</select>
      <input class="pp-po-qty" type="number" min="0.001" step="0.001" placeholder="Qty" required>
      <input class="pp-po-cost" type="number" min="0" step="0.0001" placeholder="Unit cost QAR" required>
      <button type="button" class="btn-outline pp-line-rm" aria-label="Remove line">&times;</button>`;
    container.appendChild(row);
    updatePoTotal();
  }

  function updatePoTotal() {
    let sum = 0;
    document.querySelectorAll("#pp-po-lines .pp-line-row").forEach((r) => {
      const q = Number(r.querySelector(".pp-po-qty")?.value || 0);
      const c = Number(r.querySelector(".pp-po-cost")?.value || 0);
      if (q > 0 && c >= 0) sum += Math.round((q * c + Number.EPSILON) * 100) / 100;
    });
    if ($("#pp-po-calc-total")) $("#pp-po-calc-total").textContent = money(sum);
  }

  function openPurchaseModal() {
    const f = $("#pp-po-form");
    if (!f) return;
    if (!data.suppliers.length) return showErr("Add a supplier first before recording a purchase.");
    if (!data.materials.length) return showErr("Add at least one material first before recording a purchase.");
    f.reset();
    poIdempotencyKey = crypto.randomUUID();
    f.elements.business_date.value = store.qatarToday();
    f.elements.supplier_id.innerHTML = data.suppliers.filter((s) => s.active !== false).map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    const lines = $("#pp-po-lines");
    lines.innerHTML = "";
    addPurchaseLineRow(lines);
    $("#pp-po-dlg")?.showModal();
  }

  // --- 4. Production Orders (#production) ---
  function renderProduction() {
    const tbl = $("#pp-prd-table");
    if (!tbl) return;
    const list = data.orders.filter((o) => !prodFilter || o.status === prodFilter);
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${data.orders.length ? "No production orders match this filter." : "No production orders yet. Click \"+ New Production Order\" to plan a batch."}</td></tr></tbody>`;
      return;
    }
    const today = store.qatarToday();
    tbl.innerHTML =
      `<thead><tr><th>Order</th><th>Dress Design</th><th>Progress</th><th>Worker</th><th>Due Date</th><th>Status</th><th>Action</th></tr></thead><tbody>` +
      list
        .map((o) => {
          const pct = o.planned_total > 0 ? Math.min(100, Math.round((o.completed_total / o.planned_total) * 100)) : 0;
          const overdue = o.due_date && o.due_date < today && !["completed", "cancelled"].includes(o.status);
          return `<tr>
            <td class="admin-nowrap"><strong>${esc(o.order_no)}</strong></td>
            <td><strong>${esc(o.product_name)}</strong><br><small style="color:var(--ink-muted)">${o.lines.map((l) => `${esc(l.size_snapshot)}: ${l.completed_qty}/${l.planned_qty}`).join(" · ")}</small></td>
            <td style="min-width:130px">
              <div class="pp-progress"><span style="width:${pct}%"></span></div>
              <small>${o.completed_total} / ${o.planned_total}${o.cancelled_total ? ` (${o.cancelled_total} cancelled)` : ""}</small>
            </td>
            <td>${esc(o.assigned_worker || "—")}</td>
            <td class="admin-nowrap">${o.due_date ? `<span class="${overdue ? "pp-owed" : ""}">${esc(o.due_date)}${overdue ? " · Late" : ""}</span>` : "—"}</td>
            <td><span class="admin-badge ${o.status === "completed" ? "is-shown" : o.status === "cancelled" ? "is-sold-out" : ""}">${esc(o.status)}</span></td>
            <td><button type="button" class="btn-outline" data-prd-open="${esc(o.id)}" style="min-height:34px;padding:0.25rem 0.7rem;font-size:0.7rem">Manage</button></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function syncPrdVariantInputs() {
    const pid = $("#pp-prd-product")?.value;
    const wrap = $("#pp-prd-sizes");
    if (!wrap) return;
    const vars = data.variants.filter((v) => v.product_id === pid && v.active !== false);
    if (!vars.length) {
      wrap.innerHTML = `<p class="admin-empty" style="padding:0.5rem 0">No sizes/variants found for this dress. Save the dress first to generate size variants.</p>`;
      return;
    }
    wrap.innerHTML = vars
      .map(
        (v) => `<div class="field"><label for="prd-var-${esc(v.id)}">Size ${esc(v.size)} (Current stock: ${v.stock_qty})</label><input id="prd-var-${esc(v.id)}" type="number" min="0" step="1" value="0" data-prd-var="${esc(v.id)}"></div>`
      )
      .join("");
  }

  function addPrdMatPlanRow(container) {
    const opts = data.materials.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${fmtQty(m.stock_qty)} ${esc(m.unit)} avail.)</option>`).join("");
    const row = document.createElement("div");
    row.className = "pp-line-row pp-line-row--2";
    row.innerHTML = `
      <select class="pp-pm-mat">${opts || `<option value="">No materials</option>`}</select>
      <input class="pp-pm-qty" type="number" min="0.001" step="0.001" placeholder="Planned qty">
      <button type="button" class="btn-outline pp-line-rm" aria-label="Remove material">&times;</button>`;
    container.appendChild(row);
  }

  function openNewProductionModal() {
    const f = $("#pp-prd-form");
    if (!f) return;
    if (!data.products.length) return showErr("Add a dress in Online Store → Add Dress first.");
    f.reset();
    $("#pp-prd-product").innerHTML = data.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    syncPrdVariantInputs();
    const matWrap = $("#pp-prd-mats");
    matWrap.innerHTML = "";
    if (data.materials.length) addPrdMatPlanRow(matWrap);
    const costWrap = $("#pp-prd-cost-wrap");
    if (costWrap) costWrap.hidden = !store.canViewCosts();
    $("#pp-prd-dlg")?.showModal();
  }

  function openProductionDetail(orderId) {
    const o = data.orders.find((x) => x.id === orderId);
    if (!o) return;
    activeOrderId = orderId;
    logIdempotencyKey = crypto.randomUUID();
    batchIdempotencyKey = crypto.randomUUID();
    const showCosts = store.canViewCosts();
    const finalized = ["completed", "cancelled"].includes(o.status);

    $("#pp-pd-title").textContent = `${o.order_no} — ${o.product_name}`;
    $("#pp-pd-meta").textContent = `Worker: ${o.assigned_worker || "Unassigned"} · Due: ${o.due_date || "—"} · Status: ${o.status} · ${o.completed_total}/${o.planned_total} completed${o.cancelled_total ? `, ${o.cancelled_total} cancelled` : ""}`;

    const stageSel = $("#pp-pd-stage");
    if (stageSel) {
      stageSel.value = finalized ? "planned" : o.status;
      stageSel.disabled = finalized;
    }
    if ($("#pp-pd-stage-btn")) $("#pp-pd-stage-btn").disabled = finalized;

    // Materials plan + shortage indicator
    const planBody = $("#pp-pd-plan-body");
    if (planBody) {
      planBody.innerHTML = o.plan.length
        ? o.plan.map((pm) => {
            const short = Number(pm.available_qty) < Number(pm.planned_qty) && !finalized;
            return `<tr><td>${esc(pm.material_name)}</td><td class="admin-nowrap">${fmtQty(pm.planned_qty)} ${esc(pm.unit)}</td><td class="admin-nowrap">${fmtQty(pm.available_qty)} ${esc(pm.unit)} ${short ? `<span class="admin-badge is-sold-out">Short</span>` : ""}</td></tr>`;
          }).join("")
        : `<tr><td colspan="3" class="admin-empty">No planned materials listed.</td></tr>`;
    }

    // Log materials used / wasted
    const logForm = $("#pp-pd-log-form");
    if (logForm) {
      logForm.hidden = finalized;
      const matSel = $("#pp-pd-log-mat");
      if (matSel) {
        matSel.innerHTML = data.materials.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${fmtQty(m.stock_qty)} ${esc(m.unit)} avail.)</option>`).join("");
      }
      logForm.reset();
    }

    // Material logs table
    const logsTbl = $("#pp-pd-logs-table");
    if (logsTbl) {
      logsTbl.innerHTML = o.logs.length
        ? `<thead><tr><th>Date</th><th>Material</th><th>Type</th><th>Qty</th>${showCosts ? `<th>Frozen Cost</th>` : ""}<th>Note</th></tr></thead><tbody>` +
          o.logs
            .map(
              (lg) => `<tr>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(lg.created_at))}</td>
                <td>${esc(lg.material_name)}</td>
                <td><span class="admin-badge ${lg.log_type === "waste" ? "is-sold-out" : lg.log_type === "return" ? "is-shown" : ""}">${esc(lg.log_type)}</span></td>
                <td class="admin-nowrap">${fmtQty(lg.qty)} ${esc(lg.unit)}</td>
                ${showCosts ? `<td dir="ltr" class="admin-nowrap">${money(lg.cost?.total_cost_snapshot || 0)}</td>` : ""}
                <td>${esc(lg.note || "—")}</td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No materials logged yet.</td></tr></tbody>`;
    }

    // Complete batch form (partial or full)
    const compForm = $("#pp-pd-comp-form");
    if (compForm) {
      compForm.hidden = finalized || o.remaining_total <= 0;
      const linesWrap = $("#pp-pd-comp-lines");
      if (linesWrap) {
        linesWrap.innerHTML = o.lines
          .map((l) => {
            const rem = l.planned_qty - l.completed_qty - l.cancelled_qty;
            return `<div class="field"><label for="comp-${esc(l.variant_id)}">Size ${esc(l.size_snapshot)} (Remaining: ${rem})</label><input id="comp-${esc(l.variant_id)}" type="number" min="0" max="${rem}" step="1" value="${rem}" data-comp-var="${esc(l.variant_id)}" ${rem <= 0 ? "disabled" : ""}></div>`;
          })
          .join("");
      }
      if ($("#pp-pd-comp-costs")) $("#pp-pd-comp-costs").hidden = !showCosts;
    }

    // Completed batches history
    const compsTbl = $("#pp-pd-comps-table");
    if (compsTbl) {
      compsTbl.innerHTML = o.completions.length
        ? `<thead><tr><th>Date</th><th>Sizes Added</th><th>Qty</th>${showCosts ? `<th>Unit Cost</th><th>Margin</th>` : ""}</tr></thead><tbody>` +
          o.completions
            .map(
              (c) => `<tr>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(c.created_at))}</td>
                <td>${c.items.map((i) => `${esc(i.size_snapshot)}: +${i.qty}`).join(" · ")}</td>
                <td class="admin-nowrap"><strong>+${c.total_qty}</strong></td>
                ${showCosts ? `<td dir="ltr" class="admin-nowrap">${money(c.snapshot?.total_unit_cost || 0)}</td><td dir="ltr" class="admin-nowrap">${money(c.snapshot?.margin_qar || 0)} (${Number(c.snapshot?.margin_pct || 0).toFixed(1)}%)</td>` : ""}
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No completed batches yet.</td></tr></tbody>`;
    }

    // Cancel section (owner & manager only; compute returnable unused 'use' quantities per material)
    const cancelWrap = $("#pp-pd-cancel-wrap");
    if (cancelWrap) {
      cancelWrap.hidden = finalized || !["owner", "manager"].includes(ctx.getRole());
      const retWrap = $("#pp-pd-ret-mats");
      if (retWrap) {
        const netByMat = new Map();
        for (const lg of o.logs) {
          const cur = netByMat.get(lg.material_id) || { name: lg.material_name, unit: lg.unit, net: 0 };
          if (lg.log_type === "use") cur.net = window.PP_STORE.round3(cur.net + Number(lg.qty));
          if (lg.log_type === "return") cur.net = window.PP_STORE.round3(cur.net - Number(lg.qty));
          netByMat.set(lg.material_id, cur);
        }
        const returnable = [...netByMat.entries()].filter(([, v]) => v.net > 0);
        retWrap.innerHTML = returnable.length
          ? `<p style="margin:0.35rem 0;font-size:0.74rem;color:var(--ink-muted)">Optional: return unused material to stock (wasted material cannot be returned).</p>` +
            returnable
              .map(([mid, info]) => `<div class="field"><label for="ret-${esc(mid)}">${esc(info.name)} (max ${fmtQty(info.net)} ${esc(info.unit)})</label><input id="ret-${esc(mid)}" type="number" min="0" max="${info.net}" step="0.001" value="0" data-ret-mat="${esc(mid)}"></div>`)
              .join("")
          : "";
      }
      if ($("#pp-pd-cancel-reason")) $("#pp-pd-cancel-reason").value = "";
    }

    if (!$("#pp-prd-detail-dlg")?.open) $("#pp-prd-detail-dlg")?.showModal();
  }

  // --- 5. Production Costs & Margins (#production-costs) ---
  function renderProductionCosts() {
    const tbl = $("#pp-costs-table");
    if (!tbl || !store.canViewCosts()) return;
    if (!data.costSnapshots.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No completed production batches yet. Cost snapshots lock automatically when a batch is completed.</td></tr></tbody>`;
      return;
    }
    const totalProduced = data.costSnapshots.reduce((a, s) => a + Number(s.batch_qty || 0), 0);
    const totalSell = data.costSnapshots.reduce((a, s) => a + Number(s.selling_price_snapshot || 0) * Number(s.batch_qty || 0), 0);
    const avgCost = data.costSnapshots.reduce((a, s) => a + Number(s.total_unit_cost || 0) * Number(s.batch_qty || 0), 0) / Math.max(1, totalProduced);
    const avgMargin = data.costSnapshots.reduce((a, s) => a + Number(s.margin_qar || 0) * Number(s.batch_qty || 0), 0) / Math.max(1, totalProduced);
    const avgMarginPct = totalSell > 0 ? ((avgMargin * totalProduced) / totalSell) * 100 : 0;
    if ($("#pp-cost-stat-units")) $("#pp-cost-stat-units").textContent = String(totalProduced);
    if ($("#pp-cost-stat-avg")) $("#pp-cost-stat-avg").textContent = money(avgCost);
    if ($("#pp-cost-stat-margin")) $("#pp-cost-stat-margin").textContent = money(avgMargin);
    if ($("#pp-cost-stat-pct")) $("#pp-cost-stat-pct").textContent = `${avgMarginPct.toFixed(1)}%`;

    tbl.innerHTML =
      `<thead><tr><th>Date</th><th>Order / Dress</th><th>Qty</th><th>Materials / pc</th><th>Labour / pc</th><th>Other / pc</th><th>Unit Cost</th><th>Sell / Margin</th></tr></thead><tbody>` +
      data.costSnapshots
        .map(
          (s) => `<tr>
            <td dir="ltr" class="admin-nowrap">${esc(fmtDate(s.created_at))}</td>
            <td><strong>${esc(s.product_name)}</strong><br><small style="color:var(--ink-muted)" class="admin-nowrap">${esc(s.order_no)}</small></td>
            <td class="admin-nowrap">${s.batch_qty}</td>
            <td dir="ltr" class="admin-nowrap">${money(s.unit_material_cost)}</td>
            <td dir="ltr" class="admin-nowrap">${money(s.unit_labour_cost)}</td>
            <td dir="ltr" class="admin-nowrap">${money(s.unit_other_cost)}</td>
            <td dir="ltr" class="admin-nowrap"><strong>${money(s.total_unit_cost)}</strong></td>
            <td dir="ltr" class="admin-nowrap">${money(s.selling_price_snapshot)}<br><small class="${Number(s.margin_qar) < 0 ? "pp-owed" : "pos-diff-pos"}"><strong>${money(s.margin_qar)} (${Number(s.margin_pct).toFixed(1)}%)</strong></small></td>
          </tr>`
        )
        .join("") +
      `</tbody>`;
  }

  async function refresh() {
    if (!store || !store.canManageProduction()) {
      const b = $("#nav-mat-low-count");
      if (b) b.hidden = true;
      return;
    }
    try {
      data = await store.loadAll();
      renderSuppliers();
      renderMaterials();
      renderPurchases();
      renderProduction();
      renderProductionCosts();
      syncBadges();
      if (activeOrderId && $("#pp-prd-detail-dlg")?.open) openProductionDetail(activeOrderId);
    } catch (err) {
      showErr(err);
    }
  }

  function bindEvents() {
    // Suppliers
    $("#pp-sup-search")?.addEventListener("input", renderSuppliers);
    $("#pp-add-sup-btn")?.addEventListener("click", () => openSupplierModal(null));
    $("#pp-sup-close")?.addEventListener("click", () => $("#pp-sup-dlg")?.close());
    $("#pp-pay-close")?.addEventListener("click", () => $("#pp-pay-dlg")?.close());
    $("#pp-sup-table")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-sup-edit]");
      const payBtn = e.target.closest("[data-sup-pay]");
      if (editBtn) openSupplierModal(data.suppliers.find((s) => s.id === editBtn.dataset.supEdit));
      else if (payBtn) openPaymentModal({ supplier_id: payBtn.dataset.supPay });
    });
    $("#pp-sup-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveSupplier({
          id: f.elements.id.value || null,
          name: f.elements.name.value,
          contact_name: f.elements.contact_name.value,
          phone: f.elements.phone.value,
          email: f.elements.email.value,
          address: f.elements.address.value,
          notes: f.elements.notes.value,
          active: f.elements.active.checked,
        });
        $("#pp-sup-dlg")?.close();
        ctx.say("Supplier saved.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#pp-pay-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return showErr("Offline — cannot record payment.");
      const f = e.target;
      try {
        await store.recordSupplierPayment({
          idempotency_key: payIdempotencyKey || crypto.randomUUID(),
          supplier_id: f.elements.supplier_id.value,
          purchase_id: f.elements.purchase_id.value || null,
          amount: f.elements.amount.value,
          payment_method: f.elements.payment_method.value,
          business_date: f.elements.business_date.value,
          note: f.elements.note.value,
        });
        payIdempotencyKey = "";
        $("#pp-pay-dlg")?.close();
        ctx.say("Supplier payment recorded.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Materials
    $("#pp-mat-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mat-filter]");
      if (!btn) return;
      matFilter = btn.dataset.matFilter || "";
      $("#pp-mat-filters").querySelectorAll("[data-mat-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderMaterials();
    });
    $("#pp-add-mat-btn")?.addEventListener("click", () => openMaterialModal(null));
    $("#pp-mat-close")?.addEventListener("click", () => $("#pp-mat-dlg")?.close());
    $("#pp-ms-close")?.addEventListener("click", () => $("#pp-mat-stk-dlg")?.close());
    $("#pp-mat-table")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-mat-edit]");
      const stkBtn = e.target.closest("[data-mat-stk]");
      if (editBtn) openMaterialModal(data.materials.find((m) => m.id === editBtn.dataset.matEdit));
      else if (stkBtn) openMaterialStockModal(data.materials.find((m) => m.id === stkBtn.dataset.matStk));
    });
    $("#pp-mat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveMaterial({
          id: f.elements.id.value || null,
          name: f.elements.name.value,
          category: f.elements.category.value,
          unit: f.elements.unit.value,
          reorder_level: f.elements.reorder_level.value,
          notes: f.elements.notes.value,
        });
        $("#pp-mat-dlg")?.close();
        ctx.say("Material saved.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#pp-mat-stk-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return showErr("Offline — cannot update material stock.");
      const f = e.target;
      try {
        await store.adjustMaterialStock({
          material_id: f.elements.material_id.value,
          movement_type: f.elements.movement_type.value,
          qty_delta: f.elements.qty_delta.value,
          reason: f.elements.reason.value,
          unit_cost: store.canViewCosts() ? f.elements.unit_cost.value : null,
        });
        $("#pp-mat-stk-dlg")?.close();
        ctx.say("Material stock updated.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Purchases
    $("#pp-add-po-btn")?.addEventListener("click", openPurchaseModal);
    $("#pp-po-close")?.addEventListener("click", () => $("#pp-po-dlg")?.close());
    $("#pp-po-add-line")?.addEventListener("click", () => addPurchaseLineRow($("#pp-po-lines")));
    $("#pp-po-lines")?.addEventListener("input", updatePoTotal);
    $("#pp-po-lines")?.addEventListener("click", (e) => {
      if (e.target.closest(".pp-line-rm")) {
        e.target.closest(".pp-line-row")?.remove();
        updatePoTotal();
      }
    });
    $("#pp-po-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return showErr("Offline — cannot save purchase.");
      const f = e.target;
      const items = [...document.querySelectorAll("#pp-po-lines .pp-line-row")]
        .map((r) => ({
          material_id: r.querySelector(".pp-po-mat")?.value,
          qty: r.querySelector(".pp-po-qty")?.value,
          unit_cost: r.querySelector(".pp-po-cost")?.value,
        }))
        .filter((x) => x.material_id && Number(x.qty) > 0);
      try {
        const res = await store.recordPurchase({
          idempotency_key: poIdempotencyKey || crypto.randomUUID(),
          supplier_id: f.elements.supplier_id.value,
          business_date: f.elements.business_date.value,
          items,
          initial_payment: f.elements.initial_payment.value || 0,
          payment_method: f.elements.payment_method.value,
          invoice_file: f.elements.invoice.files?.[0] || null,
          notes: f.elements.notes.value,
        });
        poIdempotencyKey = "";
        $("#pp-po-dlg")?.close();
        ctx.say(`Purchase ${res.po_no} recorded (${money(res.total)}).`);
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#pp-po-table")?.addEventListener("click", async (e) => {
      const invBtn = e.target.closest("[data-po-inv]");
      const payBtn = e.target.closest("[data-po-pay]");
      const cancelBtn = e.target.closest("[data-po-cancel]");
      if (invBtn) {
        try {
          const url = await store.getInvoiceSignedUrl(invBtn.dataset.poInv);
          if (url) window.open(url, "_blank", "noopener,noreferrer");
        } catch (err) { showErr(err); }
      } else if (payBtn) {
        const po = data.purchases.find((p) => p.id === payBtn.dataset.poPay);
        if (po) openPaymentModal({ supplier_id: po.supplier_id, purchase_id: po.id, maxOwed: po.owed });
      } else if (cancelBtn) {
        const po = data.purchases.find((p) => p.id === cancelBtn.dataset.poCancel);
        if (!po) return;
        const cf = $("#pp-po-cancel-form");
        cf.reset();
        cf.elements.purchase_id.value = po.id;
        $("#pp-po-cancel-sub").textContent = `Cancelling ${po.po_no} reverses stock received (only allowed if current stock covers received qty).`;
        $("#pp-po-cancel-dlg")?.showModal();
      }
    });
    $("#pp-po-cancel-close")?.addEventListener("click", () => $("#pp-po-cancel-dlg")?.close());
    $("#pp-po-cancel-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const res = await store.cancelPurchase({ purchase_id: f.elements.purchase_id.value, reason: f.elements.reason.value });
        $("#pp-po-cancel-dlg")?.close();
        ctx.say(`Purchase ${res.po_no} cancelled.`);
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Production
    $("#pp-prd-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-prd-filter]");
      if (!btn) return;
      prodFilter = btn.dataset.prdFilter || "";
      $("#pp-prd-filters").querySelectorAll("[data-prd-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderProduction();
    });
    $("#pp-add-prd-btn")?.addEventListener("click", openNewProductionModal);
    $("#pp-prd-close")?.addEventListener("click", () => $("#pp-prd-dlg")?.close());
    $("#pp-prd-product")?.addEventListener("change", syncPrdVariantInputs);
    $("#pp-prd-add-mat")?.addEventListener("click", () => addPrdMatPlanRow($("#pp-prd-mats")));
    $("#pp-prd-mats")?.addEventListener("click", (e) => {
      if (e.target.closest(".pp-line-rm")) e.target.closest(".pp-line-row")?.remove();
    });
    $("#pp-prd-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = [...document.querySelectorAll("[data-prd-var]")]
        .map((inp) => ({ variant_id: inp.dataset.prdVar, planned_qty: Number(inp.value || 0) }))
        .filter((x) => x.planned_qty > 0);
      const materials = [...document.querySelectorAll("#pp-prd-mats .pp-line-row")]
        .map((r) => ({ material_id: r.querySelector(".pp-pm-mat")?.value, planned_qty: Number(r.querySelector(".pp-pm-qty")?.value || 0) }))
        .filter((x) => x.material_id && x.planned_qty > 0);
      try {
        const res = await store.createProductionOrder({
          product_id: f.elements.product_id.value,
          lines,
          materials,
          assigned_worker: f.elements.assigned_worker.value,
          due_date: f.elements.due_date.value || null,
          notes: f.elements.notes.value,
          planned_labour_cost: store.canViewCosts() ? f.elements.planned_labour_cost?.value || 0 : 0,
          planned_other_cost: store.canViewCosts() ? f.elements.planned_other_cost?.value || 0 : 0,
        });
        $("#pp-prd-dlg")?.close();
        ctx.say(`Production order ${res.order_no} created.`);
        await refresh();
      } catch (err) { showErr(err); }
    });

    $("#pp-prd-table")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-prd-open]");
      if (btn) openProductionDetail(btn.dataset.prdOpen);
    });
    $("#pp-pd-close")?.addEventListener("click", () => {
      activeOrderId = "";
      $("#pp-prd-detail-dlg")?.close();
    });
    $("#pp-pd-stage-btn")?.addEventListener("click", async () => {
      if (!activeOrderId) return;
      try {
        const res = await store.updateProductionStage(activeOrderId, $("#pp-pd-stage").value);
        ctx.say(`Stage updated to ${res.status}.`);
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#pp-pd-log-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return showErr("Offline — cannot log material usage.");
      const f = e.target;
      try {
        await store.logProductionMaterials({
          idempotency_key: logIdempotencyKey || crypto.randomUUID(),
          order_id: activeOrderId,
          lines: [{
            material_id: f.elements.material_id.value,
            qty_used: f.elements.qty_used.value || 0,
            qty_wasted: f.elements.qty_wasted.value || 0,
            note: f.elements.note.value,
          }],
          reason: f.elements.note.value,
        });
        logIdempotencyKey = crypto.randomUUID();
        ctx.say("Materials used / wasted logged and cost frozen.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#pp-pd-comp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOnline()) return showErr("Offline — cannot complete production batch.");
      const f = e.target;
      const lines = [...document.querySelectorAll("[data-comp-var]")]
        .map((inp) => ({ variant_id: inp.dataset.compVar, qty: Number(inp.value || 0) }))
        .filter((x) => x.qty > 0);
      try {
        const res = await store.completeProductionBatch({
          idempotency_key: batchIdempotencyKey || crypto.randomUUID(),
          order_id: activeOrderId,
          lines,
          labour_cost: store.canViewCosts() ? f.elements.labour_cost?.value : null,
          other_cost: store.canViewCosts() ? f.elements.other_cost?.value : null,
          note: f.elements.note?.value || "",
        });
        batchIdempotencyKey = crypto.randomUUID();
        ctx.say(`Added +${res.batch_total} dress(es) to shared stock (${res.status}).`);
        await refresh();
        if (ctx.refreshStore) await ctx.refreshStore();
      } catch (err) { showErr(err); }
    });
    $("#pp-pd-cancel-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const reason = $("#pp-pd-cancel-reason")?.value?.trim();
      const return_items = [...document.querySelectorAll("[data-ret-mat]")]
        .map((inp) => ({ material_id: inp.dataset.retMat, qty: Number(inp.value || 0) }))
        .filter((x) => x.qty > 0);
      try {
        const res = await store.cancelProductionOrder({ order_id: activeOrderId, reason, return_items });
        ctx.say(`Order ${res.order_no} cancelled (${res.cancelled_qty} remaining qty cancelled).`);
        await refresh();
      } catch (err) { showErr(err); }
    });
  }

  window.PP_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.PP_STORE.create(ctx);
      bindEvents();
      return { refresh, store };
    },
  };
})();
