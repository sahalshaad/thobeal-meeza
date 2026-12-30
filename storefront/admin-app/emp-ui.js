/* Employee Records, Private Photos & 2FA-Protected QID UI Controller
   Owns:
   - #employees Directory tab (new public.employees + isolated QID/DOB/expiry)
   - #hr-audit Sensitive / QID Access tab (Owner + aal2 only)
   - View, Add/Edit, Deactivate & 2FA (TOTP) modals
   Security:
   - NEVER puts QID in URLs, search filters, console logs, exports, or storage.
   - Revealed QID auto-re-masks after 30s, on modal close, and on tab blur.
   - Clears QID form fields from the DOM immediately on close/submit. */
(() => {
  const REVEAL_SECONDS = 30;
  const ROLE_LABELS = {
    owner: "Owner",
    manager: "Manager",
    cashier: "Cashier",
    production_staff: "Production staff",
    none: "No login",
  };
  const ACTION_LABELS = {
    qid_revealed: "QID revealed",
    sensitive_summary_viewed: "Protected details viewed",
    sensitive_created: "Protected details added",
    sensitive_updated: "Protected details updated",
    sensitive_cleared: "Protected details cleared",
  };
  const fmtDateTime = (iso) => (window.POS_PRINT ? window.POS_PRINT.formatDate(iso) : String(iso || ""));
  const maskQid = (last4) => (last4 ? `•••••••${last4}` : "Not set");
  const initials = (name) =>
    String(name || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "?";

  let ctx = null;
  let store = null;
  let employees = [];
  let sensitiveMap = new Map(); // populated ONLY while Owner + aal2
  let alerts = []; // populated ONLY while Owner + aal2
  let sensAudit = []; // populated ONLY while Owner + aal2
  let mfa = { currentLevel: "aal1", isAal2: false, hasVerifiedTotp: false, verifiedFactorId: null, localPreview: false };
  let photoCache = new Map(); // photo_path -> { url, exp } (short-lived in-memory only, 45s max)
  let empTab = "directory";
  let auditTab = "hr";
  let searchText = "";
  let filterStatus = "";
  let filterRole = "";
  let filterNationality = "";
  let filterExpiry = "";
  let activeViewEmpId = null;
  let revealTimer = 0;
  let revealInterval = 0;
  let revealLeft = 0;
  let pendingEnroll = null;
  let onMfaSuccess = null;

  const isOwner = () => ctx?.getRole() === "owner";
  const showErr = (err) => ctx?.say(window.EMP_STORE ? window.EMP_STORE.friendlyError(err) : String(err?.message || err), true);

  function clearSensitiveMemory() {
    sensitiveMap = new Map();
    alerts = [];
    sensAudit = [];
    clearRevealedQid();
  }

  function clearRevealedQid() {
    if (revealTimer) {
      window.clearTimeout(revealTimer);
      revealTimer = 0;
    }
    if (revealInterval) {
      window.clearInterval(revealInterval);
      revealInterval = 0;
    }
    revealLeft = 0;
    const valEl = $("#emp-view-qid-val");
    const btnEl = $("#emp-reveal-btn");
    const hideBtn = $("#emp-hide-qid-btn");
    const countEl = $("#emp-reveal-countdown");
    if (valEl) {
      const emp = employees.find((e) => e.id === activeViewEmpId);
      const s = emp ? sensitiveMap.get(emp.id) : null;
      valEl.textContent = s?.has_qid ? maskQid(s.qid_last4) : "Not set";
      valEl.classList.remove("is-revealed");
    }
    if (btnEl) btnEl.hidden = false;
    if (hideBtn) hideBtn.hidden = true;
    if (countEl) {
      countEl.textContent = "";
      countEl.hidden = true;
    }
  }

  function purgeFormSensitiveInputs() {
    const f = $("#emp-rec-form");
    if (!f) return;
    if (f.elements.qid_number) f.elements.qid_number.value = "";
    if (f.elements.update_qid) f.elements.update_qid.checked = false;
    if (f.elements.sens_reason) f.elements.sens_reason.value = "";
    const reasonEl = $("#emp-reveal-reason");
    if (reasonEl) reasonEl.value = "";
  }

  async function resolvePhotoUrl(photoPath) {
    if (!photoPath || !isOwner()) return "";
    const hit = photoCache.get(photoPath);
    if (hit && hit.exp > Date.now()) return hit.url;
    try {
      const url = await store.getPhotoSignedUrl(photoPath);
      if (url) {
        // Cache strictly shorter than the 60s signed TTL
        photoCache.set(photoPath, { url, exp: Date.now() + 45000 });
      }
      return url;
    } catch {
      return "";
    }
  }

  function expiryBadge(tier, days) {
    if (tier === "expired") {
      return `<span class="admin-badge is-sold-out">Expired ${Math.abs(Number(days || 0))}d ago</span>`;
    }
    if (tier === "due_30") {
      return `<span class="admin-badge is-sold-out">Expires in ${Number(days)}d</span>`;
    }
    if (tier === "due_60") {
      return `<span class="admin-badge emp-badge-warn">Expires in ${Number(days)}d</span>`;
    }
    if (tier === "ok") {
      return `<span class="admin-badge is-shown">Valid (${Number(days)}d)</span>`;
    }
    if (tier === "missing") {
      return `<span class="admin-badge">Not set</span>`;
    }
    return `<span class="admin-badge">—</span>`;
  }

  function syncTabs() {
    document.querySelectorAll("[data-emp-tab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.empTab === empTab));
    });
    document.querySelectorAll("[data-emp-panel]").forEach((p) => {
      p.hidden = p.dataset.empPanel !== empTab;
    });
    document.querySelectorAll("[data-hr-audit-tab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.hrAuditTab === auditTab));
    });
    document.querySelectorAll("[data-hr-audit-panel]").forEach((p) => {
      p.hidden = p.dataset.hrAuditPanel !== auditTab;
    });
  }

  function renderMfaStatus() {
    const owner = isOwner();
    const aal2 = owner && mfa.isAal2;

    const pill = $("#emp-mfa-pill");
    const verifyBtn = $("#emp-mfa-verify-btn");
    const lockBtn = $("#emp-mfa-lock-btn");
    const notice = $("#emp-mfa-notice");
    const expiryFilterWrap = $("#emp-filter-expiry-wrap");
    const statDue30 = $("#emp-stat-due30-card");
    const statDue60 = $("#emp-stat-due60-card");
    const banner = $("#emp-expiry-banner");
    const modeNote = $("#emp-local-mode-note");

    if (modeNote) modeNote.hidden = !store?.isLocalMemory;
    if (pill) {
      pill.textContent = aal2 ? "2FA Verified (aal2)" : "2FA Locked (aal1)";
      pill.className = `admin-badge${aal2 ? " is-shown" : ""}`;
    }
    if (verifyBtn) {
      verifyBtn.hidden = aal2;
      verifyBtn.textContent = mfa.hasVerifiedTotp ? "Verify 2FA (Unlock QID)" : "Set up 2FA";
    }
    if (lockBtn) lockBtn.hidden = !(aal2 && store?.isLocalMemory);
    if (notice) notice.hidden = aal2;
    if (expiryFilterWrap) expiryFilterWrap.hidden = !aal2;
    if (statDue30) statDue30.hidden = !aal2;
    if (statDue60) statDue60.hidden = !aal2;
    if (banner && !aal2) {
      banner.hidden = true;
      banner.innerHTML = "";
    }
  }

  function renderAlertsBanner() {
    const banner = $("#emp-expiry-banner");
    if (!banner || !isOwner() || !mfa.isAal2) {
      if (banner) {
        banner.hidden = true;
        banner.innerHTML = "";
      }
      return;
    }

    const urgent = alerts.filter((a) => a.expiry_tier === "expired" || a.expiry_tier === "due_30");
    const soon = alerts.filter((a) => a.expiry_tier === "due_60");
    const stat30 = $("#emp-stat-due30");
    const stat60 = $("#emp-stat-due60");
    if (stat30) stat30.textContent = String(urgent.length);
    if (stat60) stat60.textContent = String(soon.length);

    if (!alerts.length) {
      banner.hidden = true;
      banner.innerHTML = "";
      return;
    }

    banner.hidden = false;
    banner.innerHTML =
      `<div class="emp-alert-head">` +
        `<strong>QID Expiry Alerts</strong>` +
        `<span>${urgent.length} expired / &le;30 days &middot; ${soon.length} in 31&ndash;60 days</span>` +
      `</div>` +
      `<div class="emp-alert-list">` +
        alerts
          .map(
            (a) => `<div class="emp-alert-row">` +
              `<div><strong>${esc(a.full_name_en)}</strong> <code class="emp-code">${esc(a.employee_code)}</code> · QID ${esc(maskQid(a.qid_last4))} · Expiry <span dir="ltr">${esc(a.qid_expiry_date)}</span></div>` +
              `<div class="emp-alert-actions">${expiryBadge(a.expiry_tier, a.days_until_expiry)} <button type="button" class="btn-outline" data-emp-view="${esc(a.employee_id)}" style="min-height:32px;padding:0.2rem 0.65rem;font-size:0.7rem">View</button></div>` +
            `</div>`
          )
          .join("") +
      `</div>`;
  }

  function populateNationalityFilter() {
    const sel = $("#emp-filter-nat");
    if (!sel) return;
    const prev = filterNationality;
    const list = [...new Set(employees.map((e) => String(e.nationality || "").trim()).filter(Boolean))].sort();
    sel.innerHTML =
      `<option value="">All nationalities</option>` +
      list.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
    sel.value = list.includes(prev) ? prev : "";
    filterNationality = sel.value;
  }

  function filteredEmployees() {
    const q = searchText.trim().toLowerCase();
    return employees.filter((e) => {
      if (filterStatus && e.status !== filterStatus) return false;
      if (filterRole && e.role !== filterRole) return false;
      if (filterNationality && String(e.nationality || "").trim() !== filterNationality) return false;
      if (mfa.isAal2 && filterExpiry) {
        const s = sensitiveMap.get(e.id);
        const tier = s?.expiry_tier || "missing";
        if (filterExpiry === "urgent" && !["expired", "due_30"].includes(tier)) return false;
        if (filterExpiry === "due_60" && tier !== "due_60") return false;
        if (filterExpiry === "expired" && tier !== "expired") return false;
        if (filterExpiry === "missing" && tier !== "missing") return false;
      }
      if (q) {
        // Explicitly NEVER searches against QID numbers or last4
        const hay = `${e.employee_code} ${e.full_name_en} ${e.full_name_ar} ${e.mobile} ${e.nationality} ${e.job_title} ${e.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  async function hydrateTablePhotos(container) {
    if (!container || !isOwner()) return;
    const imgs = [...container.querySelectorAll("img[data-photo-path]")];
    await Promise.all(
      imgs.map(async (img) => {
        const url = await resolvePhotoUrl(img.dataset.photoPath);
        if (url && img.isConnected) {
          img.src = url;
          img.hidden = false;
          const fallback = img.nextElementSibling;
          if (fallback?.classList?.contains("emp-avatar-fallback")) fallback.hidden = true;
        }
      })
    );
  }

  function renderDirectory() {
    const tbl = $("#emp-dir-table");
    if (!tbl || !isOwner()) return;

    const activeCount = employees.filter((e) => e.status === "active").length;
    const leftCount = employees.length - activeCount;
    if ($("#emp-stat-active")) $("#emp-stat-active").textContent = String(activeCount);
    if ($("#emp-stat-left")) $("#emp-stat-left").textContent = String(leftCount);
    if ($("#emp-stat-total")) $("#emp-stat-total").textContent = String(employees.length);

    populateNationalityFilter();
    const list = filteredEmployees();
    const aal2 = mfa.isAal2;
    const myUid = store?.getCurrentUserId?.() || "";

    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">${employees.length ? "No employees match these filters." : "No employees added yet. Click \"+ Add employee\" to create the first record."}</td></tr></tbody>`;
      return;
    }

    const qidHead = aal2 ? `<th>QID (Masked) / Expiry</th>` : `<th>Protected ID</th>`;
    tbl.innerHTML =
      `<thead><tr><th>Photo</th><th>Code</th><th>Employee</th><th>Job / Role</th><th>Joined</th><th>Status</th>${qidHead}<th>Actions</th></tr></thead><tbody>` +
      list
        .map((e) => {
          const s = aal2 ? sensitiveMap.get(e.id) : null;
          const photoHtml = e.photo_path
            ? `<div class="emp-avatar"><img data-photo-path="${esc(e.photo_path)}" alt="" referrerpolicy="no-referrer" hidden><span class="emp-avatar-fallback" aria-hidden="true">${esc(initials(e.full_name_en))}</span></div>`
            : `<div class="emp-avatar"><span class="emp-avatar-fallback" aria-hidden="true">${esc(initials(e.full_name_en))}</span></div>`;

          const qidCell = aal2
            ? `<td class="admin-nowrap">${s?.has_qid ? `<code class="emp-code">${esc(maskQid(s.qid_last4))}</code>` : `<span style="color:var(--ink-muted)">Not set</span>`}<br>${expiryBadge(s?.expiry_tier || "missing", s?.days_until_expiry)}</td>`
            : `<td class="admin-nowrap"><span class="admin-badge">2FA required</span></td>`;

          const isSelf = Boolean(e.user_id && myUid && e.user_id === myUid);
          return `<tr>
            <td>${photoHtml}</td>
            <td class="admin-nowrap"><code class="emp-code">${esc(e.employee_code)}</code></td>
            <td><strong>${esc(e.full_name_en)}</strong>${e.full_name_ar ? `<br><span dir="rtl" lang="ar">${esc(e.full_name_ar)}</span>` : ""}${e.mobile ? `<br><small dir="ltr" style="color:var(--ink-muted)">${esc(e.mobile)}</small>` : ""}</td>
            <td>${esc(e.job_title || "—")}<br><span class="admin-badge ${e.role === "owner" ? "is-shown" : ""}">${esc(ROLE_LABELS[e.role] || e.role)}</span></td>
            <td class="admin-nowrap" dir="ltr">${esc(e.joining_date || "—")}</td>
            <td class="admin-nowrap"><span class="admin-badge ${e.status === "active" ? "is-shown" : "is-sold-out"}">${e.status === "active" ? "Active" : "Left"}</span>${e.left_date ? `<br><small style="color:var(--ink-muted)" dir="ltr">${esc(e.left_date)}</small>` : ""}</td>
            ${qidCell}
            <td><div class="admin-row-actions admin-row-actions--compact">
              <button type="button" class="btn-outline" data-emp-view="${esc(e.id)}">View</button>
              <button type="button" class="btn-outline" data-emp-edit-rec="${esc(e.id)}">Edit</button>
              ${e.status === "active" && !isSelf ? `<button type="button" class="btn-outline" data-emp-deact="${esc(e.id)}">Deactivate</button>` : ""}
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;

    hydrateTablePhotos(tbl);
  }

  function renderSensitiveAudit() {
    const locked = $("#emp-sens-audit-locked");
    const wrap = $("#emp-sens-audit-wrap");
    const tbl = $("#emp-sens-audit-table");
    if (!tbl || !isOwner()) return;

    if (!mfa.isAal2) {
      if (locked) locked.hidden = false;
      if (wrap) wrap.hidden = true;
      tbl.innerHTML = "";
      return;
    }

    if (locked) locked.hidden = true;
    if (wrap) wrap.hidden = false;

    if (!sensAudit.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No sensitive field views, reveals, or edits recorded yet.</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>When</th><th>Action</th><th>Employee</th><th>By</th><th>Fields / Masked Change</th><th>Reason</th></tr></thead><tbody>` +
      sensAudit
        .map((r) => {
          const details = [];
          if (Array.isArray(r.changed_fields) && r.changed_fields.length) {
            details.push(`Fields: ${r.changed_fields.map((f) => f.replace(/_/g, " ")).join(", ")}`);
          }
          if (r.qid_last4_before || r.qid_last4_after) {
            if (r.action === "qid_revealed" || r.action === "sensitive_summary_viewed") {
              details.push(`QID: ${maskQid(r.qid_last4_after)}`);
            } else {
              details.push(`QID: ${r.qid_last4_before ? maskQid(r.qid_last4_before) : "—"} → ${r.qid_last4_after ? maskQid(r.qid_last4_after) : "—"}`);
            }
          }
          if (r.new_dates && typeof r.new_dates === "object") {
            if (r.new_dates.qid_expiry_date !== (r.old_dates?.qid_expiry_date ?? undefined) && (r.old_dates || r.new_dates.qid_expiry_date)) {
              details.push(`Expiry: ${r.old_dates?.qid_expiry_date || "—"} → ${r.new_dates.qid_expiry_date || "—"}`);
            }
            if (r.new_dates.date_of_birth !== (r.old_dates?.date_of_birth ?? undefined) && (r.old_dates || r.new_dates.date_of_birth)) {
              details.push(`DOB: ${r.old_dates?.date_of_birth || "—"} → ${r.new_dates.date_of_birth || "—"}`);
            }
          }
          return `<tr>
            <td dir="ltr" class="admin-nowrap">${esc(fmtDateTime(r.created_at))}</td>
            <td class="admin-nowrap"><span class="admin-badge ${r.action === "qid_revealed" ? "emp-badge-warn" : ""}">${esc(ACTION_LABELS[r.action] || r.action)}</span></td>
            <td><strong>${esc(r.employee_name || "—")}</strong>${r.employee_code ? `<br><code class="emp-code">${esc(r.employee_code)}</code>` : ""}</td>
            <td>${esc(r.actor_name || "Owner")}</td>
            <td style="max-width:340px;overflow-wrap:anywhere"><small>${details.map(esc).join("<br>") || "—"}</small></td>
            <td><small>${esc(r.reason || "—")}</small></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  async function refresh() {
    if (!store || !isOwner()) {
      clearSensitiveMemory();
      return;
    }
    try {
      mfa = await store.getMfaStatus();
      employees = await store.listEmployees();
      if (mfa.isAal2) {
        const [sums, al, aud] = await Promise.all([
          store.getSensitiveSummaries(),
          store.getExpiryAlerts(),
          store.listSensitiveAudit(200),
        ]);
        sensitiveMap = new Map((sums || []).map((s) => [s.employee_id, s]));
        alerts = al || [];
        sensAudit = aud || [];
      } else {
        clearSensitiveMemory();
      }
      syncTabs();
      renderMfaStatus();
      renderAlertsBanner();
      renderDirectory();
      renderSensitiveAudit();
    } catch (err) {
      showErr(err);
    }
  }

  // --- View Employee Modal ---
  async function openViewModal(employeeId) {
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;
    activeViewEmpId = emp.id;
    clearRevealedQid();

    const setTxt = (id, v) => {
      const el = $(id);
      if (el) el.textContent = v || "—";
    };
    setTxt("#emp-view-code", emp.employee_code);
    setTxt("#emp-view-name-en", emp.full_name_en);
    const arEl = $("#emp-view-name-ar");
    if (arEl) {
      arEl.textContent = emp.full_name_ar || "";
      arEl.hidden = !emp.full_name_ar;
    }
    const statusBadge = $("#emp-view-status");
    if (statusBadge) {
      statusBadge.textContent = emp.status === "active" ? "Active" : "Left";
      statusBadge.className = `admin-badge ${emp.status === "active" ? "is-shown" : "is-sold-out"}`;
    }
    setTxt("#emp-view-job", emp.job_title);
    setTxt("#emp-view-role", ROLE_LABELS[emp.role] || emp.role);
    setTxt("#emp-view-mobile", emp.mobile);
    setTxt("#emp-view-nationality", emp.nationality);
    setTxt("#emp-view-gender", emp.gender ? emp.gender.charAt(0).toUpperCase() + emp.gender.slice(1) : "—");
    setTxt("#emp-view-joined", emp.joining_date);
    setTxt("#emp-view-login", emp.user_id ? `Linked (${emp.user_id})` : "No console login");
    setTxt("#emp-view-em-name", emp.emergency_contact_name);
    setTxt("#emp-view-em-phone", emp.emergency_contact_phone);

    const leftRow = $("#emp-view-left-row");
    if (leftRow) {
      leftRow.hidden = emp.status !== "left";
      setTxt("#emp-view-left", emp.left_date ? `${emp.left_date}${emp.left_reason ? " — " + emp.left_reason : ""}` : "—");
    }

    const photoEl = $("#emp-view-photo");
    const fallbackEl = $("#emp-view-photo-fallback");
    if (photoEl && fallbackEl) {
      photoEl.hidden = true;
      photoEl.removeAttribute("src");
      fallbackEl.textContent = initials(emp.full_name_en);
      fallbackEl.hidden = false;
      if (emp.photo_path) {
        resolvePhotoUrl(emp.photo_path).then((url) => {
          if (url && activeViewEmpId === emp.id) {
            photoEl.src = url;
            photoEl.hidden = false;
            fallbackEl.hidden = true;
          }
        });
      }
    }

    const lockedBox = $("#emp-view-sens-locked");
    const unlockedBox = $("#emp-view-sens-unlocked");
    if (!mfa.isAal2) {
      if (lockedBox) lockedBox.hidden = false;
      if (unlockedBox) unlockedBox.hidden = true;
    } else {
      if (lockedBox) lockedBox.hidden = true;
      if (unlockedBox) unlockedBox.hidden = false;
      try {
        // Logs sensitive_summary_viewed in DB
        const detail = await store.getSensitiveDetail(emp.id);
        sensitiveMap.set(emp.id, detail);
        setTxt("#emp-view-dob", detail?.date_of_birth || "Not set");
        setTxt("#emp-view-expiry", detail?.qid_expiry_date || "Not set");
        const expBadgeWrap = $("#emp-view-expiry-badge");
        if (expBadgeWrap) {
          expBadgeWrap.innerHTML = detail?.qid_expiry_date
            ? expiryBadge(detail.expiry_tier, detail.days_until_expiry)
            : `<span class="admin-badge">Not set</span>`;
        }
        const qidEl = $("#emp-view-qid-val");
        if (qidEl) qidEl.textContent = detail?.has_qid ? maskQid(detail.qid_last4) : "Not set";
        const revealBtn = $("#emp-reveal-btn");
        if (revealBtn) revealBtn.disabled = !detail?.has_qid;
        // Refresh audit list quietly in background
        store.listSensitiveAudit(200).then((rows) => {
          sensAudit = rows || [];
          renderSensitiveAudit();
        }).catch(() => {});
      } catch (err) {
        showErr(err);
      }
    }

    const editBtn = $("#emp-view-edit-btn");
    if (editBtn) editBtn.dataset.empEditRec = emp.id;

    $("#emp-view-dlg")?.showModal();
  }

  async function handleRevealQid() {
    if (!activeViewEmpId || !mfa.isAal2) {
      openMfaModal(() => openViewModal(activeViewEmpId));
      return;
    }
    const reason = $("#emp-reveal-reason")?.value || "";
    try {
      const res = await store.revealQid(activeViewEmpId, reason);
      const valEl = $("#emp-view-qid-val");
      const btnEl = $("#emp-reveal-btn");
      const hideBtn = $("#emp-hide-qid-btn");
      const countEl = $("#emp-reveal-countdown");
      if (valEl) {
        valEl.textContent = res.qid_number;
        valEl.classList.add("is-revealed");
      }
      if (btnEl) btnEl.hidden = true;
      if (hideBtn) hideBtn.hidden = false;
      if ($("#emp-reveal-reason")) $("#emp-reveal-reason").value = "";

      revealLeft = REVEAL_SECONDS;
      if (countEl) {
        countEl.hidden = false;
        countEl.textContent = `Auto-hiding in ${revealLeft}s`;
      }
      if (revealInterval) window.clearInterval(revealInterval);
      revealInterval = window.setInterval(() => {
        revealLeft -= 1;
        if (countEl) countEl.textContent = `Auto-hiding in ${Math.max(0, revealLeft)}s`;
        if (revealLeft <= 0) clearRevealedQid();
      }, 1000);
      if (revealTimer) window.clearTimeout(revealTimer);
      revealTimer = window.setTimeout(clearRevealedQid, REVEAL_SECONDS * 1000);

      // Update audit log (masked only)
      store.listSensitiveAudit(200).then((rows) => {
        sensAudit = rows || [];
        renderSensitiveAudit();
      }).catch(() => {});
    } catch (err) {
      showErr(err);
    }
  }

  // --- Add / Edit Employee Modal ---
  async function openFormModal(emp = null) {
    const f = $("#emp-rec-form");
    if (!f) return;
    f.reset();
    purgeFormSensitiveInputs();

    $("#emp-rec-dlg-title").textContent = emp ? `Edit ${emp.full_name_en}` : "Add employee";
    f.elements.id.value = emp?.id || "";
    f.elements.employee_code.value = emp?.employee_code || "";
    if (!emp) {
      try {
        f.elements.employee_code.value = await store.nextEmployeeCode();
      } catch {
        // Leave blank so user can enter or RPC auto-generates
      }
    }
    f.elements.full_name_en.value = emp?.full_name_en || "";
    f.elements.full_name_ar.value = emp?.full_name_ar || "";
    f.elements.mobile.value = emp?.mobile || "";
    f.elements.nationality.value = emp?.nationality || "";
    f.elements.gender.value = emp?.gender || "";
    f.elements.job_title.value = emp?.job_title || "";
    f.elements.role.value = emp?.role || "none";
    if (f.elements.is_tailor) f.elements.is_tailor.checked = Boolean(emp?.is_tailor);
    if (f.elements.specialty) f.elements.specialty.value = emp?.specialty || "";
    f.elements.joining_date.value = emp?.joining_date || store.qatarToday();
    f.elements.user_id.value = emp?.user_id || "";
    f.elements.emergency_contact_name.value = emp?.emergency_contact_name || "";
    f.elements.emergency_contact_phone.value = emp?.emergency_contact_phone || "";

    const removePhotoBtn = $("#emp-remove-photo-btn");
    if (removePhotoBtn) removePhotoBtn.hidden = !emp?.photo_path;
    const photoStatus = $("#emp-photo-current");
    if (photoStatus) {
      photoStatus.textContent = emp?.photo_path ? "Photo saved in private bucket. Upload a new file to replace." : "No photo uploaded yet (JPEG/PNG/WebP, max 2 MB).";
    }

    const sensLocked = $("#emp-form-sens-locked");
    const sensFields = $("#emp-form-sens-fields");
    const updateQidWrap = $("#emp-update-qid-wrap");
    const qidInputWrap = $("#emp-qid-input-wrap");
    const currentQidEl = $("#emp-form-qid-current");

    if (!mfa.isAal2) {
      if (sensLocked) sensLocked.hidden = false;
      if (sensFields) sensFields.hidden = true;
    } else {
      if (sensLocked) sensLocked.hidden = true;
      if (sensFields) sensFields.hidden = false;
      const s = emp ? sensitiveMap.get(emp.id) : null;
      f.elements.date_of_birth.value = s?.date_of_birth || "";
      f.elements.qid_expiry_date.value = s?.qid_expiry_date || "";
      if (emp) {
        if (updateQidWrap) updateQidWrap.hidden = false;
        if (currentQidEl) currentQidEl.textContent = s?.has_qid ? maskQid(s.qid_last4) : "Not set";
        f.elements.update_qid.checked = false;
        if (qidInputWrap) qidInputWrap.hidden = true;
      } else {
        if (updateQidWrap) updateQidWrap.hidden = true;
        f.elements.update_qid.checked = true;
        if (qidInputWrap) qidInputWrap.hidden = false;
      }
    }

    $("#emp-rec-dlg")?.showModal();
  }

  // --- Deactivate Employee Modal ---
  function openDeactivateModal(emp) {
    if (!emp) return;
    const f = $("#emp-deact-form");
    if (!f) return;
    f.reset();
    f.elements.employee_id.value = emp.id;
    f.elements.left_date.value = store.qatarToday();
    $("#emp-deact-sub").textContent = emp.user_id
      ? `Mark ${emp.full_name_en} (${emp.employee_code}) as Left and disable their linked console login immediately. Records are preserved.`
      : `Mark ${emp.full_name_en} (${emp.employee_code}) as Left. Records are preserved and never deleted.`;
    $("#emp-deact-dlg")?.showModal();
  }

  // --- 2FA Setup / Verification Modal ---
  async function openMfaModal(afterVerify = null) {
    onMfaSuccess = afterVerify;
    pendingEnroll = null;
    const msg = $("#emp-mfa-msg");
    if (msg) {
      msg.textContent = "";
      msg.classList.remove("is-error");
    }
    const f = $("#emp-mfa-form");
    f?.reset();

    const enrollBox = $("#emp-mfa-enroll-box");
    const qrWrap = $("#emp-mfa-qr-wrap");
    const secretEl = $("#emp-mfa-secret");
    const localNote = $("#emp-mfa-local-note");
    const submitBtn = $("#emp-mfa-submit");

    if (localNote) localNote.hidden = !store?.isLocalMemory;
    if (qrWrap) qrWrap.innerHTML = "";
    if (secretEl) secretEl.textContent = "";

    try {
      mfa = await store.getMfaStatus();
      if (mfa.isAal2) {
        if (onMfaSuccess) {
          const cb = onMfaSuccess;
          onMfaSuccess = null;
          cb();
        }
        return;
      }
      if (!mfa.hasVerifiedTotp && !store.isLocalMemory) {
        if (enrollBox) enrollBox.hidden = false;
        const enrolled = await store.enrollTotp();
        pendingEnroll = enrolled;
        if (qrWrap && enrolled.qrCode && enrolled.qrCode.startsWith("data:image/")) {
          qrWrap.innerHTML = `<img src="${esc(enrolled.qrCode)}" alt="Authenticator QR code" style="width:180px;height:180px;background:#fff;padding:8px;border:1px solid var(--line)">`;
        }
        if (secretEl) secretEl.textContent = enrolled.secret || "";
        if (submitBtn) submitBtn.textContent = "Confirm 2FA & unlock";
      } else {
        if (enrollBox) enrollBox.hidden = true;
        if (submitBtn) submitBtn.textContent = "Verify code & unlock";
      }
      $("#emp-mfa-dlg")?.showModal();
    } catch (err) {
      showErr(err);
    }
  }

  function bindEvents() {
    // Tabs inside #employees and #hr-audit
    document.querySelectorAll("[data-emp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        empTab = btn.dataset.empTab;
        syncTabs();
      });
    });
    document.querySelectorAll("[data-hr-audit-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        auditTab = btn.dataset.hrAuditTab;
        syncTabs();
      });
    });

    // Search & filters (NEVER matches QID)
    $("#emp-search")?.addEventListener("input", (e) => {
      searchText = e.target.value || "";
      renderDirectory();
    });
    $("#emp-filter-status")?.addEventListener("change", (e) => {
      filterStatus = e.target.value || "";
      renderDirectory();
    });
    $("#emp-filter-role")?.addEventListener("change", (e) => {
      filterRole = e.target.value || "";
      renderDirectory();
    });
    $("#emp-filter-nat")?.addEventListener("change", (e) => {
      filterNationality = e.target.value || "";
      renderDirectory();
    });
    $("#emp-filter-expiry")?.addEventListener("change", (e) => {
      filterExpiry = e.target.value || "";
      renderDirectory();
    });

    // Add / 2FA buttons
    $("#emp-add-rec-btn")?.addEventListener("click", () => openFormModal(null));
    $("#emp-mfa-verify-btn")?.addEventListener("click", () => openMfaModal());
    $("#emp-notice-mfa-btn")?.addEventListener("click", () => openMfaModal());
    $("#emp-view-mfa-btn")?.addEventListener("click", () => {
      const id = activeViewEmpId;
      $("#emp-view-dlg")?.close();
      openMfaModal(() => id && openViewModal(id));
    });
    $("#emp-form-mfa-btn")?.addEventListener("click", () => {
      const id = $("#emp-rec-form")?.elements?.id?.value || null;
      $("#emp-rec-dlg")?.close();
      openMfaModal(() => openFormModal(id ? employees.find((e) => e.id === id) : null));
    });
    $("#emp-audit-mfa-btn")?.addEventListener("click", () => openMfaModal());
    $("#emp-mfa-lock-btn")?.addEventListener("click", async () => {
      await store.lockLocalMfa();
      clearSensitiveMemory();
      ctx?.say("2FA session locked (aal1). Protected fields hidden.");
      await refresh();
    });

    // Table & alert banner click delegation
    const onEmpAction = (e) => {
      const vBtn = e.target.closest("[data-emp-view]");
      const edBtn = e.target.closest("[data-emp-edit-rec]");
      const dBtn = e.target.closest("[data-emp-deact]");
      if (vBtn) openViewModal(vBtn.dataset.empView);
      else if (edBtn) {
        if ($("#emp-view-dlg")?.open) $("#emp-view-dlg").close();
        openFormModal(employees.find((x) => x.id === edBtn.dataset.empEditRec));
      } else if (dBtn) {
        openDeactivateModal(employees.find((x) => x.id === dBtn.dataset.empDeact));
      }
    };
    $("#emp-dir-table")?.addEventListener("click", onEmpAction);
    $("#emp-expiry-banner")?.addEventListener("click", onEmpAction);
    $("#emp-view-edit-btn")?.addEventListener("click", onEmpAction);

    // View dialog lifecycle & reveal controls
    $("#emp-view-close")?.addEventListener("click", () => $("#emp-view-dlg")?.close());
    $("#emp-view-dlg")?.addEventListener("close", () => {
      clearRevealedQid();
      activeViewEmpId = null;
      if ($("#emp-reveal-reason")) $("#emp-reveal-reason").value = "";
    });
    $("#emp-reveal-btn")?.addEventListener("click", handleRevealQid);
    $("#emp-hide-qid-btn")?.addEventListener("click", clearRevealedQid);

    // Re-mask immediately if Owner switches browser tab or minimizes window
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && revealTimer) clearRevealedQid();
    });

    // Add / Edit form controls
    $("#emp-rec-close")?.addEventListener("click", () => $("#emp-rec-dlg")?.close());
    $("#emp-rec-dlg")?.addEventListener("close", purgeFormSensitiveInputs);
    $("#emp-update-qid")?.addEventListener("change", (e) => {
      const wrap = $("#emp-qid-input-wrap");
      if (wrap) wrap.hidden = !e.target.checked;
      if (!e.target.checked && $("#emp-rec-form")?.elements?.qid_number) {
        $("#emp-rec-form").elements.qid_number.value = "";
      }
    });
    $("#emp-remove-photo-btn")?.addEventListener("click", async () => {
      const id = $("#emp-rec-form")?.elements?.id?.value;
      if (!id) return;
      try {
        await store.removePhoto(id);
        photoCache.clear();
        $("#emp-remove-photo-btn").hidden = true;
        $("#emp-photo-current").textContent = "Photo removed.";
        ctx?.say("Employee photo removed.");
        await refresh();
      } catch (err) {
        showErr(err);
      }
    });
    $("#emp-rec-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const saveBtn = $("#emp-rec-save-btn");
      if (saveBtn) saveBtn.disabled = true;
      try {
        const isEdit = Boolean(f.elements.id.value);
        const wantsQidUpdate = mfa.isAal2 && (!isEdit || f.elements.update_qid.checked);
        const rawQid = wantsQidUpdate ? String(f.elements.qid_number.value || "").trim() : "";

        // Validate QID before creating/updating employee row so partial writes don't happen
        if (wantsQidUpdate && rawQid !== "" && !/^\d{11}$/.test(rawQid)) {
          throw new Error("QID number must be exactly 11 digits.");
        }

        const saved = await store.saveEmployee({
          id: f.elements.id.value || null,
          employee_code: f.elements.employee_code.value,
          user_id: f.elements.user_id.value || null,
          full_name_en: f.elements.full_name_en.value,
          full_name_ar: f.elements.full_name_ar.value,
          mobile: f.elements.mobile.value,
          nationality: f.elements.nationality.value,
          gender: f.elements.gender.value,
          job_title: f.elements.job_title.value,
          role: f.elements.role.value,
          joining_date: f.elements.joining_date.value,
          emergency_contact_name: f.elements.emergency_contact_name.value,
          emergency_contact_phone: f.elements.emergency_contact_phone.value,
        });
        // Preserve newly created ID so retrying after a photo or QID validation error updates this record cleanly
        f.elements.id.value = saved.id;
        if (db && (f.elements.is_tailor || f.elements.specialty)) {
          await db
            .from("employees")
            .update({
              is_tailor: Boolean(f.elements.is_tailor?.checked),
              specialty: String(f.elements.specialty?.value || "").trim().slice(0, 100),
            })
            .eq("id", saved.id);
        }
        $("#emp-rec-dlg-title").textContent = `Edit ${saved.full_name_en}`;

        const photoFile = f.elements.photo_file?.files?.[0];
        if (photoFile) {
          await store.uploadPhoto(saved.id, photoFile);
          f.elements.photo_file.value = "";
          photoCache.clear();
        }

        if (mfa.isAal2) {
          const dob = f.elements.date_of_birth.value || null;
          const exp = f.elements.qid_expiry_date.value || null;
          const reason = f.elements.sens_reason.value || "";
          if (wantsQidUpdate || dob || exp || isEdit) {
            await store.saveSensitive({
              employee_id: saved.id,
              qid_number: wantsQidUpdate ? (rawQid || null) : null,
              update_qid: wantsQidUpdate,
              qid_expiry_date: exp,
              date_of_birth: dob,
              reason,
            });
          }
        }

        purgeFormSensitiveInputs();
        $("#emp-rec-dlg")?.close();
        ctx?.say(isEdit ? "Employee record updated." : "Employee record created.");
        await refresh();
        if (ctx?.refreshHr) await ctx.refreshHr();
      } catch (err) {
        showErr(err);
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    // Deactivate dialog
    $("#emp-deact-close")?.addEventListener("click", () => $("#emp-deact-dlg")?.close());
    $("#emp-deact-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const res = await store.deactivateEmployee({
          employee_id: f.elements.employee_id.value,
          left_date: f.elements.left_date.value,
          reason: f.elements.reason.value,
        });
        $("#emp-deact-dlg")?.close();
        ctx?.say(
          res.login_disabled
            ? "Employee marked as Left and linked console login disabled. Also disable their account in Supabase Auth."
            : "Employee marked as Left. Historical records preserved."
        );
        await refresh();
      } catch (err) {
        showErr(err);
      }
    });

    // 2FA dialog
    $("#emp-mfa-close")?.addEventListener("click", () => {
      pendingEnroll = null;
      onMfaSuccess = null;
      $("#emp-mfa-dlg")?.close();
    });
    $("#emp-mfa-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const msg = $("#emp-mfa-msg");
      const btn = $("#emp-mfa-submit");
      if (btn) btn.disabled = true;
      if (msg) {
        msg.textContent = "";
        msg.classList.remove("is-error");
      }
      try {
        const factorId = pendingEnroll?.factorId || mfa.verifiedFactorId;
        await store.verifyTotp({ factorId, code: f.elements.code.value });
        f.reset();
        pendingEnroll = null;
        $("#emp-mfa-dlg")?.close();
        ctx?.say("2FA verified. Protected QID fields unlocked for this session.");
        await refresh();
        if (onMfaSuccess) {
          const cb = onMfaSuccess;
          onMfaSuccess = null;
          cb();
        }
      } catch (err) {
        if (msg) {
          msg.textContent = window.EMP_STORE.friendlyError(err);
          msg.classList.add("is-error");
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  window.EMP_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.EMP_STORE.create(ctx);
      bindEvents();
      return {
        refresh,
        clearSensitiveMemory,
        store,
      };
    },
  };
})();
