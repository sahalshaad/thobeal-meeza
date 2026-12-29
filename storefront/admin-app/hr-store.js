/* Employees & HR Data Adapter — Supabase RPCs or strict local engine (!db).
   Enforces identical security rules in both modes:
   - Roles: owner, manager, cashier, production_staff (disabled active=false immediately revokes access).
   - Privacy: NO national ID / QID / passport / visa / IBAN / bank account fields anywhere.
   - NO invented labour law formulas: net_pay = basic + allowances + overtime - deductions - advances_deducted.
   - Staff see ONLY their own records; salaries, advances & hr_audit_log are strictly Owner-only.
   - Managers cannot self-approve their own attendance corrections or leave requests.
   - Salaries kept separate from shop Expenses / Daily Cash (no double-counting). */
(() => {
  const KEYS = {
    staff: "tam_demo_staff_profiles",
    attendance: "tam_demo_attendance_logs",
    corrections: "tam_demo_attendance_corrections",
    leaveTypes: "tam_demo_leave_types",
    leaveBalances: "tam_demo_leave_balances",
    leaveRequests: "tam_demo_leave_requests",
    advances: "tam_demo_salary_advances",
    salaries: "tam_demo_salary_records",
    audit: "tam_demo_hr_audit_log",
  };

  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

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
      throw new Error("Browser storage is full. Clear old local test data to continue.");
    }
  }

  function appendAuditLocal(entry) {
    const list = read(KEYS.audit, []);
    list.unshift({
      id: `aud-${crypto.randomUUID()}`,
      entity_type: entry.entity_type,
      entity_id: entry.entity_id || null,
      target_user_id: entry.target_user_id || null,
      action: entry.action,
      old_data: entry.old_data || null,
      new_data: entry.new_data || null,
      reason: String(entry.reason || "").trim().slice(0, 300),
      actor_user_id: entry.actor_user_id || "",
      created_at: new Date().toISOString(),
    });
    write(KEYS.audit, list);
  }

  function defaultLocalProfiles() {
    return [
      { user_id: "demo-owner", display_name: "Test Owner", role: "owner", job_title: "Owner", department: "Management", can_view_costs: true, max_discount_pct: 100, max_discount_qar: 999999.99, active: true },
      { user_id: "demo-manager-costs", display_name: "Test Manager (Costs)", role: "manager", job_title: "Store Manager", department: "Operations", can_view_costs: true, max_discount_pct: 0, max_discount_qar: 0, active: true },
      { user_id: "demo-manager-ops", display_name: "Test Manager (No Costs)", role: "manager", job_title: "Production Manager", department: "Production", can_view_costs: false, max_discount_pct: 0, max_discount_qar: 0, active: true },
      { user_id: "demo-cashier", display_name: "Test Cashier", role: "cashier", job_title: "Counter Cashier", department: "Sales", can_view_costs: false, max_discount_pct: 10, max_discount_qar: 50, active: true },
      { user_id: "demo-prod", display_name: "Test Production Staff", role: "production_staff", job_title: "Tailor / Finisher", department: "Production", can_view_costs: false, max_discount_pct: 0, max_discount_qar: 0, active: true },
    ];
  }

  function ensureLocalProfiles() {
    const stored = read(KEYS.staff, []);
    if (stored.length) return stored;
    return defaultLocalProfiles();
  }

  function createLocalStore(ctx) {
    const uid = () => ctx.getUserId?.() || `demo-${ctx.getRole()}`;
    const role = () => ctx.getRole();
    const activeOk = () => {
      const me = ensureLocalProfiles().find((p) => p.user_id === uid());
      if (me && me.active === false) return false;
      return ["owner", "manager", "cashier", "production_staff"].includes(role());
    };
    const requireActive = () => {
      if (!activeOk()) throw new Error("ACCOUNT_DISABLED: This employee account has been disabled.");
    };
    const requireOwner = () => {
      requireActive();
      if (role() !== "owner") throw new Error("OWNER_ONLY: Restricted to the Owner.");
    };
    const requireMgrOrOwner = () => {
      requireActive();
      if (!["owner", "manager"].includes(role())) throw new Error("MANAGER_OR_OWNER_ONLY: Requires Manager or Owner access.");
    };

    return {
      qatarToday,
      getCurrentUserId: uid,

      async loadAll() {
        requireActive();
        const r = role();
        const me = uid();
        const allStaff = ensureLocalProfiles();
        const isOwner = r === "owner";
        const isMgr = r === "manager";

        const employees = isOwner || isMgr ? allStaff : allStaff.filter((s) => s.user_id === me);
        const allAtt = read(KEYS.attendance, []);
        const allCorr = read(KEYS.corrections, []);
        const leaveTypes = read(KEYS.leaveTypes, []);
        const allBal = read(KEYS.leaveBalances, []);
        const allReq = read(KEYS.leaveRequests, []);

        const empMap = new Map(allStaff.map((s) => [s.user_id, s.display_name || s.user_id]));
        const ltMap = new Map(leaveTypes.map((lt) => [lt.id, lt.name]));

        const attendance = (isOwner || isMgr ? allAtt : allAtt.filter((a) => a.user_id === me)).map((a) => ({
          ...a,
          employee_name: empMap.get(a.user_id) || a.user_id,
        }));
        const corrections = (isOwner || isMgr ? allCorr : allCorr.filter((c) => c.requested_by === me)).map((c) => ({
          ...c,
          employee_name: empMap.get(c.requested_by) || c.requested_by,
        }));
        const leaveBalances = (isOwner || isMgr ? allBal : allBal.filter((b) => b.user_id === me)).map((b) => ({
          ...b,
          employee_name: empMap.get(b.user_id) || b.user_id,
          leave_type_name: ltMap.get(b.leave_type_id) || "—",
        }));
        const leaveRequests = (isOwner || isMgr ? allReq : allReq.filter((lr) => lr.user_id === me)).map((lr) => ({
          ...lr,
          employee_name: empMap.get(lr.user_id) || lr.user_id,
          leave_type_name: ltMap.get(lr.leave_type_id) || "—",
        }));

        return {
          employees,
          attendance,
          corrections,
          leaveTypes,
          leaveBalances,
          leaveRequests,
          advances: isOwner ? read(KEYS.advances, []).map((x) => ({ ...x, employee_name: empMap.get(x.user_id) || x.user_id })) : [],
          salaries: isOwner ? read(KEYS.salaries, []).map((x) => ({ ...x, employee_name: empMap.get(x.user_id) || x.user_id })) : [],
          auditLog: isOwner
            ? read(KEYS.audit, []).map((x) => ({
                ...x,
                target_name: empMap.get(x.target_user_id) || x.target_user_id || "—",
                actor_name: empMap.get(x.actor_user_id) || x.actor_user_id || "—",
              }))
            : [],
        };
      },

      async saveEmployee(input) {
        requireOwner();
        const userId = String(input.user_id || "").trim();
        const name = String(input.display_name || "").trim();
        const nextRole = String(input.role || "").trim();
        if (!userId) throw new Error("User ID is required.");
        if (!name) throw new Error("Employee name is required.");
        if (!["owner", "manager", "cashier", "production_staff"].includes(nextRole)) throw new Error("INVALID_ROLE");

        const list = ensureLocalProfiles();
        const idx = list.findIndex((s) => s.user_id === userId);
        const old = idx >= 0 ? structuredClone(list[idx]) : null;
        const row = {
          user_id: userId,
          display_name: name.slice(0, 100),
          role: nextRole,
          job_title: String(input.job_title || "").trim().slice(0, 80),
          department: String(input.department || "").trim().slice(0, 80),
          work_phone: String(input.work_phone || "").trim().slice(0, 30),
          email_label: String(input.email_label || "").trim().slice(0, 120),
          hire_date: input.hire_date || null,
          terminated_at: input.active === false ? old?.terminated_at || qatarToday() : null,
          termination_reason: input.active === false ? old?.termination_reason || "" : "",
          can_view_costs: nextRole === "owner" ? true : nextRole === "manager" ? Boolean(input.can_view_costs) : false,
          max_discount_pct: round2(Math.max(0, Math.min(100, Number(input.max_discount_pct || 0)))),
          max_discount_qar: round2(Math.max(0, Number(input.max_discount_qar || 0))),
          active: input.active !== false,
          updated_at: new Date().toISOString(),
        };
        if (idx >= 0) list[idx] = row;
        else list.push(row);
        write(KEYS.staff, list);

        appendAuditLocal({
          entity_type: "role",
          target_user_id: userId,
          action: old ? "role_updated" : "profile_created",
          old_data: old ? { role: old.role, can_view_costs: old.can_view_costs, active: old.active, max_discount_pct: old.max_discount_pct, max_discount_qar: old.max_discount_qar } : null,
          new_data: { role: row.role, can_view_costs: row.can_view_costs, active: row.active, max_discount_pct: row.max_discount_pct, max_discount_qar: row.max_discount_qar },
          actor_user_id: uid(),
        });
        return row;
      },

      async disableEmployee({ user_id, reason }) {
        requireOwner();
        if (user_id === uid()) throw new Error("CANNOT_DISABLE_SELF");
        if (!String(reason || "").trim()) throw new Error("REASON_REQUIRED");
        const list = ensureLocalProfiles();
        const emp = list.find((s) => s.user_id === user_id);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        const old = { role: emp.role, active: emp.active };
        emp.active = false;
        emp.terminated_at = qatarToday();
        emp.termination_reason = String(reason).trim().slice(0, 300);
        emp.updated_at = new Date().toISOString();
        write(KEYS.staff, list);
        appendAuditLocal({
          entity_type: "role",
          target_user_id: user_id,
          action: "access_disabled",
          old_data: old,
          new_data: { role: emp.role, active: false, terminated_at: emp.terminated_at },
          reason,
          actor_user_id: uid(),
        });
        return { user_id, active: false };
      },

      async clockIn(note = "") {
        requireActive();
        const logs = read(KEYS.attendance, []);
        if (logs.some((a) => a.user_id === uid() && !a.check_out_at)) throw new Error("ALREADY_CLOCKED_IN");
        const nowIso = new Date().toISOString();
        const row = {
          id: `att-${crypto.randomUUID()}`,
          user_id: uid(),
          work_date: qatarToday(),
          check_in_at: nowIso,
          check_out_at: null,
          total_minutes: null,
          status: "open",
          note: String(note || "").trim().slice(0, 300),
          created_at: nowIso,
        };
        logs.unshift(row);
        write(KEYS.attendance, logs);
        appendAuditLocal({ entity_type: "attendance", entity_id: row.id, target_user_id: uid(), action: "clock_in", new_data: { work_date: row.work_date, check_in_at: nowIso }, reason: note, actor_user_id: uid() });
        return row;
      },

      async clockOut(note = "") {
        requireActive();
        const logs = read(KEYS.attendance, []);
        const row = logs.find((a) => a.user_id === uid() && !a.check_out_at);
        if (!row) throw new Error("NOT_CLOCKED_IN");
        const nowIso = new Date().toISOString();
        const mins = Math.max(0, Math.round((new Date(nowIso) - new Date(row.check_in_at)) / 60000));
        row.check_out_at = nowIso;
        row.total_minutes = mins;
        row.status = "completed";
        if (String(note || "").trim()) row.note = String(note).trim().slice(0, 300);
        write(KEYS.attendance, logs);
        appendAuditLocal({ entity_type: "attendance", entity_id: row.id, target_user_id: uid(), action: "clock_out", old_data: { check_in_at: row.check_in_at, check_out_at: null }, new_data: { check_in_at: row.check_in_at, check_out_at: nowIso, total_minutes: mins }, reason: note, actor_user_id: uid() });
        return row;
      },

      async requestCorrection({ attendance_id, work_date, requested_check_in_at, requested_check_out_at, reason }) {
        requireActive();
        if (!String(reason || "").trim()) throw new Error("REASON_REQUIRED");
        if (requested_check_out_at && new Date(requested_check_out_at) < new Date(requested_check_in_at)) throw new Error("INVALID_TIME_RANGE");
        if (attendance_id) {
          const att = read(KEYS.attendance, []).find((a) => a.id === attendance_id);
          if (!att || att.user_id !== uid()) throw new Error("ATTENDANCE_NOT_OWNED");
        }
        const list = read(KEYS.corrections, []);
        const row = {
          id: `cor-${crypto.randomUUID()}`,
          attendance_id: attendance_id || null,
          requested_by: uid(),
          work_date,
          requested_check_in_at,
          requested_check_out_at: requested_check_out_at || null,
          reason: String(reason).trim().slice(0, 300),
          status: "pending",
          reviewed_by: null,
          reviewed_at: null,
          review_note: "",
          created_at: new Date().toISOString(),
        };
        list.unshift(row);
        write(KEYS.corrections, list);
        appendAuditLocal({ entity_type: "attendance", entity_id: row.id, target_user_id: uid(), action: "correction_requested", new_data: { work_date, check_in: requested_check_in_at, check_out: requested_check_out_at }, reason, actor_user_id: uid() });
        return row;
      },

      async reviewCorrection({ correction_id, decision, note }) {
        requireMgrOrOwner();
        if (!["approved", "rejected"].includes(decision)) throw new Error("INVALID_DECISION");
        const corrs = read(KEYS.corrections, []);
        const c = corrs.find((x) => x.id === correction_id);
        if (!c) throw new Error("CORRECTION_NOT_FOUND");
        if (c.status !== "pending") throw new Error("ALREADY_REVIEWED");
        if (role() !== "owner" && c.requested_by === uid()) throw new Error("CANNOT_SELF_APPROVE: Managers cannot approve their own attendance correction.");

        let oldAtt = null;
        let attId = c.attendance_id;
        let mins = null;
        if (decision === "approved") {
          const logs = read(KEYS.attendance, []);
          mins = c.requested_check_out_at ? Math.max(0, Math.round((new Date(c.requested_check_out_at) - new Date(c.requested_check_in_at)) / 60000)) : null;
          if (c.attendance_id) {
            const att = logs.find((a) => a.id === c.attendance_id);
            if (att) {
              oldAtt = { check_in_at: att.check_in_at, check_out_at: att.check_out_at, status: att.status };
              att.work_date = c.work_date;
              att.check_in_at = c.requested_check_in_at;
              att.check_out_at = c.requested_check_out_at;
              att.total_minutes = mins;
              att.status = "corrected";
            }
          } else {
            attId = `att-${crypto.randomUUID()}`;
            logs.unshift({
              id: attId,
              user_id: c.requested_by,
              work_date: c.work_date,
              check_in_at: c.requested_check_in_at,
              check_out_at: c.requested_check_out_at,
              total_minutes: mins,
              status: "corrected",
              note: `Approved correction: ${c.reason.slice(0, 220)}`,
              created_at: new Date().toISOString(),
            });
          }
          write(KEYS.attendance, logs);
        }

        c.status = decision;
        c.reviewed_by = uid();
        c.reviewed_at = new Date().toISOString();
        c.review_note = String(note || "").trim().slice(0, 300);
        write(KEYS.corrections, corrs);
        appendAuditLocal({
          entity_type: "attendance",
          entity_id: attId || correction_id,
          target_user_id: c.requested_by,
          action: `correction_${decision}`,
          old_data: oldAtt,
          new_data: { work_date: c.work_date, check_in_at: c.requested_check_in_at, check_out_at: c.requested_check_out_at, total_minutes: mins },
          reason: note || c.reason,
          actor_user_id: uid(),
        });
        return c;
      },

      async saveLeaveType({ id, name, paid, active }) {
        requireOwner();
        const nm = String(name || "").trim();
        if (!nm) throw new Error("Leave type name is required.");
        const list = read(KEYS.leaveTypes, []);
        const idx = id ? list.findIndex((t) => t.id === id) : -1;
        const row = { id: idx >= 0 ? list[idx].id : `lt-${crypto.randomUUID()}`, name: nm.slice(0, 60), paid: paid !== false, active: active !== false };
        if (idx >= 0) list[idx] = row;
        else list.push(row);
        write(KEYS.leaveTypes, list);
        return row;
      },

      async setLeaveBalance({ user_id, leave_type_id, year, entitled_days }) {
        requireOwner();
        const days = round2(Number(entitled_days));
        if (days < 0) throw new Error("INVALID_DAYS");
        const list = read(KEYS.leaveBalances, []);
        const idx = list.findIndex((b) => b.user_id === user_id && b.leave_type_id === leave_type_id && Number(b.year) === Number(year));
        const oldDays = idx >= 0 ? list[idx].entitled_days : null;
        if (idx >= 0) {
          list[idx].entitled_days = days;
          list[idx].updated_at = new Date().toISOString();
        } else {
          list.push({ user_id, leave_type_id, year: Number(year), entitled_days: days, used_days: 0, updated_at: new Date().toISOString() });
        }
        write(KEYS.leaveBalances, list);
        appendAuditLocal({ entity_type: "leave", entity_id: leave_type_id, target_user_id: user_id, action: "balance_set", old_data: oldDays !== null ? { year: Number(year), entitled_days: oldDays } : null, new_data: { year: Number(year), entitled_days: days }, actor_user_id: uid() });
      },

      async submitLeaveRequest({ leave_type_id, start_date, end_date, days_requested, reason }) {
        requireActive();
        const days = round2(Number(days_requested));
        if (!leave_type_id) throw new Error("Select a leave type.");
        if (end_date < start_date) throw new Error("INVALID_DATE_RANGE");
        if (days <= 0) throw new Error("INVALID_DAYS");
        const list = read(KEYS.leaveRequests, []);
        const row = {
          id: `lr-${crypto.randomUUID()}`,
          user_id: uid(),
          leave_type_id,
          start_date,
          end_date,
          days_requested: days,
          reason: String(reason || "").trim().slice(0, 400),
          status: "pending",
          reviewed_by: null,
          reviewed_at: null,
          review_note: "",
          created_at: new Date().toISOString(),
        };
        list.unshift(row);
        write(KEYS.leaveRequests, list);
        appendAuditLocal({ entity_type: "leave", entity_id: row.id, target_user_id: uid(), action: "leave_requested", new_data: { start_date, end_date, days }, reason, actor_user_id: uid() });
        return row;
      },

      async reviewLeaveRequest({ request_id, decision, note }) {
        requireMgrOrOwner();
        if (!["approved", "rejected"].includes(decision)) throw new Error("INVALID_DECISION");
        const reqs = read(KEYS.leaveRequests, []);
        const req = reqs.find((x) => x.id === request_id);
        if (!req) throw new Error("REQUEST_NOT_FOUND");
        if (req.status !== "pending") throw new Error("ALREADY_REVIEWED");
        if (role() !== "owner" && req.user_id === uid()) throw new Error("CANNOT_SELF_APPROVE: Managers cannot approve their own leave request.");

        if (decision === "approved") {
          const year = Number(String(req.start_date).slice(0, 4));
          const bals = read(KEYS.leaveBalances, []);
          const bal = bals.find((b) => b.user_id === req.user_id && b.leave_type_id === req.leave_type_id && Number(b.year) === year);
          if (!bal) throw new Error("LEAVE_BALANCE_NOT_SET: Owner must set an annual balance first.");
          if (round2(Number(bal.used_days) + Number(req.days_requested)) > round2(Number(bal.entitled_days))) {
            throw new Error(`INSUFFICIENT_LEAVE_BALANCE: Remaining ${round2(bal.entitled_days - bal.used_days)} days`);
          }
          bal.used_days = round2(Number(bal.used_days) + Number(req.days_requested));
          write(KEYS.leaveBalances, bals);
        }

        req.status = decision;
        req.reviewed_by = uid();
        req.reviewed_at = new Date().toISOString();
        req.review_note = String(note || "").trim().slice(0, 300);
        write(KEYS.leaveRequests, reqs);
        appendAuditLocal({ entity_type: "leave", entity_id: request_id, target_user_id: req.user_id, action: `leave_${decision}`, old_data: { status: "pending" }, new_data: { status: decision, days: req.days_requested }, reason: note, actor_user_id: uid() });
        return req;
      },

      async recordAdvance({ user_id, amount, payment_method, advance_date, note }) {
        requireOwner();
        const amt = round2(Number(amount));
        if (amt <= 0) throw new Error("INVALID_AMOUNT");
        if (!["cash", "card", "bank_transfer"].includes(payment_method)) throw new Error("INVALID_PAYMENT_METHOD");
        const list = read(KEYS.advances, []);
        const row = {
          id: `adv-${crypto.randomUUID()}`,
          user_id,
          advance_date: advance_date || qatarToday(),
          amount: amt,
          recovered_amount: 0,
          payment_method,
          note: String(note || "").trim().slice(0, 300),
          status: "open",
          created_by: uid(),
          created_at: new Date().toISOString(),
        };
        list.unshift(row);
        write(KEYS.advances, list);
        appendAuditLocal({ entity_type: "advance", entity_id: row.id, target_user_id: user_id, action: "advance_created", new_data: { amount: amt, payment_method }, reason: note, actor_user_id: uid() });
        return row;
      },

      async saveSalaryRecord(input) {
        requireOwner();
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(input.pay_period || ""))) throw new Error("INVALID_PAY_PERIOD");
        if (!["draft", "approved", "paid"].includes(input.payment_status || "draft")) throw new Error("INVALID_STATUS");
        if (!["cash", "card", "bank_transfer"].includes(input.payment_method || "cash")) throw new Error("INVALID_PAYMENT_METHOD");

        const basic = Math.max(0, round2(Number(input.basic_pay || 0)));
        const allowances = Math.max(0, round2(Number(input.allowances || 0)));
        const overtime = Math.max(0, round2(Number(input.overtime_pay || 0)));
        const deductions = Math.max(0, round2(Number(input.deductions || 0)));
        const advDed = Math.max(0, round2(Number(input.advances_deducted || 0)));
        const net = round2(basic + allowances + overtime - deductions - advDed);

        const list = read(KEYS.salaries, []);
        const idx = input.id ? list.findIndex((s) => s.id === input.id) : -1;
        if (idx < 0 && list.some((s) => s.user_id === input.user_id && s.pay_period === input.pay_period)) {
          throw new Error("DUPLICATE_PAY_PERIOD: A salary record already exists for this employee and month.");
        }
        const old = idx >= 0 ? structuredClone(list[idx]) : null;
        const deltaAdv = round2(advDed - Number(old?.advances_deducted || 0));

        if (input.advance_id && deltaAdv !== 0) {
          const advs = read(KEYS.advances, []);
          const adv = advs.find((a) => a.id === input.advance_id && a.user_id === input.user_id);
          if (!adv) throw new Error("ADVANCE_NOT_FOUND");
          const nextRec = round2(Number(adv.recovered_amount) + deltaAdv);
          if (nextRec < 0 || nextRec > round2(Number(adv.amount))) throw new Error("ADVANCE_DEDUCTION_OUT_OF_RANGE");
          adv.recovered_amount = nextRec;
          adv.status = nextRec >= round2(Number(adv.amount)) ? "recovered" : "open";
          write(KEYS.advances, advs);
        }

        const now = new Date().toISOString();
        const row = {
          id: idx >= 0 ? list[idx].id : `sal-${crypto.randomUUID()}`,
          user_id: input.user_id,
          pay_period: input.pay_period,
          basic_pay: basic,
          allowances,
          overtime_pay: overtime,
          overtime_note: String(input.overtime_note || "").trim().slice(0, 160),
          deductions,
          advances_deducted: advDed,
          advance_id: input.advance_id || null,
          net_pay: net,
          payment_status: input.payment_status || "draft",
          payment_method: input.payment_method || "cash",
          payment_date: (input.payment_status === "paid" ? input.payment_date || qatarToday() : input.payment_date || null),
          notes: String(input.notes || "").trim().slice(0, 400),
          created_by: old?.created_by || uid(),
          created_at: old?.created_at || now,
          updated_at: now,
        };
        if (idx >= 0) list[idx] = row;
        else list.unshift(row);
        write(KEYS.salaries, list);

        appendAuditLocal({
          entity_type: "salary",
          entity_id: row.id,
          target_user_id: row.user_id,
          action: old ? "salary_updated" : "salary_created",
          old_data: old ? { basic_pay: old.basic_pay, allowances: old.allowances, overtime_pay: old.overtime_pay, deductions: old.deductions, advances_deducted: old.advances_deducted, net_pay: old.net_pay, status: old.payment_status } : null,
          new_data: { pay_period: row.pay_period, basic_pay: basic, allowances, overtime_pay: overtime, deductions, advances_deducted: advDed, net_pay: net, status: row.payment_status },
          reason: row.notes,
          actor_user_id: uid(),
        });
        return row;
      },
    };
  }

  function createSupabaseStore(ctx) {
    return {
      qatarToday,
      getCurrentUserId: () => ctx.getUserId?.() || "",

      async loadAll() {
        const isOwner = ctx.getRole() === "owner";
        const [eRes, aRes, cRes, ltRes, lbRes, lrRes] = await Promise.all([
          db.from("staff_profiles").select("user_id, display_name, role, job_title, department, work_phone, email_label, hire_date, terminated_at, termination_reason, can_view_costs, max_discount_pct, max_discount_qar, active").order("display_name", { ascending: true }),
          db.from("attendance_logs").select("*").order("check_in_at", { ascending: false }).limit(300),
          db.from("attendance_corrections").select("*").order("created_at", { ascending: false }).limit(200),
          db.from("leave_types").select("*").order("name", { ascending: true }),
          db.from("leave_balances").select("*"),
          db.from("leave_requests").select("*").order("created_at", { ascending: false }).limit(200),
        ]);
        if (eRes.error) throw new Error(eRes.error.message);

        let advRes = { data: [] }, salRes = { data: [] }, audRes = { data: [] };
        if (isOwner) {
          [advRes, salRes, audRes] = await Promise.all([
            db.from("salary_advances").select("*").order("created_at", { ascending: false }),
            db.from("salary_records").select("*").order("pay_period", { ascending: false }),
            db.from("hr_audit_log").select("*").order("created_at", { ascending: false }).limit(300),
          ]);
        }

        const empMap = new Map((eRes.data || []).map((s) => [s.user_id, s.display_name || s.user_id]));
        const ltMap = new Map((ltRes.data || []).map((lt) => [lt.id, lt.name]));
        return {
          employees: eRes.data || [],
          attendance: (aRes.data || []).map((a) => ({ ...a, employee_name: empMap.get(a.user_id) || "—" })),
          corrections: (cRes.data || []).map((c) => ({ ...c, employee_name: empMap.get(c.requested_by) || "—" })),
          leaveTypes: ltRes.data || [],
          leaveBalances: (lbRes.data || []).map((b) => ({ ...b, employee_name: empMap.get(b.user_id) || "—", leave_type_name: ltMap.get(b.leave_type_id) || "—" })),
          leaveRequests: (lrRes.data || []).map((lr) => ({ ...lr, employee_name: empMap.get(lr.user_id) || "—", leave_type_name: ltMap.get(lr.leave_type_id) || "—" })),
          advances: (advRes.data || []).map((x) => ({ ...x, employee_name: empMap.get(x.user_id) || "—" })),
          salaries: (salRes.data || []).map((x) => ({ ...x, employee_name: empMap.get(x.user_id) || "—" })),
          auditLog: (audRes.data || []).map((x) => ({
            ...x,
            target_name: empMap.get(x.target_user_id) || "—",
            actor_name: empMap.get(x.actor_user_id) || "—",
          })),
        };
      },

      async saveEmployee(input) {
        const { data, error } = await db.rpc("save_employee_profile", {
          p_user_id: input.user_id,
          p_display_name: input.display_name,
          p_role: input.role,
          p_job_title: input.job_title || "",
          p_department: input.department || "",
          p_work_phone: input.work_phone || "",
          p_email_label: input.email_label || "",
          p_hire_date: input.hire_date || null,
          p_can_view_costs: Boolean(input.can_view_costs),
          p_max_discount_pct: round2(Number(input.max_discount_pct || 0)),
          p_max_discount_qar: round2(Number(input.max_discount_qar || 0)),
          p_active: input.active !== false,
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async disableEmployee({ user_id, reason }) {
        const { data, error } = await db.rpc("disable_employee", { p_user_id: user_id, p_reason: reason });
        if (error) throw new Error(error.message);
        return data;
      },

      async clockIn(note = "") {
        const { data, error } = await db.rpc("clock_in", { p_note: note || "" });
        if (error) throw new Error(error.message);
        return data;
      },

      async clockOut(note = "") {
        const { data, error } = await db.rpc("clock_out", { p_note: note || "" });
        if (error) throw new Error(error.message);
        return data;
      },

      async requestCorrection(input) {
        const { data, error } = await db.rpc("request_attendance_correction", {
          p_attendance_id: input.attendance_id || null,
          p_work_date: input.work_date,
          p_requested_check_in_at: input.requested_check_in_at,
          p_requested_check_out_at: input.requested_check_out_at || null,
          p_reason: input.reason,
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async reviewCorrection({ correction_id, decision, note }) {
        const { data, error } = await db.rpc("review_attendance_correction", {
          p_correction_id: correction_id,
          p_decision: decision,
          p_note: note || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async saveLeaveType({ id, name, paid, active }) {
        const payload = { name: String(name || "").trim().slice(0, 60), paid: paid !== false, active: active !== false };
        const { data, error } = id
          ? await db.from("leave_types").update(payload).eq("id", id).select().single()
          : await db.from("leave_types").insert(payload).select().single();
        if (error) throw new Error(error.message);
        return data;
      },

      async setLeaveBalance({ user_id, leave_type_id, year, entitled_days }) {
        const { data, error } = await db.rpc("set_leave_balance", {
          p_user_id: user_id,
          p_leave_type_id: leave_type_id,
          p_year: Number(year),
          p_entitled_days: round2(Number(entitled_days)),
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async submitLeaveRequest(input) {
        const { data, error } = await db.rpc("submit_leave_request", {
          p_leave_type_id: input.leave_type_id,
          p_start_date: input.start_date,
          p_end_date: input.end_date,
          p_days_requested: round2(Number(input.days_requested)),
          p_reason: input.reason || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async reviewLeaveRequest({ request_id, decision, note }) {
        const { data, error } = await db.rpc("review_leave_request", {
          p_request_id: request_id,
          p_decision: decision,
          p_note: note || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async recordAdvance(input) {
        const { data, error } = await db.rpc("record_salary_advance", {
          p_user_id: input.user_id,
          p_amount: round2(Number(input.amount)),
          p_payment_method: input.payment_method,
          p_advance_date: input.advance_date || null,
          p_note: input.note || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },

      async saveSalaryRecord(input) {
        const { data, error } = await db.rpc("save_salary_record", {
          p_id: input.id || null,
          p_user_id: input.user_id,
          p_pay_period: input.pay_period,
          p_basic_pay: round2(Number(input.basic_pay || 0)),
          p_allowances: round2(Number(input.allowances || 0)),
          p_overtime_pay: round2(Number(input.overtime_pay || 0)),
          p_overtime_note: input.overtime_note || "",
          p_deductions: round2(Number(input.deductions || 0)),
          p_advances_deducted: round2(Number(input.advances_deducted || 0)),
          p_advance_id: input.advance_id || null,
          p_payment_status: input.payment_status || "draft",
          p_payment_method: input.payment_method || "cash",
          p_payment_date: input.payment_date || null,
          p_notes: input.notes || "",
        });
        if (error) throw new Error(error.message);
        return data;
      },
    };
  }

  window.HR_STORE = {
    KEYS,
    qatarToday,
    round2,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalStore(ctx);
    },
  };
})();
