/* CRM UI Controller — Customers, Unified Purchase History (POS + Web), WhatsApp Enquiries & Follow-ups (Owner-only) */
(() => {
  const money = (v) => (window.POS_PRINT ? window.POS_PRINT.money(v) : `QAR ${Number(v || 0).toFixed(2)}`);
  const fmtDate = (iso) => (window.POS_PRINT ? window.POS_PRINT.formatDate(iso) : String(iso || ""));

  let ctx = null;
  let store = null;
  let customers = [];
  let enquiries = [];
  let activeTab = "customers"; // 'customers' | 'enquiries' | 'followups'
  let enqFilter = "";
  let fuFilter = "due"; // 'overdue' | 'due' | 'upcoming' | 'done'

  function isOwner() {
    return ctx?.getRole() === "owner";
  }

  function showErr(err) {
    ctx?.say(err?.message || String(err || "CRM action failed."), true);
  }

  function followUpBucket(e) {
    if (!e.follow_up_date || ["converted", "closed"].includes(e.status)) return "done";
    const today = store.qatarToday();
    if (e.follow_up_date < today) return "overdue";
    if (e.follow_up_date === today) return "due_today";
    return "upcoming";
  }

  function updateSidebarBadge() {
    const badge = $("#nav-crm-count");
    if (!badge || !store) return;
    const dueCount = enquiries.filter((e) => {
      const b = followUpBucket(e);
      return b === "overdue" || b === "due_today";
    }).length;
    badge.textContent = String(dueCount);
    badge.hidden = !isOwner() || dueCount === 0;
  }

  function syncTabs() {
    document.querySelectorAll("[data-crm-tab]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.crmTab === activeTab));
    });
    document.querySelectorAll("[data-crm-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.crmPanel !== activeTab;
    });
  }

  function renderCustomers() {
    const tbl = $("#crm-cust-table");
    if (!tbl) return;

    const totalSpent = customers.reduce((a, c) => a + Number(c.total_spent || 0), 0);
    const vipCount = customers.filter((c) => (c.tags || []).some((t) => t.toLowerCase() === "vip")).length;
    const optInCount = customers.filter((c) => c.whatsapp_opt_in).length;

    if ($("#crm-stat-total")) $("#crm-stat-total").textContent = String(customers.length);
    if ($("#crm-stat-spent")) $("#crm-stat-spent").textContent = money(totalSpent);
    if ($("#crm-stat-vip")) $("#crm-stat-vip").textContent = String(vipCount);
    if ($("#crm-stat-optin")) $("#crm-stat-optin").textContent = String(optInCount);

    const q = String($("#crm-cust-search")?.value || "").trim().toLowerCase();
    const list = customers.filter((c) => {
      if (!q) return true;
      const hay = `${c.name} ${c.phone_display} ${c.phone_key} ${(c.tags || []).join(" ")} ${c.preferred_size}`.toLowerCase();
      return hay.includes(q);
    });

    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${customers.length ? "No customers match this search." : "No customers yet. Add a customer manually, or record a phone number on a counter bill, website order, or WhatsApp enquiry."}</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Customer</th><th>Phone</th><th>Visits / Orders</th><th>Net Spent</th><th>Tags</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((c) => {
          const waHref = store.waChatUrl(c.phone_key, `Hello ${c.name} — Thobe Al-Meeza`);
          const tagsHtml = (c.tags || []).length
            ? (c.tags || []).map((t) => `<span class="admin-badge is-shown">${esc(t)}</span>`).join(" ")
            : "—";
          return `<tr>
            <td><strong>${esc(c.name)}</strong>${c.preferred_size ? `<br><small style="color:var(--ink-muted)">Size: ${esc(c.preferred_size)}</small>` : ""}</td>
            <td dir="ltr" class="admin-nowrap">${esc(c.phone_display)}</td>
            <td class="admin-nowrap">${c.sales_count} shop · ${c.orders_count} web</td>
            <td dir="ltr" class="admin-nowrap"><strong>${money(c.total_spent)}</strong></td>
            <td><div style="display:flex;flex-wrap:wrap;gap:0.3rem">${tagsHtml}</div></td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-cust-view="${esc(c.phone_key)}">History</button>
              <button type="button" class="btn-outline" data-cust-meas="${esc(c.phone_key)}">Measurements</button>
              <a class="btn-outline" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function openCustomerModal(customer = null) {
    const f = $("#crm-cust-form");
    if (!f) return;
    f.reset();

    if (customer) {
      $("#crm-cust-dlg-title").textContent = customer.name;
      f.elements.id.value = customer.saved ? customer.id : "";
      f.elements.name.value = customer.name || "";
      f.elements.phone_display.value = customer.phone_display || "";
      f.elements.preferred_size.value = customer.preferred_size || "";
      f.elements.tags.value = (customer.tags || []).join(", ");
      f.elements.notes.value = customer.notes || "";
      f.elements.whatsapp_opt_in.checked = Boolean(customer.whatsapp_opt_in);

      const histWrap = $("#crm-cust-history");
      if (histWrap) {
        histWrap.hidden = false;
        const timeline = [
          ...(customer.history_sales || []).map((s) => ({
            date: s.created_at,
            kind: "POS Sale",
            ref: s.receipt_no,
            detail: `${(s.items || []).map((i) => `${i.product_name_snapshot || i.name} (${i.size_snapshot || i.size}) x${i.qty}`).join(", ") || "—"} · ${s.payment_method}`,
            amount: s.status === "cancelled" ? "CANCELLED" : money(s.total),
          })),
          ...(customer.history_orders || []).map((o) => ({
            date: o.created_at,
            kind: "Web Order",
            ref: o.status,
            detail: `${o.product} (${o.size || "—"}) x${o.quantity}${o.notes ? ` — ${o.notes}` : ""}`,
            amount: "Web",
          })),
          ...(customer.history_enquiries || []).map((e) => ({
            date: e.created_at,
            kind: e.channel ? e.channel.replace("_", " ") : "Enquiry",
            ref: e.status,
            detail: `${e.subject}${e.follow_up_date ? ` · Follow-up: ${e.follow_up_date}` : ""}`,
            follow_up_date: e.follow_up_date || "",
            detail_prefix: e.subject,
            amount: "—",
          })),
        ].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

        $("#crm-cust-summary").textContent = `Net spent: ${money(customer.total_spent)} · Refunds: ${money(customer.total_refunded)} · ${customer.sales_count} counter bill(s) · ${customer.orders_count} web order(s)`;
        const waLink = $("#crm-cust-wa");
        if (waLink) {
          waLink.href = store.waChatUrl(customer.phone_key, `Hello ${customer.name} — Thobe Al-Meeza`);
          waLink.hidden = false;
        }
        $("#crm-cust-history-body").innerHTML = timeline.length
          ? timeline
              .map(
                (row) => `<tr>
                  <td dir="ltr" class="admin-nowrap">${esc(fmtDate(row.date))}</td>
                  <td><span class="admin-badge">${esc(row.kind)}</span></td>
                  <td class="admin-nowrap"><strong>${esc(row.ref)}</strong></td>
                  <td style="min-width:200px">${row.follow_up_date ? `${esc(row.detail_prefix)} · <span class="admin-nowrap">Follow-up: ${esc(row.follow_up_date)}</span>` : esc(row.detail)}</td>
                  <td dir="ltr" class="admin-nowrap"><strong>${esc(row.amount)}</strong></td>
                </tr>`
              )
              .join("")
          : `<tr><td colspan="5" class="admin-empty">No purchase history yet.</td></tr>`;
      }
    } else {
      $("#crm-cust-dlg-title").textContent = "Add Customer";
      if ($("#crm-cust-history")) $("#crm-cust-history").hidden = true;
      const waLink = $("#crm-cust-wa");
      if (waLink) waLink.hidden = true;
    }

    $("#crm-cust-dlg")?.showModal();
  }

  function renderEnquiries() {
    const tbl = $("#crm-enq-table");
    if (!tbl) return;
    const list = enquiries.filter((e) => !enqFilter || e.status === enqFilter);
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${enquiries.length ? "No enquiries match this filter." : "No enquiries logged yet. Click \"+ Log Enquiry\" to track a WhatsApp or walk-in question."}</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Contact</th><th>Channel</th><th>Enquiry</th><th>Follow-up</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((e) => {
          const waHref = e.phone_key ? store.waChatUrl(e.phone_key, `Hello ${e.contact_name} — regarding ${e.subject}`) : "";
          const b = followUpBucket(e);
          const fuLabel = e.follow_up_date
            ? `<span class="admin-badge ${b === "overdue" ? "is-sold-out" : b === "due_today" ? "is-shown" : ""}" dir="ltr">${esc(e.follow_up_date)}</span>`
            : "—";
          return `<tr>
            <td class="admin-nowrap"><strong>${esc(e.contact_name)}</strong>${e.phone_display ? `<br><span dir="ltr">${esc(e.phone_display)}</span>` : ""}</td>
            <td style="text-transform:capitalize" class="admin-nowrap">${esc(e.channel.replace("_", " "))}</td>
            <td><strong>${esc(e.subject)}</strong>${e.notes ? `<br><small style="color:var(--ink-muted)">${esc(e.notes)}</small>` : ""}</td>
            <td>${fuLabel}</td>
            <td><span class="admin-badge ${e.status === "new" ? "is-shown" : ""}">${esc(e.status)}</span></td>
            <td><div class="admin-row-actions admin-row-actions--compact">
              ${waHref ? `<a class="btn-outline" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}
              ${e.status === "new" ? `<button type="button" class="btn-outline" data-enq-status="${esc(e.id)}" data-next="replied">Mark replied</button>` : ""}
              <button type="button" class="btn-outline" data-enq-edit="${esc(e.id)}">Edit</button>
              ${e.status !== "closed" && e.status !== "converted" ? `<button type="button" class="btn-outline" data-enq-status="${esc(e.id)}" data-next="closed">Close</button>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderFollowUps() {
    const tbl = $("#crm-fu-table");
    if (!tbl) return;
    const today = store.qatarToday();
    const list = enquiries.filter((e) => {
      if (!e.follow_up_date) return false;
      const b = followUpBucket(e);
      if (fuFilter === "overdue") return b === "overdue";
      if (fuFilter === "due") return b === "due_today" || b === "overdue";
      if (fuFilter === "upcoming") return b === "upcoming";
      return b === "done";
    }).sort((a, b) => String(a.follow_up_date || "").localeCompare(String(b.follow_up_date || "")));

    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No follow-ups in this queue.</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Due Date</th><th>Contact</th><th>Topic</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((e) => {
          const isOver = e.follow_up_date < today && !["converted", "closed"].includes(e.status);
          const waHref = e.phone_key ? store.waChatUrl(e.phone_key, `Hello ${e.contact_name} — following up on ${e.subject}`) : "";
          return `<tr>
            <td><span class="admin-badge ${isOver ? "is-sold-out" : "is-shown"}" dir="ltr">${esc(e.follow_up_date)}${isOver ? " · Overdue" : ""}</span></td>
            <td class="admin-nowrap"><strong>${esc(e.contact_name)}</strong>${e.phone_display ? `<br><span dir="ltr">${esc(e.phone_display)}</span>` : ""}</td>
            <td>${esc(e.subject)}${e.notes ? `<br><small style="color:var(--ink-muted)">${esc(e.notes)}</small>` : ""}</td>
            <td><span class="admin-badge">${esc(e.status)}</span></td>
            <td><div class="admin-row-actions admin-row-actions--compact">
              ${waHref ? `<a class="btn-outline" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}
              ${!["converted", "closed"].includes(e.status) ? `<button type="button" class="btn-outline" data-enq-status="${esc(e.id)}" data-next="converted">Converted</button><button type="button" class="btn-outline" data-enq-status="${esc(e.id)}" data-next="closed">Done</button>` : ""}
              <button type="button" class="btn-outline" data-enq-edit="${esc(e.id)}">Reschedule</button>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function openEnquiryModal(enq = null) {
    const f = $("#crm-enq-form");
    if (!f) return;
    f.reset();
    if (enq) {
      $("#crm-enq-dlg-title").textContent = "Edit Enquiry / Follow-up";
      f.elements.id.value = enq.id;
      f.elements.contact_name.value = enq.contact_name || "";
      f.elements.phone_display.value = enq.phone_display || "";
      f.elements.channel.value = enq.channel || "whatsapp";
      f.elements.subject.value = enq.subject || "";
      f.elements.status.value = enq.status || "new";
      f.elements.follow_up_date.value = enq.follow_up_date || "";
      f.elements.notes.value = enq.notes || "";
    } else {
      $("#crm-enq-dlg-title").textContent = "Log Enquiry / Follow-up";
      f.elements.id.value = "";
      f.elements.channel.value = "whatsapp";
      f.elements.status.value = "new";
      f.elements.follow_up_date.value = store.qatarToday();
    }
    $("#crm-enq-dlg")?.showModal();
  }

  async function refresh() {
    if (!store || !isOwner()) {
      const badge = $("#nav-crm-count");
      if (badge) badge.hidden = true;
      return;
    }
    try {
      const data = await store.loadAll();
      customers = data.customers || [];
      enquiries = data.enquiries || [];
      renderCustomers();
      renderEnquiries();
      renderFollowUps();
      updateSidebarBadge();
    } catch (err) {
      showErr(err);
    }
  }

  function bindEvents() {
    document.querySelectorAll("[data-crm-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.crmTab;
        syncTabs();
      });
    });

    $("#crm-cust-search")?.addEventListener("input", renderCustomers);
    $("#crm-add-cust-btn")?.addEventListener("click", () => openCustomerModal(null));
    $("#crm-cust-close")?.addEventListener("click", () => $("#crm-cust-dlg")?.close());

    $("#crm-cust-table")?.addEventListener("click", (e) => {
      const mBtn = e.target.closest("[data-cust-meas]");
      if (mBtn) {
        const c = customers.find((x) => x.phone_key === mBtn.dataset.custMeas);
        if (c && ctx?.openMeasurements) ctx.openMeasurements(c);
        return;
      }
      const btn = e.target.closest("[data-cust-view]");
      if (!btn) return;
      const c = customers.find((x) => x.phone_key === btn.dataset.custView);
      if (c) openCustomerModal(c);
    });

    $("#crm-cust-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveCustomer({
          id: f.elements.id.value || null,
          name: f.elements.name.value,
          phone_display: f.elements.phone_display.value,
          preferred_size: f.elements.preferred_size.value,
          tags: f.elements.tags.value,
          notes: f.elements.notes.value,
          whatsapp_opt_in: f.elements.whatsapp_opt_in.checked,
        });
        $("#crm-cust-dlg")?.close();
        ctx.say("Customer profile saved.");
        await refresh();
      } catch (err) {
        showErr(err);
      }
    });

    $("#crm-add-enq-btn")?.addEventListener("click", () => openEnquiryModal(null));
    $("#crm-enq-close")?.addEventListener("click", () => $("#crm-enq-dlg")?.close());

    $("#crm-enq-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-enq-filter]");
      if (!btn) return;
      enqFilter = btn.dataset.enqFilter || "";
      $("#crm-enq-filters").querySelectorAll("[data-enq-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderEnquiries();
    });

    $("#crm-fu-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-fu-filter]");
      if (!btn) return;
      fuFilter = btn.dataset.fuFilter || "due";
      $("#crm-fu-filters").querySelectorAll("[data-fu-filter]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderFollowUps();
    });

    const handleEnqAction = async (e) => {
      const editBtn = e.target.closest("[data-enq-edit]");
      const statusBtn = e.target.closest("[data-enq-status]");
      if (editBtn) {
        const enq = enquiries.find((x) => x.id === editBtn.dataset.enqEdit);
        if (enq) openEnquiryModal(enq);
      } else if (statusBtn) {
        try {
          await store.updateEnquiry(statusBtn.dataset.enqStatus, { status: statusBtn.dataset.next });
          ctx.say(`Enquiry marked as ${statusBtn.dataset.next}.`);
          await refresh();
        } catch (err) {
          showErr(err);
        }
      }
    };

    $("#crm-enq-table")?.addEventListener("click", handleEnqAction);
    $("#crm-fu-table")?.addEventListener("click", handleEnqAction);

    $("#crm-enq-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveEnquiry({
          id: f.elements.id.value || null,
          contact_name: f.elements.contact_name.value,
          phone_display: f.elements.phone_display.value,
          channel: f.elements.channel.value,
          subject: f.elements.subject.value,
          status: f.elements.status.value,
          follow_up_date: f.elements.follow_up_date.value,
          notes: f.elements.notes.value,
        });
        $("#crm-enq-dlg")?.close();
        ctx.say("Enquiry saved.");
        await refresh();
      } catch (err) {
        showErr(err);
      }
    });
  }

  window.CRM_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.CRM_STORE.create(ctx);
      bindEvents();
      syncTabs();
      return { refresh, store };
    },
  };
})();
