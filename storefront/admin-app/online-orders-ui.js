/* Online Orders & Admin-Editable Delivery Settings UI Controller */
(() => {
  const ST = () => window.ONLINE_ORDERS_STORE;
  const STATUS_OPTIONS = [
    ["new", "New"],
    ["confirmed", "Confirmed"],
    ["preparing", "Preparing"],
    ["ready_for_pickup", "Ready for pickup"],
    ["out_for_delivery", "Out for delivery"],
    ["delivered", "Delivered"],
    ["cancelled", "Cancelled"],
  ];

  const CHANNEL_LABEL = {
    web: "Web",
    whatsapp: "WhatsApp",
    manual: "Manual",
  };

  let ctx = null;
  let store = null;
  let orders = [];
  let settings = null;
  let statusFilter = "";
  let channelFilter = "";
  let searchText = "";
  let bound = false;

  const isOwner = () => ctx?.getRole?.() === "owner";

  function fmtQar(val) {
    const n = Number(val || 0);
    return `QAR ${Number.isInteger(n) ? n : n.toFixed(2)}`;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-GB", {
      timeZone: "Asia/Qatar",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function syncNavBadge() {
    const badge = $("#nav-online-orders-count");
    if (!badge) return;
    const count = orders.filter((o) => o.status === "new").length;
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  function renderSettingsForm() {
    const form = $("#oo-settings-form");
    if (!form) return;
    const s = settings || {
      cod_enabled: true,
      pickup_enabled: true,
      cod_fee_qar: 25,
      free_delivery_min_qar: null,
      pickup_hours_en: "Sat–Thu, 10:00 AM – 10:00 PM · Fri, 4:00 PM – 10:00 PM",
      pickup_hours_ar: "السبت–الخميس، 10:00 ص – 10:00 م · الجمعة، 4:00 م – 10:00 م",
      promo_bar_enabled: true,
      promo_bar_en: "Free pickup in Al Aziziya · Cash on Delivery across Qatar",
      promo_bar_ar: "استلام مجاني من العزيزية · الدفع عند الاستلام داخل قطر",
    };

    const setVal = (id, v) => {
      const el = $(id);
      if (!el) return;
      if (el.type === "checkbox") el.checked = Boolean(v);
      else el.value = v === null || v === undefined ? "" : String(v);
      el.disabled = !isOwner();
    };
    setVal("#oo-s-cod-on", s.cod_enabled);
    setVal("#oo-s-pickup-on", s.pickup_enabled);
    setVal("#oo-s-cod-fee", s.cod_fee_qar);
    setVal("#oo-s-free-min", s.free_delivery_min_qar);
    setVal("#oo-s-hours-en", s.pickup_hours_en);
    setVal("#oo-s-hours-ar", s.pickup_hours_ar);
    setVal("#oo-s-promo-on", s.promo_bar_enabled);
    setVal("#oo-s-promo-en", s.promo_bar_en);
    setVal("#oo-s-promo-ar", s.promo_bar_ar);
    const saveBtn = $("#oo-settings-save");
    if (saveBtn) saveBtn.hidden = !isOwner();
  }

  function renderOrders() {
    const root = $("#oo-list");
    if (!root) return;
    syncNavBadge();

    const q = searchText.trim().toLowerCase();
    const list = orders.filter((o) => {
      if (statusFilter && o.status !== statusFilter) return false;
      if (channelFilter && o.channel !== channelFilter) return false;
      if (q) {
        const hay = `${o.order_number} ${o.customer_name} ${o.customer_phone} ${o.area} ${o.zone_street_building} ${(o.items || []).map((i) => i.product_name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!list.length) {
      root.innerHTML = `<div class="admin-empty"><p>No matching online orders yet.</p></div>`;
      return;
    }

    root.innerHTML = list
      .map((o) => {
        const addrFull = [o.area, o.zone_street_building].filter(Boolean).join(" · ");
        const safeMap = ST().safeMapsUrl(o.map_url);
        const waDigits = ST().phoneDigits(o.customer_phone);
        const waText = encodeURIComponent(
          `Hello ${o.customer_name}, regarding your Thobe Al-Meeza order #${o.order_number} (${o.fulfillment_type === "pickup" ? "Store Pickup" : "Cash on Delivery"}).`
        );
        const waLink = waDigits ? `https://wa.me/${waDigits}?text=${waText}` : "";
        const itemsHtml = (o.items || [])
          .map(
            (i) =>
              `<div style="display:flex;justify-content:space-between;gap:0.75rem;font-size:0.84rem;padding:0.25rem 0;border-bottom:1px solid var(--line)">
                <span>${esc(i.product_name)} <strong>(${esc(i.size)})</strong> × ${esc(i.quantity)}</span>
                <span style="white-space:nowrap">${i.price_pending ? "Confirm price" : esc(fmtQar(i.line_total_qar))}</span>
              </div>`
          )
          .join("");

        const opts = STATUS_OPTIONS.map(
          ([val, lbl]) => `<option value="${val}"${o.status === val ? " selected" : ""}>${lbl}</option>`
        ).join("");

        return `<article class="admin-card" style="padding:1.1rem;margin-bottom:0.9rem" data-oo-id="${esc(o.id)}">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.75rem;margin-bottom:0.65rem">
            <div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem">
                <strong style="font-size:1rem" dir="ltr">${esc(o.order_number)}</strong>
                <span class="admin-badge${o.channel === "whatsapp" ? " is-shown" : ""}">${esc(CHANNEL_LABEL[o.channel] || o.channel)}</span>
                <span class="admin-badge">${o.fulfillment_type === "pickup" ? "Pickup (Free)" : "COD Delivery"}</span>
              </div>
              <p style="margin:0.25rem 0 0;font-size:0.84rem;color:var(--ink-muted)">
                ${esc(o.customer_name)} · <span dir="ltr">${esc(o.customer_phone)}</span> · ${esc(fmtDate(o.created_at))}
              </p>
            </div>
            <div style="display:flex;align-items:center;gap:0.5rem">
              <label class="sr-only" for="oo-st-${esc(o.id)}">Status</label>
              <select id="oo-st-${esc(o.id)}" class="admin-select" data-oo-status="${esc(o.id)}" style="min-height:36px">${opts}</select>
            </div>
          </div>

          ${
            o.fulfillment_type === "cod" && addrFull
              ? `<div style="margin:0.5rem 0;padding:0.6rem 0.8rem;background:var(--bg-soft,#f6f4ef);border-radius:8px;font-size:0.84rem;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem">
                  <span><strong>Address:</strong> ${esc(addrFull)}</span>
                  <div style="display:flex;flex-wrap:wrap;gap:0.4rem">
                    <button type="button" class="btn-outline" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.74rem" data-oo-copy="${esc(addrFull)}">Copy address</button>
                    ${safeMap ? `<a class="btn-outline" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.74rem" href="${esc(safeMap)}" target="_blank" rel="noopener noreferrer">Open in Maps</a>` : ""}
                  </div>
                </div>`
              : ""
          }

          <div style="margin:0.5rem 0">${itemsHtml || `<p style="font-size:0.82rem;color:var(--ink-muted)">No items recorded.</p>`}</div>

          ${o.notes ? `<p style="margin:0.45rem 0 0;font-size:0.82rem;color:var(--ink-muted)"><strong>Note:</strong> ${esc(o.notes)}</p>` : ""}

          <div style="margin-top:0.7rem;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.6rem">
            <div style="font-size:0.86rem">
              ${o.discount_qar > 0 ? `<span style="color:#4f6354;margin-inline-end:0.6rem">Savings: -${esc(fmtQar(o.discount_qar))}</span>` : ""}
              ${o.fulfillment_type === "cod" ? `<span style="color:var(--ink-muted);margin-inline-end:0.6rem">Delivery: ${o.delivery_fee_qar === 0 ? "Free" : esc(fmtQar(o.delivery_fee_qar))}</span>` : ""}
              <strong>Total: ${o.has_pending_price && Number(o.total_qar) === 0 ? "Confirm price" : esc(fmtQar(o.total_qar))}</strong>
            </div>
            ${waLink ? `<a class="btn-solid" style="min-height:34px;padding:0.35rem 0.9rem;font-size:0.76rem;background:#1e4b38;border-color:#1e4b38" href="${esc(waLink)}" target="_blank" rel="noopener noreferrer">WhatsApp customer</a>` : ""}
          </div>
        </article>`;
      })
      .join("");
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    $("#oo-status-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-oo-fstatus]");
      if (!btn) return;
      statusFilter = btn.dataset.ooFstatus || "";
      document.querySelectorAll("[data-oo-fstatus]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderOrders();
    });

    $("#oo-channel-filter")?.addEventListener("change", (e) => {
      channelFilter = e.target.value || "";
      renderOrders();
    });

    $("#oo-search")?.addEventListener("input", (e) => {
      searchText = e.target.value || "";
      renderOrders();
    });

    $("#oo-list")?.addEventListener("change", async (e) => {
      const sel = e.target.closest("[data-oo-status]");
      if (!sel) return;
      const id = sel.dataset.ooStatus;
      const next = sel.value;
      try {
        await store.updateStatus(id, next);
        const ord = orders.find((o) => o.id === id);
        if (ord) ord.status = next;
        syncNavBadge();
        ctx?.say?.("Order status updated.");
      } catch (err) {
        ctx?.say?.(ST().friendlyErr(err), true);
        renderOrders();
      }
    });

    $("#oo-list")?.addEventListener("click", (e) => {
      const copyBtn = e.target.closest("[data-oo-copy]");
      if (!copyBtn) return;
      const text = copyBtn.dataset.ooCopy || "";
      navigator.clipboard?.writeText(text);
      ctx?.say?.("Address copied.");
    });

    $("#oo-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isOwner()) return;
      const freeRaw = $("#oo-s-free-min").value.trim();
      const payload = {
        cod_enabled: Boolean($("#oo-s-cod-on").checked),
        pickup_enabled: Boolean($("#oo-s-pickup-on").checked),
        cod_fee_qar: Math.max(0, Number($("#oo-s-cod-fee").value) || 0),
        free_delivery_min_qar: freeRaw === "" ? null : Math.max(0, Number(freeRaw) || 0),
        pickup_hours_en: $("#oo-s-hours-en").value.trim(),
        pickup_hours_ar: $("#oo-s-hours-ar").value.trim(),
        promo_bar_enabled: Boolean($("#oo-s-promo-on").checked),
        promo_bar_en: $("#oo-s-promo-en").value.trim(),
        promo_bar_ar: $("#oo-s-promo-ar").value.trim(),
      };
      try {
        await store.saveSettings(payload);
        settings = payload;
        ctx?.say?.("Delivery & storefront settings saved.");
      } catch (err) {
        ctx?.say?.(ST().friendlyErr(err), true);
      }
    });

    $("#oo-add-manual-btn")?.addEventListener("click", () => {
      const dlg = $("#oo-manual-dialog");
      if (dlg) {
        $("#oo-manual-form")?.reset();
        const feeEl = $("#oo-m-fee");
        if (feeEl) feeEl.value = String(settings?.cod_fee_qar ?? 25);
        dlg.showModal();
      }
    });

    $("#oo-m-fulfill")?.addEventListener("change", (e) => {
      const addrBox = $("#oo-m-addr-box");
      if (addrBox) addrBox.hidden = e.target.value !== "cod";
    });

    $("#oo-manual-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#oo-manual-save-btn");
      if (btn) btn.disabled = true;
      try {
        await store.createManualOrder({
          fulfillment_type: $("#oo-m-fulfill").value,
          customer_name: $("#oo-m-name").value,
          customer_phone: $("#oo-m-phone").value,
          area: $("#oo-m-area").value,
          zone_no: $("#oo-m-zone").value,
          street_no: $("#oo-m-street").value,
          building_no: $("#oo-m-bldg").value,
          flat_no: $("#oo-m-flat").value,
          map_url: $("#oo-m-map").value,
          product_name: $("#oo-m-product").value,
          size: $("#oo-m-size").value,
          quantity: $("#oo-m-qty").value,
          unit_price: $("#oo-m-price").value,
          delivery_fee_qar: $("#oo-m-fee").value,
          notes: $("#oo-m-notes").value,
        });
        $("#oo-manual-dialog")?.close();
        ctx?.say?.("Manual order added.");
        await refresh();
      } catch (err) {
        ctx?.say?.(ST().friendlyErr(err), true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  async function refresh() {
    if (!store) return;
    try {
      const data = await store.fetchAll();
      orders = data.orders || [];
      if (data.settings) settings = data.settings;
      renderOrders();
      renderSettingsForm();
    } catch (err) {
      const root = $("#oo-list");
      if (root) root.innerHTML = `<div class="admin-empty"><p>${esc(ST().friendlyErr(err))}</p></div>`;
      renderSettingsForm();
    }
  }

  function init(config) {
    ctx = config;
    store = ST().createStore();
    bindEvents();
    refresh();
    return { refresh };
  }

  window.ONLINE_ORDERS_UI = { init, refresh };
})();
