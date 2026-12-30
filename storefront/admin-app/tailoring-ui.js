/* Tailoring Workshop UI Controller (#tailoring)
   Jobs board/list, Create Job (incl. 1-click Convert Appointment), Frozen Measurements,
   Private Reference Photos, Shop-Fabric Deduction/Return, Tailor Workload, Alterations,
   Printable Job Card & WhatsApp stage alerts. */
(() => {
  const ST = () => window.TAILORING_STORE;
  let ctx = null;
  let store = null;
  let state = { jobs: [], alterations: [], customers: [], employees: [], materials: [], products: [], appointments: [] };
  let activeTab = "jobs"; // 'jobs' | 'alterations' | 'workload'
  let stageFilter = "";
  let searchText = "";
  let bound = false;
  let activeDetailJob = null;

  const qatarToday = () => window.CRM_STORE?.qatarToday?.() || new Date().toISOString().slice(0, 10);
  const money = (v) => `QAR ${Number(v || 0).toFixed(2)}`;
  const waUrl = (phone, msg) => window.CRM_STORE?.waChatUrl?.(phone, msg) || "";
  const isTailorOnly = () => ctx?.getRole?.() === "production_staff";

  const custById = (id) => state.customers.find((c) => c.id === id) || null;
  const empById = (id) => state.employees.find((e) => e.id === id) || null;
  const matById = (id) => state.materials.find((m) => m.id === id) || null;

  function tailorList() {
    const tagged = state.employees.filter((e) => e.is_tailor);
    return tagged.length ? tagged : state.employees;
  }

  function dueStats() {
    const today = qatarToday();
    const active = state.jobs.filter((j) => !["delivered", "cancelled"].includes(j.stage));
    return {
      dueToday: active.filter((j) => j.delivery_date === today),
      overdue: active.filter((j) => j.delivery_date < today),
      trialsToday: active.filter((j) => j.trial_date === today),
      ready: active.filter((j) => j.stage === "ready"),
      openBalance: active.reduce((a, j) => a + Number(j.balance_due_qar || 0), 0),
    };
  }

  function syncNavAndDashboard() {
    const stats = dueStats();
    const badge = $("#nav-tailor-due-count");
    if (badge) {
      const urgentCount = stats.overdue.length + stats.dueToday.length;
      badge.textContent = String(urgentCount);
      badge.hidden = urgentCount === 0;
    }
    const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    setTxt("#dash-tailor-due", String(stats.dueToday.length));
    setTxt("#dash-tailor-late", String(stats.overdue.length));
    setTxt("#dash-tailor-trials", String(stats.trialsToday.length));
    setTxt("#dash-tailor-ready", String(stats.ready.length));
    setTxt("#dash-tailor-bal", money(stats.openBalance));
  }

  function syncTabs() {
    document.querySelectorAll("[data-tl-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tlTab === activeTab)));
    document.querySelectorAll("[data-tl-panel]").forEach((p) => { p.hidden = p.dataset.tlPanel !== activeTab; });
  }

  function renderJobs() {
    const tbl = $("#tl-jobs-table");
    if (!tbl) return;
    const today = qatarToday();

    const list = state.jobs.filter((j) => {
      if (stageFilter === "overdue") {
        if (["delivered", "cancelled"].includes(j.stage) || j.delivery_date >= today) return false;
      } else if (stageFilter === "due_today") {
        if (["delivered", "cancelled"].includes(j.stage) || j.delivery_date !== today) return false;
      } else if (stageFilter && j.stage !== stageFilter) {
        return false;
      }
      if (searchText) {
        const c = custById(j.customer_id);
        const hay = `${j.job_number} ${j.design_title} ${c?.name || ""} ${c?.phone_display || ""}`.toLowerCase();
        if (!hay.includes(searchText)) return false;
      }
      return true;
    });

    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No tailoring jobs match this filter yet. Click <strong>+ New Job Ticket</strong> to create one.</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Job #</th><th>Client &amp; Design</th><th>Tailor</th><th>Dates</th><th>Balance</th><th>Stage</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((j) => {
          const c = custById(j.customer_id);
          const tailor = empById(j.assigned_tailor_id);
          const isOpen = !["delivered", "cancelled"].includes(j.stage);
          const late = isOpen && j.delivery_date < today;
          const dueNow = isOpen && j.delivery_date === today;
          const flag = late
            ? `<span class="admin-badge" style="background:#7a2323;color:#fff">Late</span>`
            : dueNow
            ? `<span class="admin-badge" style="background:#111110;color:#fff">Due today</span>`
            : j.priority === "urgent"
            ? `<span class="admin-badge" style="background:#8a5a00;color:#fff">Urgent</span>`
            : "";
          const stageOpts = ST().STAGES
            .filter(([v]) => !(isTailorOnly() && v === "cancelled"))
            .map(([v, l]) => `<option value="${esc(v)}"${j.stage === v ? " selected" : ""}>${esc(l)}</option>`)
            .join("");
          const waMsg =
            j.stage === "trial"
              ? `Hello ${c?.name || ""} — your piece (${j.job_number}: ${j.design_title}) is ready for fitting/trial at Thobe Al-Meeza.`
              : j.stage === "ready"
              ? `Hello ${c?.name || ""} — your piece (${j.job_number}: ${j.design_title}) is ready for pickup at Thobe Al-Meeza. Remaining balance: ${money(j.balance_due_qar)}.`
              : `Hello ${c?.name || ""} — update on your tailoring order ${j.job_number} (${j.design_title}): ${j.stage}.`;
          const waHref = c?.phone_display ? waUrl(c.phone_display, waMsg) : "";

          return `<tr>
            <td class="admin-nowrap" dir="ltr"><strong>${esc(j.job_number)}</strong><div>${flag}</div></td>
            <td><strong>${esc(j.design_title)}</strong><div style="font-size:0.78rem;color:var(--ink-muted)">${esc(c?.name || "Client")} · ${esc(j.fabric_source.replace("_", " "))}</div></td>
            <td>${esc(tailor?.full_name_en || "Unassigned")}</td>
            <td class="admin-nowrap" dir="ltr"><div>Due: <strong>${esc(j.delivery_date)}</strong></div>${j.trial_date ? `<small style="color:var(--ink-muted)">Trial: ${esc(j.trial_date)}</small>` : ""}</td>
            <td class="admin-nowrap" dir="ltr">${isTailorOnly() ? "—" : `<strong>${money(j.balance_due_qar)}</strong><br><small style="color:var(--ink-muted)">of ${money(j.total_price_qar)}</small>`}</td>
            <td><select class="admin-select" data-tl-stage="${esc(j.id)}" style="min-height:32px;font-size:0.76rem">${stageOpts}</select></td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-tl-open="${esc(j.id)}" style="min-height:30px;padding:0.2rem 0.6rem;font-size:0.72rem">Open</button>
              <button type="button" class="btn-outline" data-tl-print="${esc(j.id)}" style="min-height:30px;padding:0.2rem 0.6rem;font-size:0.72rem">Card</button>
              ${waHref && !isTailorOnly() ? `<a class="btn-outline" href="${esc(waHref)}" target="_blank" rel="noopener noreferrer" style="min-height:30px;padding:0.2rem 0.6rem;font-size:0.72rem">WhatsApp</a>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderAlterations() {
    const tbl = $("#tl-alt-table");
    if (!tbl) return;
    if (!state.alterations.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No alterations logged yet.</td></tr></tbody>`;
      return;
    }
    const jobsById = Object.fromEntries(state.jobs.map((j) => [j.id, j.job_number]));
    tbl.innerHTML =
      `<thead><tr><th>Client / Job</th><th>Description</th><th>Tailor</th><th>Due</th><th>Fee</th><th>Status</th></tr></thead><tbody>` +
      state.alterations
        .map((a) => {
          const c = custById(a.customer_id);
          const tailor = empById(a.assigned_tailor_id);
          const opts = ST().ALT_STATUSES.map(([v, l]) => `<option value="${esc(v)}"${a.status === v ? " selected" : ""}>${esc(l)}</option>`).join("");
          return `<tr>
            <td><strong>${esc(c?.name || "Client")}</strong><div style="font-size:0.75rem;color:var(--ink-muted)">${a.tailoring_order_id ? esc(jobsById[a.tailoring_order_id] || "Linked job") : "Walk-in"}</div></td>
            <td style="max-width:260px">${esc(a.description)}<div style="font-size:0.72rem;color:var(--ink-muted)">${esc(a.reason.replaceAll("_", " "))}</div></td>
            <td>${esc(tailor?.full_name_en || "Unassigned")}</td>
            <td dir="ltr" class="admin-nowrap">${esc(a.due_date || "—")}</td>
            <td dir="ltr" class="admin-nowrap">${a.is_chargeable ? money(a.fee_qar) : "Free"}</td>
            <td><select class="admin-select" data-alt-status="${esc(a.id)}" style="min-height:32px;font-size:0.76rem">${opts}</select></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderWorkload() {
    const tbl = $("#tl-work-table");
    if (!tbl) return;
    const today = qatarToday();
    const tailors = tailorList();
    if (!tailors.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No active employees found. Add tailors in <strong>Employees</strong> and tick &ldquo;Tailor&rdquo;.</td></tr></tbody>`;
      return;
    }
    tbl.innerHTML =
      `<thead><tr><th>Tailor</th><th>Specialty</th><th>Active Jobs</th><th>Due Today</th><th>Late</th><th>Alterations Open</th></tr></thead><tbody>` +
      tailors
        .map((t) => {
          const jobs = state.jobs.filter((j) => j.assigned_tailor_id === t.id && !["delivered", "cancelled"].includes(j.stage));
          const due = jobs.filter((j) => j.delivery_date === today).length;
          const late = jobs.filter((j) => j.delivery_date < today).length;
          const alts = state.alterations.filter((a) => a.assigned_tailor_id === t.id && !["delivered", "cancelled"].includes(a.status)).length;
          return `<tr>
            <td><strong>${esc(t.full_name_en)}</strong></td>
            <td>${esc(t.specialty || (t.is_tailor ? "Tailor" : "Staff"))}</td>
            <td><strong>${jobs.length}</strong></td>
            <td>${due}</td>
            <td style="${late > 0 ? "color:#7a2323;font-weight:600" : ""}">${late}</td>
            <td>${alts}</td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function populateDropdowns() {
    const custOpts =
      `<option value="">Select customer…</option>` +
      state.customers.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.phone_display)})</option>`).join("");
    const tailorOpts =
      `<option value="">Unassigned</option>` +
      tailorList().map((e) => `<option value="${esc(e.id)}">${esc(e.full_name_en)}${e.specialty ? ` — ${esc(e.specialty)}` : ""}</option>`).join("");
    const matOpts =
      `<option value="">Select fabric material…</option>` +
      state.materials.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.stock_qty)} ${esc(m.unit)})</option>`).join("");
    const prodOpts =
      `<option value="">Custom design (not from gallery)</option>` +
      state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    const apptOpts =
      `<option value="">None — walk-in / WhatsApp</option>` +
      state.appointments.map((a) => `<option value="${esc(a.id)}">${esc(a.appointment_code)} — ${esc(a.customer_name)}</option>`).join("");
    const jobOpts =
      `<option value="">Walk-in / standalone</option>` +
      state.jobs.map((j) => `<option value="${esc(j.id)}">${esc(j.job_number)} — ${esc(j.design_title)}</option>`).join("");

    const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
    set("#tj-customer", custOpts);
    set("#tj-tailor", tailorOpts);
    set("#tj-material", matOpts);
    set("#tj-product", prodOpts);
    set("#tj-appointment", apptOpts);
    set("#ta-customer", custOpts);
    set("#ta-tailor", tailorOpts);
    set("#ta-job", jobOpts);
    set("#td-tailor", tailorOpts);
  }

  async function openJobDetail(jobId) {
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    activeDetailJob = job;
    const dlg = $("#tl-detail-dlg");
    if (!dlg) return;

    const c = custById(job.customer_id);
    $("#td-title").textContent = `${job.job_number} — ${job.design_title}`;
    $("#td-sub").textContent = `${c?.name || "Client"} · ${c?.phone_display || ""} · Due ${job.delivery_date}`;
    $("#td-tailor").value = job.assigned_tailor_id || "";
    $("#td-notes").value = job.stitching_notes || "";
    $("#td-trial").value = job.trial_date || "";
    $("#td-delivery").value = job.delivery_date || "";
    $("#td-fabric-info").textContent = `Fabric: ${job.fabric_source.replace("_", " ")}${job.fabric_meters ? ` · ${job.fabric_meters}m` : ""}${job.fabric_deducted ? " (Deducted)" : ""}${job.fabric_notes ? ` — ${job.fabric_notes}` : ""}`;
    const mat = matById(job.fabric_material_id);
    const dedBtn = $("#td-deduct-btn");
    const resBtn = $("#td-restore-btn");
    if (dedBtn) dedBtn.hidden = isTailorOnly() || !["shop_fabric", "mixed"].includes(job.fabric_source) || job.fabric_deducted || !mat;
    if (resBtn) resBtn.hidden = isTailorOnly() || !job.fabric_deducted || !["received", "cancelled"].includes(job.stage);

    const photosBox = $("#td-photos");
    photosBox.innerHTML = `<span style="font-size:0.78rem;color:var(--ink-muted)">Loading photos…</span>`;
    const [signed, logs] = await Promise.all([
      store.signedPhotoUrls(job.reference_photo_paths || []),
      store.loadStageLogs(job.id),
    ]);
    photosBox.innerHTML = signed.length
      ? signed.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(s.url)}" alt="" style="width:84px;height:104px;object-fit:cover;border-radius:8px;border:1px solid var(--line-strong)"></a>`).join("")
      : `<span style="font-size:0.78rem;color:var(--ink-muted)">No reference photos uploaded yet.</span>`;

    const snap = job.measurement_snapshot || {};
    const mKeys = Object.keys(snap).filter((k) => !["profile_name", "unit", "notes", "frozen_at"].includes(k) && snap[k] !== null && snap[k] !== "");
    $("#td-snapshot").innerHTML = mKeys.length
      ? `<strong>${esc(snap.profile_name || "Snapshot")} (${esc(snap.unit || "cm")}):</strong> ` + mKeys.map((k) => `${esc(k.replace("_", " "))} ${esc(snap[k])}`).join(" · ")
      : "No measurement snapshot frozen for this job.";

    $("#td-logs").innerHTML = logs.length
      ? logs.map((l) => `<div style="font-size:0.76rem;padding:0.3rem 0;border-bottom:1px solid var(--line)"><strong>${esc(l.from_stage || "new")} → ${esc(l.to_stage)}</strong> · <span dir="ltr">${esc(String(l.changed_at || "").slice(0, 16).replace("T", " "))}</span></div>`).join("")
      : `<p style="font-size:0.76rem;color:var(--ink-muted)">No stage transitions logged yet.</p>`;

    // Allow Phase 5 payments button hook
    const payBtn = $("#td-pay-btn");
    if (payBtn) {
      payBtn.hidden = isTailorOnly();
      payBtn.dataset.jobId = job.id;
    }

    if (!dlg.open) dlg.showModal();
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    document.querySelectorAll("[data-tl-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tlTab;
        syncTabs();
      });
    });

    $("#tl-stage-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tl-fstage]");
      if (!btn) return;
      stageFilter = btn.dataset.tlFstage || "";
      document.querySelectorAll("[data-tl-fstage]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderJobs();
    });

    $("#tl-search")?.addEventListener("input", (e) => {
      searchText = String(e.target.value || "").trim().toLowerCase();
      renderJobs();
    });

    $("#tl-new-job-btn")?.addEventListener("click", () => {
      const f = $("#tl-job-form");
      f?.reset();
      if (field(f, "delivery_date")) field(f, "delivery_date").value = qatarToday();
      $("#tj-meas").innerHTML = `<option value="">Snapshot later / none</option>`;
      $("#tl-job-dlg")?.showModal();
    });

    $("#tl-new-alt-btn")?.addEventListener("click", () => {
      $("#tl-alt-form")?.reset();
      $("#tl-alt-dlg")?.showModal();
    });

    $("#tj-appointment")?.addEventListener("change", (e) => {
      const ap = state.appointments.find((a) => a.id === e.target.value);
      if (!ap) return;
      if (ap.customer_id && $("#tj-customer")) {
        $("#tj-customer").value = ap.customer_id;
        $("#tj-customer").dispatchEvent(new Event("change"));
      }
      if (ap.product_id && $("#tj-product")) {
        $("#tj-product").value = ap.product_id;
        const p = state.products.find((x) => x.id === ap.product_id);
        if (p && $("#tj-title") && !$("#tj-title").value) $("#tj-title").value = p.name;
      }
      if (ap.fabric_source && ap.fabric_source !== "undecided" && $("#tj-fabric-src")) {
        $("#tj-fabric-src").value = ap.fabric_source;
      }
      if (ap.notes && $("#tj-notes") && !$("#tj-notes").value) $("#tj-notes").value = ap.notes;
    });

    $("#tj-customer")?.addEventListener("change", async (e) => {
      const sel = $("#tj-meas");
      if (!sel || !store) return;
      const cid = e.target.value;
      if (!cid) { sel.innerHTML = `<option value="">Select customer first…</option>`; return; }
      const profs = await store.loadCustomerMeasurements(cid);
      sel.innerHTML =
        `<option value="">No snapshot attached</option>` +
        profs.map((m) => `<option value="${esc(m.id)}">${esc(m.profile_name)} (${esc(m.unit)})</option>`).join("");
    });

    $("#tj-product")?.addEventListener("change", (e) => {
      const p = state.products.find((x) => x.id === e.target.value);
      if (!p) return;
      if ($("#tj-title")) $("#tj-title").value = p.name;
      if ($("#tj-price") && !$("#tj-price").value && p.price !== null) $("#tj-price").value = p.price;
    });

    $("#tl-job-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!store) return;
      const f = e.target;
      const btn = $("#tj-save-btn");
      if (btn) btn.disabled = true;
      try {
        const job = await store.createJob({
          customer_id: field(f, "customer_id").value,
          appointment_id: field(f, "appointment_id")?.value || null,
          product_id: field(f, "product_id")?.value || null,
          design_title: field(f, "design_title").value,
          fabric_source: field(f, "fabric_source").value,
          fabric_material_id: field(f, "fabric_material_id")?.value || null,
          fabric_meters: field(f, "fabric_meters")?.value || null,
          fabric_notes: field(f, "fabric_notes")?.value || "",
          measurement_id: field(f, "measurement_id")?.value || null,
          stitching_notes: field(f, "stitching_notes")?.value || "",
          assigned_tailor_id: field(f, "assigned_tailor_id")?.value || null,
          priority: field(f, "priority")?.value || "normal",
          trial_date: field(f, "trial_date")?.value || null,
          delivery_date: field(f, "delivery_date").value,
          total_price_qar: field(f, "total_price_qar")?.value || 0,
        });
        const files = Array.from(field(f, "ref_photos")?.files || []);
        if (files.length && job?.id) {
          const paths = [];
          for (const file of files) paths.push(await store.uploadPrivatePhoto("jobs", job.id, file));
          await store.updateJob(job.id, { reference_photo_paths: paths });
        }
        $("#tl-job-dlg")?.close();
        ctx?.say?.(`Job ${job.job_number} created (measurements frozen).`);
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not create job ticket.", true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#tl-alt-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!store) return;
      const f = e.target;
      try {
        await store.saveAlteration({
          tailoring_order_id: field(f, "tailoring_order_id")?.value || null,
          customer_id: field(f, "customer_id").value,
          description: field(f, "description").value,
          reason: field(f, "reason").value,
          is_chargeable: field(f, "is_chargeable").checked,
          fee_qar: field(f, "fee_qar").value,
          assigned_tailor_id: field(f, "assigned_tailor_id")?.value || null,
          due_date: field(f, "due_date")?.value || null,
          notes: field(f, "notes")?.value || "",
        });
        $("#tl-alt-dlg")?.close();
        ctx?.say?.("Alteration logged.");
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not log alteration.", true);
      }
    });

    $("#tl-jobs-table")?.addEventListener("change", async (e) => {
      const sel = e.target.closest("[data-tl-stage]");
      if (!sel || !store) return;
      try {
        await store.updateJob(sel.dataset.tlStage, { stage: sel.value });
        ctx?.say?.(`Job stage moved to ${sel.value}.`);
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not update job stage.", true);
        renderJobs();
      }
    });

    $("#tl-jobs-table")?.addEventListener("click", async (e) => {
      const openBtn = e.target.closest("[data-tl-open]");
      const printBtn = e.target.closest("[data-tl-print]");
      if (openBtn) await openJobDetail(openBtn.dataset.tlOpen);
      if (printBtn) {
        const job = state.jobs.find((j) => j.id === printBtn.dataset.tlPrint);
        if (!job) return;
        const signed = await store.signedPhotoUrls(job.reference_photo_paths || []);
        window.TAILORING_PRINT?.printJobCard?.({
          job,
          tailorName: empById(job.assigned_tailor_id)?.full_name_en || "Unassigned",
          photoUrl: signed[0]?.url || "",
        });
      }
    });

    $("#tl-alt-table")?.addEventListener("change", async (e) => {
      const sel = e.target.closest("[data-alt-status]");
      if (!sel || !store) return;
      const alt = state.alterations.find((a) => a.id === sel.dataset.altStatus);
      if (!alt) return;
      try {
        await store.saveAlteration({ ...alt, status: sel.value });
        ctx?.say?.("Alteration status updated.");
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not update alteration.", true);
      }
    });

    $("#td-save-btn")?.addEventListener("click", async () => {
      if (!activeDetailJob || !store) return;
      try {
        await store.updateJob(activeDetailJob.id, {
          assigned_tailor_id: $("#td-tailor").value || null,
          stitching_notes: $("#td-notes").value,
          trial_date: $("#td-trial").value || null,
          delivery_date: $("#td-delivery").value,
        });
        ctx?.say?.("Job ticket updated.");
        $("#tl-detail-dlg")?.close();
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not update job ticket.", true);
      }
    });

    $("#td-photo-upload")?.addEventListener("change", async (e) => {
      if (!activeDetailJob || !store) return;
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      try {
        const added = [];
        for (const f of files) added.push(await store.uploadPrivatePhoto("jobs", activeDetailJob.id, f));
        const nextPaths = [...(activeDetailJob.reference_photo_paths || []), ...added];
        await store.updateJob(activeDetailJob.id, { reference_photo_paths: nextPaths });
        e.target.value = "";
        ctx?.say?.("Private reference photo uploaded.");
        await refresh();
        await openJobDetail(activeDetailJob.id);
      } catch (err) {
        ctx?.say?.(err?.message || "Could not upload photo.", true);
      }
    });

    $("#td-deduct-btn")?.addEventListener("click", async () => {
      if (!activeDetailJob || !store) return;
      try {
        await store.deductFabric(activeDetailJob.id);
        ctx?.say?.("Shop fabric stock deducted.");
        await refresh();
        await openJobDetail(activeDetailJob.id);
      } catch (err) {
        ctx?.say?.(err?.message || "Could not deduct fabric.", true);
      }
    });

    $("#td-restore-btn")?.addEventListener("click", async () => {
      if (!activeDetailJob || !store) return;
      try {
        await store.restoreFabric(activeDetailJob.id);
        ctx?.say?.("Shop fabric stock restored.");
        await refresh();
        await openJobDetail(activeDetailJob.id);
      } catch (err) {
        ctx?.say?.(err?.message || "Could not restore fabric.", true);
      }
    });

    $("#td-pay-btn")?.addEventListener("click", () => {
      if (!activeDetailJob) return;
      ctx?.openPayments?.(activeDetailJob);
    });

    $("#tl-job-close")?.addEventListener("click", () => $("#tl-job-dlg")?.close());
    $("#tl-alt-close")?.addEventListener("click", () => $("#tl-alt-dlg")?.close());
    $("#tl-detail-close")?.addEventListener("click", () => $("#tl-detail-dlg")?.close());
  }

  async function refresh() {
    if (!store) return;
    try {
      state = await store.loadAll();
      populateDropdowns();
      syncNavAndDashboard();
      renderJobs();
      renderAlterations();
      renderWorkload();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load tailoring workshop.", true);
    }
  }

  window.TAILORING_UI = {
    init(nextCtx) {
      ctx = nextCtx;
      store = window.TAILORING_STORE?.create?.() || null;
      bindOnce();
      syncTabs();
      return {
        refresh,
        getState: () => state,
        openJobDetail,
        setStageFilter: (f) => {
          stageFilter = f || "";
          document.querySelectorAll("[data-tl-fstage]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tlFstage === stageFilter)));
          renderJobs();
        },
      };
    },
  };
})();
