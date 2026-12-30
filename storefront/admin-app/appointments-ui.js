/* Appointments Queue & Customer Measurements Modal UI Controller */
(() => {
  const FIELD_LABELS = [
    ["neck", "Neck"],
    ["shoulder", "Shoulder"],
    ["bust", "Bust"],
    ["underbust", "Underbust"],
    ["waist", "Waist"],
    ["hip", "Hip"],
    ["armhole", "Armhole"],
    ["sleeve_length", "Sleeve Length"],
    ["bicep", "Bicep"],
    ["wrist", "Wrist / Cuff"],
    ["front_length", "Front Length"],
    ["back_length", "Back Length"],
    ["full_length", "Full Length"],
    ["skirt_length", "Skirt Length"],
  ];

  const TYPE_LABELS = {
    new_measurement: "New Measurements",
    fabric_consultation: "Bring Fabric & Design",
    reuse_measurement: "Reuse Previous",
    fitting: "Fitting / Trial",
  };

  const FABRIC_LABELS = {
    customer_own: "Customer's fabric",
    shop_fabric: "Shop fabric",
    undecided: "Undecided",
  };

  const STATUS_LIST = [
    ["pending", "Pending"],
    ["confirmed", "Confirmed"],
    ["completed", "Completed"],
    ["cancelled", "Cancelled"],
    ["no_show", "No-show"],
  ];

  let ctx = null;
  let store = null;
  let appointments = [];
  let products = [];
  let statusFilter = "";
  let dateFilter = "all"; // 'all' | 'today' | 'upcoming'
  let searchText = "";
  let activeCustomer = null;
  let activeProfiles = [];
  let activeHistory = [];
  let bound = false;

  const qatarToday = () => window.CRM_STORE?.qatarToday?.() || new Date().toISOString().slice(0, 10);
  const waUrl = (phone, msg) => window.CRM_STORE?.waChatUrl?.(phone, msg) || "";

  function syncBadge() {
    const el = $("#nav-appt-pending-count");
    if (!el) return;
    const count = appointments.filter((a) => a.status === "pending").length;
    el.textContent = String(count);
    el.hidden = count === 0;
  }

  function renderAppointments() {
    const tbl = $("#appt-table");
    if (!tbl) return;
    const today = qatarToday();
    const prodsById = Object.fromEntries(products.map((p) => [p.id, p.name]));

    const list = appointments.filter((a) => {
      if (statusFilter && a.status !== statusFilter) return false;
      if (dateFilter === "today" && a.preferred_date !== today) return false;
      if (dateFilter === "upcoming" && a.preferred_date < today) return false;
      if (searchText) {
        const hay = `${a.appointment_code} ${a.customer_name} ${a.customer_phone} ${a.notes}`.toLowerCase();
        if (!hay.includes(searchText)) return false;
      }
      return true;
    });

    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No measurement appointments match this view yet. Website bookings from <code>/book-appointment</code> appear here automatically.</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Ref #</th><th>Client</th><th>Visit</th><th>Date &amp; Slot</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((a) => {
          const designTitle = a.product_id ? prodsById[a.product_id] || "" : "";
          const opts = STATUS_LIST.map(
            ([v, l]) => `<option value="${esc(v)}"${a.status === v ? " selected" : ""}>${esc(l)}</option>`
          ).join("");
          const waMsg = `Hello ${a.customer_name} — Thobe Al-Meeza confirming your appointment ${a.appointment_code} on ${a.preferred_date} (${a.preferred_slot}).`;
          const waHref = waUrl(a.customer_phone, waMsg);
          return `<tr>
            <td class="admin-nowrap" dir="ltr"><strong>${esc(a.appointment_code)}</strong></td>
            <td><strong>${esc(a.customer_name)}</strong><div dir="ltr" style="font-size:0.78rem;color:var(--ink-muted)">${esc(a.customer_phone)}</div></td>
            <td><div>${esc(TYPE_LABELS[a.appointment_type] || a.appointment_type)}</div><small style="color:var(--ink-muted)">${esc(FABRIC_LABELS[a.fabric_source] || a.fabric_source)}${designTitle ? ` · ${esc(designTitle)}` : ""}</small>${a.notes ? `<div style="font-size:0.75rem;color:var(--ink-muted);max-width:220px">${esc(a.notes)}</div>` : ""}</td>
            <td class="admin-nowrap"><strong dir="ltr">${esc(a.preferred_date)}</strong><div style="font-size:0.76rem;color:var(--ink-muted)" dir="ltr">${esc(a.preferred_slot)}</div></td>
            <td><select class="admin-select" data-appt-status="${esc(a.id)}" style="min-height:34px;font-size:0.78rem">${opts}</select></td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-appt-meas="${esc(a.id)}" style="min-height:32px;padding:0.25rem 0.65rem;font-size:0.72rem">Measurements</button>
              ${waHref ? `<a class="btn-outline" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" style="min-height:32px;padding:0.25rem 0.65rem;font-size:0.72rem">WhatsApp</a>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderMeasurementModal() {
    const title = $("#meas-dlg-title");
    const sub = $("#meas-dlg-sub");
    const listEl = $("#meas-profiles-list");
    const histEl = $("#meas-history-list");
    if (!title || !listEl || !histEl) return;

    title.textContent = activeCustomer ? `Measurements — ${activeCustomer.name}` : "Customer Measurements";
    if (sub) sub.textContent = activeCustomer ? `${activeCustomer.phone_display || ""}` : "";

    if (!activeProfiles.length) {
      listEl.innerHTML = `<p style="font-size:0.84rem;color:var(--ink-muted);margin:0">No saved measurement profiles yet. Add one below.</p>`;
    } else {
      listEl.innerHTML = activeProfiles
        .map((p, idx) => {
          const pairs = FIELD_LABELS.filter(([k]) => p[k] !== null && p[k] !== undefined && p[k] !== "")
            .map(([k, lbl]) => `<span><small>${esc(lbl)}:</small> <strong>${esc(p[k])} ${esc(p.unit)}</strong></span>`)
            .join("");
          return `<div style="padding:0.85rem;border:1px solid var(--line-strong);border-radius:10px;background:var(--bg-soft);margin-bottom:0.65rem">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.45rem">
              <div><strong>${esc(p.profile_name)}</strong> <small style="color:var(--ink-muted)">(${esc(p.unit)} · ${esc(String(p.updated_at || "").slice(0, 10))})</small></div>
              <div style="display:flex;gap:0.4rem">
                <button type="button" class="btn-outline" data-meas-edit="${idx}" style="min-height:28px;padding:0.15rem 0.6rem;font-size:0.7rem">Edit</button>
                <button type="button" class="btn-outline" data-meas-print="${idx}" style="min-height:28px;padding:0.15rem 0.6rem;font-size:0.7rem">Print</button>
                <button type="button" class="btn-outline" data-meas-del="${esc(p.id)}" style="min-height:28px;padding:0.15rem 0.6rem;font-size:0.7rem">Delete</button>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:0.45rem 1rem;font-size:0.8rem">${pairs || "<span>No numbers recorded yet</span>"}</div>
            ${p.notes ? `<p style="margin:0.45rem 0 0;font-size:0.78rem;color:var(--ink-muted)">${esc(p.notes)}</p>` : ""}
          </div>`;
        })
        .join("");
    }

    if (!activeHistory.length) {
      histEl.innerHTML = `<p style="font-size:0.78rem;color:var(--ink-muted);margin:0">No edit history yet.</p>`;
    } else {
      histEl.innerHTML = activeHistory
        .slice(0, 12)
        .map((h) => {
          const snap = h.snapshot || {};
          const summary = FIELD_LABELS.filter(([k]) => snap[k] !== null && snap[k] !== undefined)
            .slice(0, 6)
            .map(([k, lbl]) => `${lbl} ${snap[k]}`)
            .join(", ");
          return `<div style="font-size:0.76rem;padding:0.35rem 0;border-bottom:1px solid var(--line)">
            <strong>${esc(h.profile_name)}</strong> (${esc(h.unit)}) · <span dir="ltr">${esc(String(h.changed_at || "").slice(0, 16).replace("T", " "))}</span>
            ${summary ? `<div style="color:var(--ink-muted)">${esc(summary)}</div>` : ""}
          </div>`;
        })
        .join("");
    }
  }

  function resetMeasurementForm() {
    const f = $("#meas-form");
    if (!f) return;
    f.reset();
    field(f, "id").value = "";
    field(f, "profile_name").value = "Default";
    field(f, "unit").value = "cm";
    $("#meas-form-heading").textContent = "Add Measurement Profile";
  }

  function printMeasurementCard(profile) {
    if (!activeCustomer || !profile) return;
    const rows = FIELD_LABELS.filter(([k]) => profile[k] !== null && profile[k] !== undefined)
      .map(([k, lbl]) => `<tr><td style="padding:6px 10px;border-bottom:1px solid #ddd">${esc(lbl)}</td><td style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:right"><strong>${esc(profile[k])} ${esc(profile.unit)}</strong></td></tr>`)
      .join("");
    const w = window.open("", "_blank", "width=460,height=640");
    if (!w) return;
    w.document.write(
      `<!doctype html><html><head><title>Measurements - ${esc(activeCustomer.name)}</title></head><body style="font-family:system-ui,sans-serif;padding:20px">
      <h2 style="margin:0 0 4px">Thobe Al-Meeza — Measurement Card</h2>
      <p style="margin:0 0 12px;color:#555">${esc(activeCustomer.name)} · ${esc(activeCustomer.phone_display || "")}<br>Profile: <strong>${esc(profile.profile_name)}</strong> (${esc(profile.unit)}) · Date: ${esc(String(profile.updated_at || "").slice(0, 10))}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table>
      ${profile.notes ? `<p style="margin-top:12px;font-size:12px"><strong>Notes:</strong> ${esc(profile.notes)}</p>` : ""}
      <script>window.print();</script></body></html>`
    );
    w.document.close();
  }

  async function openMeasurementsModal(customer) {
    if (!store || !customer) return;
    try {
      let custRow = customer;
      if (!custRow.id || String(custRow.id).startsWith("auto-")) {
        custRow = await store.ensureCustomerByPhone(customer.name, customer.phone_display || customer.phone);
      }
      if (!custRow?.id) {
        ctx?.say?.("Add a valid customer phone number before saving measurements.", true);
        return;
      }
      activeCustomer = custRow;
      const res = await store.loadMeasurements(custRow.id);
      activeProfiles = res.profiles || [];
      activeHistory = res.history || [];
      resetMeasurementForm();
      renderMeasurementModal();
      const dlg = $("#meas-dlg");
      if (dlg && !dlg.open) dlg.showModal();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load customer measurements.", true);
    }
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    const fieldsBox = $("#meas-fields-grid");
    if (fieldsBox && !fieldsBox.children.length) {
      fieldsBox.innerHTML = FIELD_LABELS.map(
        ([k, lbl]) =>
          `<div class="field"><label for="mf-${esc(k)}">${esc(lbl)}</label><input id="mf-${esc(k)}" name="${esc(k)}" type="number" min="0.1" step="0.25" placeholder="—"></div>`
      ).join("");
    }

    $("#appt-status-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-appt-fstatus]");
      if (!btn) return;
      statusFilter = btn.dataset.apptFstatus || "";
      document.querySelectorAll("[data-appt-fstatus]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderAppointments();
    });

    $("#appt-date-filter")?.addEventListener("change", (e) => {
      dateFilter = e.target.value || "all";
      renderAppointments();
    });

    $("#appt-search")?.addEventListener("input", (e) => {
      searchText = String(e.target.value || "").trim().toLowerCase();
      renderAppointments();
    });

    $("#appt-table")?.addEventListener("change", async (e) => {
      const sel = e.target.closest("[data-appt-status]");
      if (!sel || !store) return;
      try {
        await store.updateAppointmentStatus(sel.dataset.apptStatus, sel.value);
        ctx?.say?.("Appointment status updated.");
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not update appointment.", true);
        renderAppointments();
      }
    });

    $("#appt-table")?.addEventListener("click", async (e) => {
      const mBtn = e.target.closest("[data-appt-meas]");
      if (!mBtn) return;
      const appt = appointments.find((a) => a.id === mBtn.dataset.apptMeas);
      if (!appt) return;
      await openMeasurementsModal({
        id: appt.customer_id,
        name: appt.customer_name,
        phone_display: appt.customer_phone,
      });
    });

    $("#meas-dlg-close")?.addEventListener("click", () => $("#meas-dlg")?.close());
    $("#meas-form-reset")?.addEventListener("click", resetMeasurementForm);

    $("#meas-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!store || !activeCustomer?.id) return;
      const f = e.target;
      const btn = $("#meas-save-btn");
      if (btn) btn.disabled = true;
      try {
        const payload = {
          id: field(f, "id").value || null,
          customer_id: activeCustomer.id,
          profile_name: field(f, "profile_name").value,
          unit: field(f, "unit").value,
          notes: field(f, "notes").value,
        };
        for (const [k] of FIELD_LABELS) {
          payload[k] = field(f, k)?.value ?? "";
        }
        await store.saveMeasurement(payload);
        ctx?.say?.("Measurements saved (previous version kept in history).");
        const res = await store.loadMeasurements(activeCustomer.id);
        activeProfiles = res.profiles || [];
        activeHistory = res.history || [];
        resetMeasurementForm();
        renderMeasurementModal();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not save measurements.", true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#meas-profiles-list")?.addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-meas-edit]");
      const printBtn = e.target.closest("[data-meas-print]");
      const delBtn = e.target.closest("[data-meas-del]");

      if (editBtn) {
        const p = activeProfiles[Number(editBtn.dataset.measEdit)];
        const f = $("#meas-form");
        if (!p || !f) return;
        field(f, "id").value = p.id;
        field(f, "profile_name").value = p.profile_name || "Default";
        field(f, "unit").value = p.unit || "cm";
        field(f, "notes").value = p.notes || "";
        for (const [k] of FIELD_LABELS) {
          if (field(f, k)) field(f, k).value = p[k] ?? "";
        }
        $("#meas-form-heading").textContent = `Edit Profile: ${p.profile_name}`;
        field(f, "profile_name").focus();
        return;
      }

      if (printBtn) {
        printMeasurementCard(activeProfiles[Number(printBtn.dataset.measPrint)]);
        return;
      }

      if (delBtn) {
        if (delBtn.textContent === "Delete") {
          delBtn.textContent = "Confirm delete";
          return;
        }
        try {
          await store.deleteMeasurement(delBtn.dataset.measDel);
          ctx?.say?.("Measurement profile deleted.");
          const res = await store.loadMeasurements(activeCustomer.id);
          activeProfiles = res.profiles || [];
          activeHistory = res.history || [];
          renderMeasurementModal();
        } catch (err) {
          ctx?.say?.(err?.message || "Could not delete profile.", true);
        }
      }
    });
  }

  async function refresh() {
    if (!store) return;
    try {
      const data = await store.loadAppointments();
      appointments = data.appointments || [];
      products = data.products || [];
      syncBadge();
      renderAppointments();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load appointments.", true);
    }
  }

  window.APPOINTMENTS_UI = {
    init(nextCtx) {
      ctx = nextCtx;
      store = window.APPOINTMENTS_STORE?.create?.() || null;
      bindOnce();
      return { refresh, openMeasurementsModal };
    },
  };
})();
