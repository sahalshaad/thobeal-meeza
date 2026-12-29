/* Employees & HR UI Controller
   Views: #my-attendance, #my-leave, #employees, #attendance, #leave, #salaries, #hr-audit
   No ID or bank account numbers stored. No invented labour law calculations. */
(() => {
  const money = (v) => (window.POS_PRINT ? window.POS_PRINT.money(v) : `QAR ${Number(v || 0).toFixed(2)}`);
  const fmtDate = (iso) => (window.POS_PRINT ? window.POS_PRINT.formatDate(iso) : String(iso || ""));
  const fmtMins = (m) => {
    if (m === null || m === undefined) return "—";
    const h = Math.floor(Number(m) / 60);
    const r = Number(m) % 60;
    return `${h}h ${String(r).padStart(2, "0")}m`;
  };
  const roleLabel = (r) =>
    r === "production_staff" ? "Production staff" : r ? r.charAt(0).toUpperCase() + r.slice(1) : "—";

  let ctx = null;
  let store = null;
  let data = {
    employees: [],
    attendance: [],
    corrections: [],
    leaveTypes: [],
    leaveBalances: [],
    leaveRequests: [],
    advances: [],
    salaries: [],
    auditLog: [],
  };
  let clockTimer = 0;
  let auditFilter = "";
  let leaveTab = "requests";
  let salaryTab = "records";
  let previewSlip = null;

  const isOwner = () => ctx?.getRole() === "owner";
  const isMgr = () => ctx?.getRole() === "manager";
  const showErr = (err) => ctx?.say(err?.message || String(err || "Action failed."), true);

  function syncBadges() {
    const corrBadge = $("#nav-att-pending-count");
    if (corrBadge) {
      const n = data.corrections.filter((c) => c.status === "pending").length;
      corrBadge.textContent = String(n);
      corrBadge.hidden = !(isOwner() || isMgr()) || n === 0;
    }
    const leaveBadge = $("#nav-leave-pending-count");
    if (leaveBadge) {
      const n = data.leaveRequests.filter((r) => r.status === "pending").length;
      leaveBadge.textContent = String(n);
      leaveBadge.hidden = !(isOwner() || isMgr()) || n === 0;
    }
  }

  function updateLiveClock() {
    const el = $("#hr-live-time");
    if (!el) return;
    el.textContent = new Date().toLocaleTimeString("en-GB", {
      timeZone: "Asia/Qatar",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  // --- 1. My Attendance (#my-attendance, all active roles) ---
  function renderMyAttendance() {
    const me = store.getCurrentUserId();
    const myLogs = data.attendance.filter((a) => a.user_id === me);
    const open = myLogs.find((a) => !a.check_out_at);
    const stateEl = $("#hr-clock-state");
    const btn = $("#hr-clock-btn");
    if (stateEl) {
      stateEl.textContent = open
        ? `Clocked in since ${fmtDate(open.check_in_at)}`
        : "Not clocked in right now";
    }
    if (btn) {
      btn.textContent = open ? "Clock out" : "Clock in";
      btn.dataset.mode = open ? "out" : "in";
    }

    const tbl = $("#hr-my-att-table");
    if (tbl) {
      tbl.innerHTML = myLogs.length
        ? `<thead><tr><th>Date</th><th>Clock in</th><th>Clock out</th><th>Total</th><th>Status</th><th>Action</th></tr></thead><tbody>` +
          myLogs
            .map(
              (a) => `<tr>
                <td class="admin-nowrap">${esc(a.work_date)}</td>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(a.check_in_at))}</td>
                <td dir="ltr" class="admin-nowrap">${a.check_out_at ? esc(fmtDate(a.check_out_at)) : "—"}</td>
                <td class="admin-nowrap">${fmtMins(a.total_minutes)}</td>
                <td><span class="admin-badge ${a.status === "corrected" ? "is-shown" : ""}">${esc(a.status)}</span></td>
                <td><button type="button" class="btn-outline" data-corr-att="${esc(a.id)}" style="min-height:36px;padding:0.25rem 0.7rem;font-size:0.7rem">Request correction</button></td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No attendance records yet. Use Clock in when your shift starts.</td></tr></tbody>`;
    }

    const myCorr = data.corrections.filter((c) => c.requested_by === me);
    const ct = $("#hr-my-corr-table");
    if (ct) {
      ct.innerHTML = myCorr.length
        ? `<thead><tr><th>Date</th><th>Requested times</th><th>Reason</th><th>Status</th></tr></thead><tbody>` +
          myCorr
            .map(
              (c) => `<tr>
                <td class="admin-nowrap">${esc(c.work_date)}</td>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(c.requested_check_in_at))} → ${c.requested_check_out_at ? esc(fmtDate(c.requested_check_out_at)) : "—"}</td>
                <td>${esc(c.reason)}${c.review_note ? `<br><small style="color:var(--ink-muted)">Review: ${esc(c.review_note)}</small>` : ""}</td>
                <td><span class="admin-badge ${c.status === "approved" ? "is-shown" : c.status === "rejected" ? "is-sold-out" : ""}">${esc(c.status)}</span></td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No correction requests submitted.</td></tr></tbody>`;
    }
  }

  // --- 2. My Leave (#my-leave, all active roles) ---
  function renderMyLeave() {
    const me = store.getCurrentUserId();
    const myBals = data.leaveBalances.filter((b) => b.user_id === me);
    const bt = $("#hr-my-bal-table");
    if (bt) {
      bt.innerHTML = myBals.length
        ? `<thead><tr><th>Leave type</th><th>Year</th><th>Entitled</th><th>Used</th><th>Remaining</th></tr></thead><tbody>` +
          myBals
            .map((b) => {
              const rem = Math.max(0, Number(b.entitled_days) - Number(b.used_days));
              return `<tr>
                <td><strong>${esc(b.leave_type_name)}</strong></td>
                <td class="admin-nowrap">${esc(b.year)}</td>
                <td class="admin-nowrap">${Number(b.entitled_days)} days</td>
                <td class="admin-nowrap">${Number(b.used_days)} days</td>
                <td class="admin-nowrap"><strong>${rem} days</strong></td>
              </tr>`;
            })
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No leave balances assigned yet. Ask the owner to set your annual leave balance.</td></tr></tbody>`;
    }

    const typeSel = $("#hr-lr-type");
    if (typeSel) {
      const activeTypes = data.leaveTypes.filter((lt) => lt.active !== false);
      typeSel.innerHTML = activeTypes.length
        ? activeTypes.map((lt) => `<option value="${esc(lt.id)}">${esc(lt.name)} (${lt.paid ? "paid" : "unpaid"})</option>`).join("")
        : `<option value="">No leave types created yet</option>`;
    }

    const myReqs = data.leaveRequests.filter((r) => r.user_id === me);
    const rt = $("#hr-my-leave-table");
    if (rt) {
      rt.innerHTML = myReqs.length
        ? `<thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th></tr></thead><tbody>` +
          myReqs
            .map(
              (r) => `<tr>
                <td><strong>${esc(r.leave_type_name)}</strong></td>
                <td class="admin-nowrap">${esc(r.start_date)} to ${esc(r.end_date)}</td>
                <td class="admin-nowrap">${Number(r.days_requested)}</td>
                <td>${esc(r.reason || "—")}${r.review_note ? `<br><small style="color:var(--ink-muted)">Review: ${esc(r.review_note)}</small>` : ""}</td>
                <td><span class="admin-badge ${r.status === "approved" ? "is-shown" : r.status === "rejected" ? "is-sold-out" : ""}">${esc(r.status)}</span></td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No leave requests submitted yet.</td></tr></tbody>`;
    }
  }

  // --- 3. Employees (#employees, Owner-only) ---
  function renderEmployees() {
    const tbl = $("#hr-emp-table");
    if (!tbl || !isOwner()) return;
    const activeCount = data.employees.filter((e) => e.active !== false).length;
    const leftCount = data.employees.length - activeCount;
    if ($("#hr-emp-stat-active")) $("#hr-emp-stat-active").textContent = String(activeCount);
    if ($("#hr-emp-stat-left")) $("#hr-emp-stat-left").textContent = String(leftCount);
    if ($("#hr-emp-stat-total")) $("#hr-emp-stat-total").textContent = String(data.employees.length);

    tbl.innerHTML = data.employees.length
      ? `<thead><tr><th>Employee</th><th>Role</th><th>Department</th><th>View Costs</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
        data.employees
          .map(
            (e) => `<tr>
              <td><strong>${esc(e.display_name || "—")}</strong>${e.job_title ? `<br><small style="color:var(--ink-muted)">${esc(e.job_title)}</small>` : ""}<br><code style="font-size:0.7rem">${esc(e.user_id)}</code></td>
              <td><span class="admin-badge ${e.role === "owner" ? "is-shown" : ""}">${esc(roleLabel(e.role))}</span></td>
              <td>${esc(e.department || "—")}</td>
              <td>${e.role === "owner" || e.can_view_costs ? "Yes" : "No"}</td>
              <td><span class="admin-badge ${e.active !== false ? "is-shown" : "is-sold-out"}">${e.active !== false ? "Active" : "Disabled"}</span>${e.terminated_at ? `<br><small style="color:var(--ink-muted)">Left ${esc(e.terminated_at)}</small>` : ""}</td>
              <td><div class="admin-row-actions admin-row-actions--compact">
                <button type="button" class="btn-outline" data-emp-edit="${esc(e.user_id)}">Edit</button>
                ${e.active !== false && e.user_id !== store.getCurrentUserId() ? `<button type="button" class="btn-outline" data-emp-disable="${esc(e.user_id)}">Disable</button>` : ""}
              </div></td>
            </tr>`
          )
          .join("") +
        `</tbody>`
      : `<tbody><tr><td class="admin-empty">No employees added yet.</td></tr></tbody>`;
  }

  function openEmployeeModal(emp = null) {
    const f = $("#hr-emp-form");
    if (!f) return;
    f.reset();
    $("#hr-emp-dlg-title").textContent = emp ? `Edit ${emp.display_name}` : "Add employee";
    f.elements.user_id.value = emp?.user_id || "";
    f.elements.user_id.readOnly = Boolean(emp);
    f.elements.display_name.value = emp?.display_name || "";
    f.elements.role.value = emp?.role || "production_staff";
    f.elements.job_title.value = emp?.job_title || "";
    f.elements.department.value = emp?.department || "";
    f.elements.work_phone.value = emp?.work_phone || "";
    f.elements.email_label.value = emp?.email_label || "";
    f.elements.hire_date.value = emp?.hire_date || "";
    f.elements.can_view_costs.checked = emp ? emp.role === "owner" || Boolean(emp.can_view_costs) : false;
    f.elements.max_discount_pct.value = emp ? emp.max_discount_pct : 0;
    f.elements.max_discount_qar.value = emp ? emp.max_discount_qar : 0;
    f.elements.active.checked = emp ? emp.active !== false : true;
    $("#hr-emp-dlg")?.showModal();
  }

  // --- 4. Team Attendance & Corrections (#attendance, Owner + Manager) ---
  function renderTeamAttendance() {
    if (!(isOwner() || isMgr())) return;
    const ct = $("#hr-corr-queue");
    if (ct) {
      const pending = data.corrections.filter((c) => c.status === "pending");
      ct.innerHTML = pending.length
        ? `<thead><tr><th>Employee</th><th>Date</th><th>Requested times</th><th>Reason</th><th>Actions</th></tr></thead><tbody>` +
          pending
            .map((c) => {
              const selfBlocked = !isOwner() && c.requested_by === store.getCurrentUserId();
              return `<tr>
                <td><strong>${esc(c.employee_name)}</strong></td>
                <td class="admin-nowrap">${esc(c.work_date)}</td>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(c.requested_check_in_at))} → ${c.requested_check_out_at ? esc(fmtDate(c.requested_check_out_at)) : "—"}</td>
                <td>${esc(c.reason)}</td>
                <td>${selfBlocked ? `<small style="color:var(--ink-muted)">Needs owner approval</small>` : `<div class="admin-row-actions admin-row-actions--compact">
                  <button type="button" class="btn-outline" data-corr-act="approved" data-corr-id="${esc(c.id)}">Approve</button>
                  <button type="button" class="btn-outline" data-corr-act="rejected" data-corr-id="${esc(c.id)}">Reject</button>
                </div>`}</td>
              </tr>`;
            })
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No pending attendance corrections.</td></tr></tbody>`;
    }

    const at = $("#hr-team-att-table");
    if (at) {
      at.innerHTML = data.attendance.length
        ? `<thead><tr><th>Employee</th><th>Date</th><th>Clock in</th><th>Clock out</th><th>Total</th><th>Status</th></tr></thead><tbody>` +
          data.attendance
            .map(
              (a) => `<tr>
                <td><strong>${esc(a.employee_name)}</strong></td>
                <td class="admin-nowrap">${esc(a.work_date)}</td>
                <td dir="ltr" class="admin-nowrap">${esc(fmtDate(a.check_in_at))}</td>
                <td dir="ltr" class="admin-nowrap">${a.check_out_at ? esc(fmtDate(a.check_out_at)) : "—"}</td>
                <td class="admin-nowrap">${fmtMins(a.total_minutes)}</td>
                <td><span class="admin-badge ${a.status === "corrected" ? "is-shown" : ""}">${esc(a.status)}</span></td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No team attendance logged yet.</td></tr></tbody>`;
    }
  }

  // --- 5. Leave Management (#leave, Owner + Manager; Types & Balances Owner only) ---
  function renderLeaveAdmin() {
    if (!(isOwner() || isMgr())) return;
    document.querySelectorAll("[data-hr-leave-tab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.hrLeaveTab === leaveTab));
    });
    document.querySelectorAll("[data-hr-leave-panel]").forEach((p) => {
      p.hidden = p.dataset.hrLeavePanel !== leaveTab;
    });

    const reqTbl = $("#hr-leave-req-table");
    if (reqTbl) {
      reqTbl.innerHTML = data.leaveRequests.length
        ? `<thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
          data.leaveRequests
            .map((r) => {
              const selfBlocked = !isOwner() && r.user_id === store.getCurrentUserId();
              return `<tr>
                <td><strong>${esc(r.employee_name)}</strong></td>
                <td>${esc(r.leave_type_name)}</td>
                <td class="admin-nowrap">${esc(r.start_date)} to ${esc(r.end_date)}</td>
                <td class="admin-nowrap">${Number(r.days_requested)}</td>
                <td>${esc(r.reason || "—")}</td>
                <td><span class="admin-badge ${r.status === "approved" ? "is-shown" : r.status === "rejected" ? "is-sold-out" : ""}">${esc(r.status)}</span></td>
                <td>${r.status !== "pending" ? "—" : selfBlocked ? `<small style="color:var(--ink-muted)">Needs owner</small>` : `<div class="admin-row-actions admin-row-actions--compact">
                  <button type="button" class="btn-outline" data-lv-act="approved" data-lv-id="${esc(r.id)}">Approve</button>
                  <button type="button" class="btn-outline" data-lv-act="rejected" data-lv-id="${esc(r.id)}">Reject</button>
                </div>`}</td>
              </tr>`;
            })
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No leave requests yet.</td></tr></tbody>`;
    }

    if (isOwner()) {
      const empSel = $("#hr-bal-emp");
      if (empSel) {
        empSel.innerHTML = data.employees.map((e) => `<option value="${esc(e.user_id)}">${esc(e.display_name)}</option>`).join("");
      }
      const ltSel = $("#hr-bal-type");
      if (ltSel) {
        ltSel.innerHTML = data.leaveTypes.length
          ? data.leaveTypes.map((lt) => `<option value="${esc(lt.id)}">${esc(lt.name)}</option>`).join("")
          : `<option value="">Add a leave type first</option>`;
      }
      const ltTbl = $("#hr-lt-table");
      if (ltTbl) {
        ltTbl.innerHTML = data.leaveTypes.length
          ? `<thead><tr><th>Leave type</th><th>Paid</th><th>Status</th></tr></thead><tbody>` +
            data.leaveTypes.map((lt) => `<tr><td><strong>${esc(lt.name)}</strong></td><td>${lt.paid ? "Paid" : "Unpaid"}</td><td>${lt.active !== false ? "Active" : "Inactive"}</td></tr>`).join("") +
            `</tbody>`
          : `<tbody><tr><td class="admin-empty">No leave types added yet.</td></tr></tbody>`;
      }
      const balTbl = $("#hr-bal-table");
      if (balTbl) {
        balTbl.innerHTML = data.leaveBalances.length
          ? `<thead><tr><th>Employee</th><th>Type</th><th>Year</th><th>Entitled</th><th>Used</th><th>Remaining</th></tr></thead><tbody>` +
            data.leaveBalances
              .map((b) => `<tr><td><strong>${esc(b.employee_name)}</strong></td><td>${esc(b.leave_type_name)}</td><td>${esc(b.year)}</td><td>${Number(b.entitled_days)}</td><td>${Number(b.used_days)}</td><td><strong>${Math.max(0, Number(b.entitled_days) - Number(b.used_days))}</strong></td></tr>`)
              .join("") +
            `</tbody>`
          : `<tbody><tr><td class="admin-empty">No balances configured yet.</td></tr></tbody>`;
      }
    }
  }

  // --- 6. Salaries, Advances & Payslips (#salaries, Owner-only) ---
  function renderSalaries() {
    if (!isOwner()) return;
    document.querySelectorAll("[data-hr-sal-tab]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.hrSalTab === salaryTab));
    });
    document.querySelectorAll("[data-hr-sal-panel]").forEach((p) => {
      p.hidden = p.dataset.hrSalPanel !== salaryTab;
    });

    const totalNet = data.salaries.reduce((a, s) => a + Number(s.net_pay || 0), 0);
    const paidNet = data.salaries.filter((s) => s.payment_status === "paid").reduce((a, s) => a + Number(s.net_pay || 0), 0);
    const openAdv = data.advances.reduce((a, x) => a + Math.max(0, Number(x.amount) - Number(x.recovered_amount || 0)), 0);
    if ($("#hr-sal-stat-total")) $("#hr-sal-stat-total").textContent = money(totalNet);
    if ($("#hr-sal-stat-paid")) $("#hr-sal-stat-paid").textContent = money(paidNet);
    if ($("#hr-sal-stat-adv")) $("#hr-sal-stat-adv").textContent = money(openAdv);

    const st = $("#hr-sal-table");
    if (st) {
      st.innerHTML = data.salaries.length
        ? `<thead><tr><th>Period / Employee</th><th>Basic + Allow. + OT</th><th>Deduct. / Adv.</th><th>Net Pay</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
          data.salaries
            .map(
              (s) => `<tr>
                <td><strong>${esc(s.employee_name)}</strong><br><small style="color:var(--ink-muted)" class="admin-nowrap">${esc(s.pay_period)}</small></td>
                <td dir="ltr" class="admin-nowrap">${money(Number(s.basic_pay) + Number(s.allowances) + Number(s.overtime_pay))}</td>
                <td dir="ltr" class="admin-nowrap">-${money(Number(s.deductions) + Number(s.advances_deducted))}</td>
                <td dir="ltr" class="admin-nowrap"><strong>${money(s.net_pay)}</strong></td>
                <td><span class="admin-badge ${s.payment_status === "paid" ? "is-shown" : ""}">${esc(s.payment_status)}</span></td>
                <td><div class="admin-row-actions admin-row-actions--compact">
                  <button type="button" class="btn-outline" data-sal-slip="${esc(s.id)}">Payslip</button>
                  <button type="button" class="btn-outline" data-sal-edit="${esc(s.id)}">Edit</button>
                </div></td>
              </tr>`
            )
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No salary records yet. Click "+ Add salary record" to enter manual QAR figures.</td></tr></tbody>`;
    }

    const at = $("#hr-adv-table");
    if (at) {
      at.innerHTML = data.advances.length
        ? `<thead><tr><th>Date</th><th>Employee</th><th>Amount</th><th>Recovered</th><th>Remaining</th><th>Method</th><th>Status</th></tr></thead><tbody>` +
          data.advances
            .map((a) => {
              const rem = Math.max(0, Number(a.amount) - Number(a.recovered_amount || 0));
              return `<tr>
                <td class="admin-nowrap">${esc(a.advance_date)}</td>
                <td><strong>${esc(a.employee_name)}</strong></td>
                <td dir="ltr" class="admin-nowrap">${money(a.amount)}</td>
                <td dir="ltr" class="admin-nowrap">${money(a.recovered_amount)}</td>
                <td dir="ltr" class="admin-nowrap"><strong>${money(rem)}</strong></td>
                <td>${esc(a.payment_method.replace("_", " "))}</td>
                <td><span class="admin-badge ${a.status === "recovered" ? "is-shown" : ""}">${esc(a.status)}</span></td>
              </tr>`;
            })
            .join("") +
          `</tbody>`
        : `<tbody><tr><td class="admin-empty">No advances recorded.</td></tr></tbody>`;
    }
  }

  function openSalaryModal(rec = null) {
    const f = $("#hr-sal-form");
    if (!f) return;
    f.reset();
    $("#hr-sal-dlg-title").textContent = rec ? `Edit salary (${rec.pay_period})` : "Add salary record";
    f.elements.id.value = rec?.id || "";
    f.elements.user_id.innerHTML = data.employees.map((e) => `<option value="${esc(e.user_id)}">${esc(e.display_name)}</option>`).join("");
    f.elements.user_id.value = rec?.user_id || data.employees[0]?.user_id || "";
    f.elements.user_id.disabled = Boolean(rec);
    f.elements.pay_period.value = rec?.pay_period || store.qatarToday().slice(0, 7);
    f.elements.pay_period.readOnly = Boolean(rec);
    f.elements.basic_pay.value = rec ? rec.basic_pay : "0.00";
    f.elements.allowances.value = rec ? rec.allowances : "0.00";
    f.elements.overtime_pay.value = rec ? rec.overtime_pay : "0.00";
    f.elements.overtime_note.value = rec?.overtime_note || "";
    f.elements.deductions.value = rec ? rec.deductions : "0.00";
    f.elements.advances_deducted.value = rec ? rec.advances_deducted : "0.00";
    f.elements.payment_status.value = rec?.payment_status || "draft";
    f.elements.payment_method.value = rec?.payment_method || "cash";
    f.elements.payment_date.value = rec?.payment_date || "";
    f.elements.notes.value = rec?.notes || "";
    syncSalaryAdvanceOptions(f.elements.user_id.value, rec?.advance_id || "");
    updateSalaryNetPreview();
    $("#hr-sal-dlg")?.showModal();
  }

  function syncSalaryAdvanceOptions(userId, selectedId = "") {
    const sel = $("#hr-sal-adv-id");
    if (!sel) return;
    const open = data.advances.filter((a) => a.user_id === userId && (a.status === "open" || a.id === selectedId));
    sel.innerHTML =
      `<option value="">None</option>` +
      open.map((a) => `<option value="${esc(a.id)}" ${a.id === selectedId ? "selected" : ""}>${esc(a.advance_date)} · Rem ${money(Number(a.amount) - Number(a.recovered_amount))}</option>`).join("");
  }

  function updateSalaryNetPreview() {
    const f = $("#hr-sal-form");
    if (!f) return;
    const net =
      Number(f.elements.basic_pay.value || 0) +
      Number(f.elements.allowances.value || 0) +
      Number(f.elements.overtime_pay.value || 0) -
      Number(f.elements.deductions.value || 0) -
      Number(f.elements.advances_deducted.value || 0);
    if ($("#hr-sal-net-preview")) $("#hr-sal-net-preview").textContent = money(net);
  }

  function openPayslipModal(rec) {
    previewSlip = rec;
    const emp = data.employees.find((e) => e.user_id === rec.user_id) || {};
    const lang = $("#hr-slip-lang")?.value || "bilingual";
    $("#hr-slip-preview").innerHTML = window.POS_PRINT.buildPayslipHtml(rec, emp, { lang });
    $("#hr-slip-dlg")?.showModal();
  }

  const fmtAuditObj = (obj) => {
    if (!obj || typeof obj !== "object") return "";
    return Object.entries(obj)
      .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v === null || v === undefined ? "—" : v}`)
      .join(", ");
  };

  // --- 7. HR Audit Log (#hr-audit, Owner-only) ---
  function renderAudit() {
    const tbl = $("#hr-audit-table");
    if (!tbl || !isOwner()) return;
    const list = data.auditLog.filter((a) => !auditFilter || a.entity_type === auditFilter);
    tbl.innerHTML = list.length
      ? `<thead><tr><th>When</th><th>Category</th><th>Action</th><th>Employee</th><th>By</th><th>Changes / Reason</th></tr></thead><tbody>` +
        list
          .map(
            (a) => `<tr>
              <td dir="ltr" class="admin-nowrap">${esc(fmtDate(a.created_at))}</td>
              <td><span class="admin-badge">${esc(a.entity_type)}</span></td>
              <td class="admin-nowrap"><strong>${esc(a.action.replace(/_/g, " "))}</strong></td>
              <td>${esc(a.target_name)}</td>
              <td>${esc(a.actor_name)}</td>
              <td style="max-width:340px;overflow-wrap:anywhere"><small>${a.old_data ? `From: ${esc(fmtAuditObj(a.old_data))}<br>` : ""}${a.new_data ? `To: ${esc(fmtAuditObj(a.new_data))}` : ""}${a.reason ? `<br>Note: ${esc(a.reason)}` : ""}</small></td>
            </tr>`
          )
          .join("") +
        `</tbody>`
      : `<tbody><tr><td class="admin-empty">No audit entries recorded yet.</td></tr></tbody>`;
  }

  async function refresh() {
    if (!store) return;
    try {
      data = await store.loadAll();
      renderMyAttendance();
      renderMyLeave();
      renderEmployees();
      renderTeamAttendance();
      renderLeaveAdmin();
      renderSalaries();
      renderAudit();
      syncBadges();
    } catch (err) {
      showErr(err);
    }
  }

  const toQatarInput = (iso) => {
    if (!iso) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(iso));
    const get = (t) => parts.find((p) => p.type === t)?.value || "00";
    const hh = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")}T${hh}:${get("minute")}`;
  };
  const fromQatarInput = (val) => (val ? new Date(`${val}:00+03:00`).toISOString() : null);

  function bindEvents() {
    if (!clockTimer) {
      updateLiveClock();
      clockTimer = window.setInterval(updateLiveClock, 1000);
    }

    // Clock in/out
    $("#hr-clock-btn")?.addEventListener("click", async () => {
      const btn = $("#hr-clock-btn");
      const note = $("#hr-clock-note")?.value || "";
      try {
        if (btn.dataset.mode === "out") {
          await store.clockOut(note);
          ctx.say("Clocked out.");
        } else {
          await store.clockIn(note);
          ctx.say("Clocked in.");
        }
        if ($("#hr-clock-note")) $("#hr-clock-note").value = "";
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Attendance correction request
    $("#hr-my-att-table")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-corr-att]");
      if (!btn) return;
      const att = data.attendance.find((a) => a.id === btn.dataset.corrAtt);
      if (!att) return;
      const f = $("#hr-corr-form");
      f.reset();
      f.elements.attendance_id.value = att.id;
      f.elements.work_date.value = att.work_date;
      f.elements.requested_check_in_at.value = toQatarInput(att.check_in_at);
      f.elements.requested_check_out_at.value = att.check_out_at ? toQatarInput(att.check_out_at) : "";
      $("#hr-corr-dlg")?.showModal();
    });
    $("#hr-corr-new-btn")?.addEventListener("click", () => {
      const f = $("#hr-corr-form");
      f.reset();
      f.elements.attendance_id.value = "";
      f.elements.work_date.value = store.qatarToday();
      $("#hr-corr-dlg")?.showModal();
    });
    $("#hr-corr-close")?.addEventListener("click", () => $("#hr-corr-dlg")?.close());
    $("#hr-corr-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.requestCorrection({
          attendance_id: f.elements.attendance_id.value || null,
          work_date: f.elements.work_date.value,
          requested_check_in_at: fromQatarInput(f.elements.requested_check_in_at.value),
          requested_check_out_at: fromQatarInput(f.elements.requested_check_out_at.value),
          reason: f.elements.reason.value,
        });
        $("#hr-corr-dlg")?.close();
        ctx.say("Correction request sent for approval.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Leave request
    $("#hr-lr-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.submitLeaveRequest({
          leave_type_id: f.elements.leave_type_id.value,
          start_date: f.elements.start_date.value,
          end_date: f.elements.end_date.value,
          days_requested: f.elements.days_requested.value,
          reason: f.elements.reason.value,
        });
        f.reset();
        ctx.say("Leave request submitted.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Employees CRUD & Disable
    $("#hr-add-emp-btn")?.addEventListener("click", () => openEmployeeModal(null));
    $("#hr-emp-close")?.addEventListener("click", () => $("#hr-emp-dlg")?.close());
    $("#hr-dis-close")?.addEventListener("click", () => $("#hr-dis-dlg")?.close());
    $("#hr-emp-table")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-emp-edit]");
      const disBtn = e.target.closest("[data-emp-disable]");
      if (editBtn) openEmployeeModal(data.employees.find((x) => x.user_id === editBtn.dataset.empEdit));
      else if (disBtn) {
        const emp = data.employees.find((x) => x.user_id === disBtn.dataset.empDisable);
        if (!emp) return;
        const df = $("#hr-dis-form");
        df.reset();
        df.elements.user_id.value = emp.user_id;
        $("#hr-dis-sub").textContent = `Disable console access for ${emp.display_name}. Records are preserved; also disable their login in Supabase Auth.`;
        $("#hr-dis-dlg")?.showModal();
      }
    });
    $("#hr-emp-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveEmployee({
          user_id: f.elements.user_id.value,
          display_name: f.elements.display_name.value,
          role: f.elements.role.value,
          job_title: f.elements.job_title.value,
          department: f.elements.department.value,
          work_phone: f.elements.work_phone.value,
          email_label: f.elements.email_label.value,
          hire_date: f.elements.hire_date.value || null,
          can_view_costs: f.elements.can_view_costs.checked,
          max_discount_pct: f.elements.max_discount_pct.value,
          max_discount_qar: f.elements.max_discount_qar.value,
          active: f.elements.active.checked,
        });
        $("#hr-emp-dlg")?.close();
        ctx.say("Employee profile saved.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#hr-dis-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.disableEmployee({ user_id: f.elements.user_id.value, reason: f.elements.reason.value });
        $("#hr-dis-dlg")?.close();
        ctx.say("Employee access disabled.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Review corrections
    $("#hr-corr-queue")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-corr-act]");
      if (!btn) return;
      try {
        await store.reviewCorrection({ correction_id: btn.dataset.corrId, decision: btn.dataset.corrAct, note: "" });
        ctx.say(`Attendance correction ${btn.dataset.corrAct}.`);
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Leave Admin
    document.querySelectorAll("[data-hr-leave-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        leaveTab = btn.dataset.hrLeaveTab;
        renderLeaveAdmin();
      });
    });
    $("#hr-leave-req-table")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-lv-act]");
      if (!btn) return;
      try {
        await store.reviewLeaveRequest({ request_id: btn.dataset.lvId, decision: btn.dataset.lvAct, note: "" });
        ctx.say(`Leave request ${btn.dataset.lvAct}.`);
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#hr-lt-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveLeaveType({ name: f.elements.name.value, paid: f.elements.paid.checked, active: true });
        f.reset();
        ctx.say("Leave type added.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#hr-bal-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.setLeaveBalance({
          user_id: f.elements.user_id.value,
          leave_type_id: f.elements.leave_type_id.value,
          year: f.elements.year.value,
          entitled_days: f.elements.entitled_days.value,
        });
        ctx.say("Leave balance saved.");
        await refresh();
      } catch (err) { showErr(err); }
    });

    // Salaries & Advances
    document.querySelectorAll("[data-hr-sal-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        salaryTab = btn.dataset.hrSalTab;
        renderSalaries();
      });
    });
    $("#hr-add-sal-btn")?.addEventListener("click", () => openSalaryModal(null));
    $("#hr-sal-close")?.addEventListener("click", () => $("#hr-sal-dlg")?.close());
    $("#hr-sal-form")?.addEventListener("input", updateSalaryNetPreview);
    $("#hr-sal-user")?.addEventListener("change", (e) => syncSalaryAdvanceOptions(e.target.value));
    $("#hr-sal-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.saveSalaryRecord({
          id: f.elements.id.value || null,
          user_id: f.elements.user_id.value,
          pay_period: f.elements.pay_period.value,
          basic_pay: f.elements.basic_pay.value,
          allowances: f.elements.allowances.value,
          overtime_pay: f.elements.overtime_pay.value,
          overtime_note: f.elements.overtime_note.value,
          deductions: f.elements.deductions.value,
          advances_deducted: f.elements.advances_deducted.value,
          advance_id: f.elements.advance_id.value || null,
          payment_status: f.elements.payment_status.value,
          payment_method: f.elements.payment_method.value,
          payment_date: f.elements.payment_date.value || null,
          notes: f.elements.notes.value,
        });
        $("#hr-sal-dlg")?.close();
        ctx.say("Salary record saved.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#hr-sal-table")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-sal-edit]");
      const slipBtn = e.target.closest("[data-sal-slip]");
      if (editBtn) openSalaryModal(data.salaries.find((x) => x.id === editBtn.dataset.salEdit));
      else if (slipBtn) openPayslipModal(data.salaries.find((x) => x.id === slipBtn.dataset.salSlip));
    });
    $("#hr-adv-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await store.recordAdvance({
          user_id: f.elements.user_id.value,
          amount: f.elements.amount.value,
          payment_method: f.elements.payment_method.value,
          advance_date: f.elements.advance_date.value,
          note: f.elements.note.value,
        });
        f.reset();
        ctx.say("Advance recorded.");
        await refresh();
      } catch (err) { showErr(err); }
    });
    $("#hr-adv-emp")?.addEventListener("focus", (e) => {
      if (!e.target.options.length) {
        e.target.innerHTML = data.employees.map((x) => `<option value="${esc(x.user_id)}">${esc(x.display_name)}</option>`).join("");
      }
    });
    $("#hr-slip-close")?.addEventListener("click", () => $("#hr-slip-dlg")?.close());
    $("#hr-slip-lang")?.addEventListener("change", () => {
      if (previewSlip) openPayslipModal(previewSlip);
    });
    $("#hr-slip-print")?.addEventListener("click", () => {
      if (!previewSlip) return;
      const emp = data.employees.find((e) => e.user_id === previewSlip.user_id) || {};
      window.POS_PRINT.printPayslip(previewSlip, emp, { lang: $("#hr-slip-lang")?.value || "bilingual" });
    });

    // Audit filters
    $("#hr-audit-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-audit-filter]");
      if (!btn) return;
      auditFilter = btn.dataset.auditFilter || "";
      $("#hr-audit-filters").querySelectorAll("[data-audit-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderAudit();
    });
  }

  window.HR_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = window.HR_STORE.create(ctx);
      bindEvents();
      return {
        refresh: async () => {
          await refresh();
          const advSel = $("#hr-adv-emp");
          if (advSel && isOwner()) {
            advSel.innerHTML = data.employees.map((x) => `<option value="${esc(x.user_id)}">${esc(x.display_name)}</option>`).join("");
          }
          const balYr = $("#hr-bal-year");
          if (balYr && !balYr.value) balYr.value = store.qatarToday().slice(0, 4);
          const advDate = $("#hr-adv-date");
          if (advDate && !advDate.value) advDate.value = store.qatarToday();
        },
        store,
      };
    },
  };
})();
