/* Employee Records & 2FA-Protected QID Data Adapter
   Dual mode:
   - Supabase (db): strict RLS + audited SECURITY DEFINER RPCs + private bucket
     'employee-photos' (60s signed URLs) + Supabase Auth TOTP MFA (aal2).
   - Local preview (!db): IN-MEMORY ONLY dummy records. NEVER writes employee
     records, photos, QIDs, DOBs, expiry dates, or audit logs to localStorage,
     sessionStorage, cookies, URLs, or console logs. Reload clears everything.
   NO bank details, IBAN, account numbers, passport, or visa fields anywhere. */
(() => {
  const ALLOWED_ROLES = ["owner", "manager", "cashier", "production_staff", "none"];
  const ALLOWED_GENDERS = ["", "female", "male"];
  const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
  const SIGNED_URL_TTL_SEC = 60;
  const LOCAL_DUMMY_TOTP = "123456";

  function qatarToday() {
    if (window.POS_STORE?.qatarToday) return window.POS_STORE.qatarToday();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  }

  function addDays(dateStr, deltaDays) {
    const [y, m, d] = String(dateStr || qatarToday()).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
  }

  function daysBetween(fromDateStr, toDateStr) {
    if (!fromDateStr || !toDateStr) return null;
    const [y1, m1, d1] = String(fromDateStr).split("-").map(Number);
    const [y2, m2, d2] = String(toDateStr).split("-").map(Number);
    const a = Date.UTC(y1, m1 - 1, d1);
    const b = Date.UTC(y2, m2 - 1, d2);
    return Math.round((b - a) / 86400000);
  }

  function computeExpiryTier(expiryDate, status) {
    if (status !== "active") return "inactive";
    if (!expiryDate) return "missing";
    const days = daysBetween(qatarToday(), expiryDate);
    if (days < 0) return "expired";
    if (days <= 30) return "due_30";
    if (days <= 60) return "due_60";
    return "ok";
  }

  function friendlyError(err) {
    const raw = String(err?.message || err || "Action failed.");
    if (raw.includes("DUPLICATE_QID")) return "This QID number is already registered to another employee.";
    if (raw.includes("INVALID_QID_FORMAT")) return "QID number must be exactly 11 digits.";
    if (raw.includes("INVALID_DATE_OF_BIRTH")) return "Date of birth must be between 1920-01-01 and today.";
    if (raw.includes("DUPLICATE_EMPLOYEE_CODE")) return "Employee code is already in use.";
    if (raw.includes("INVALID_EMPLOYEE_CODE")) return "Employee code must be 2–24 characters (letters, numbers, - or _).";
    if (raw.includes("AUTH_USER_ALREADY_LINKED")) return "That console login UUID is already linked to another employee.";
    if (raw.includes("OWNER_MFA_REQUIRED")) return "Owner two-factor verification (2FA) is required to view or edit protected identity fields.";
    if (raw.includes("OWNER_ONLY")) return "Restricted to the Owner.";
    if (raw.includes("CANNOT_DEACTIVATE_SELF")) return "You cannot deactivate your own Owner employee record.";
    if (raw.includes("REASON_REQUIRED")) return "A reason is required.";
    if (raw.includes("QID_NOT_SET")) return "No QID number is saved for this employee yet.";
    if (raw.includes("INVALID_PHOTO_TYPE")) return "Photo must be a JPEG, PNG, or WebP image (SVG is not allowed).";
    if (raw.includes("PHOTO_TOO_LARGE")) return "Photo must be 2 MB or smaller.";
    if (raw.includes("INVALID_PHOTO_PATH")) return "Invalid photo storage path.";
    if (raw.includes("NAME_REQUIRED")) return "English full name is required.";
    if (raw.includes("INVALID_ROLE")) return "Invalid role selected.";
    if (raw.includes("INVALID_GENDER")) return "Invalid gender selected.";
    if (raw.includes("EMPLOYEE_NOT_FOUND")) return "Employee record not found.";
    return raw;
  }

  async function preparePhoto(file) {
    if (!file) throw new Error("No photo selected.");
    const type = String(file.type || "").toLowerCase();
    if (!ALLOWED_PHOTO_TYPES.includes(type)) {
      throw new Error("INVALID_PHOTO_TYPE");
    }
    const out = await compressToWebP(file, {
      maxSide: 900,
      quality: 0.8,
      maxBytes: Math.floor(MAX_PHOTO_BYTES * 0.85),
    });
    const outType = String(out.file?.type || "").toLowerCase();
    if (!ALLOWED_PHOTO_TYPES.includes(outType)) {
      throw new Error("INVALID_PHOTO_TYPE");
    }
    if (out.file.size > MAX_PHOTO_BYTES) {
      throw new Error("PHOTO_TOO_LARGE");
    }
    const ext = outType === "image/png" ? "png" : outType === "image/jpeg" ? "jpg" : "webp";
    return { file: out.file, type: outType, ext, dataUrl: out.dataUrl };
  }

  // --- Strictly IN-MEMORY dummy engine (!db) — zero browser storage ---
  function createLocalMemoryStore(ctx) {
    const today = qatarToday();
    let seq = 5;
    let mfaLevel = "aal1";
    const enrolled = { totp: true }; // pre-enrolled in local preview so Owner can step up easily

    const employees = [
      {
        id: "11111111-1111-4111-8111-111111111101",
        employee_code: "EMP-001",
        user_id: "demo-owner",
        full_name_en: "Noor Al-Attiyah (Dummy)",
        full_name_ar: "نور العطية (تجريبي)",
        photo_path: null,
        mobile: "+974 5000 0001",
        nationality: "Qatari",
        gender: "female",
        job_title: "Owner & Atelier Director",
        role: "owner",
        joining_date: addDays(today, -720),
        status: "active",
        left_date: null,
        left_reason: "",
        emergency_contact_name: "Dummy Contact A",
        emergency_contact_phone: "+974 5000 0091",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "11111111-1111-4111-8111-111111111102",
        employee_code: "EMP-002",
        user_id: "demo-manager-costs",
        full_name_en: "Fatima Hassan (Dummy)",
        full_name_ar: "فاطمة حسن (تجريبي)",
        photo_path: null,
        mobile: "+974 5000 0002",
        nationality: "Egyptian",
        gender: "female",
        job_title: "Store Manager",
        role: "manager",
        joining_date: addDays(today, -400),
        status: "active",
        left_date: null,
        left_reason: "",
        emergency_contact_name: "Dummy Contact B",
        emergency_contact_phone: "+974 5000 0092",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "11111111-1111-4111-8111-111111111103",
        employee_code: "EMP-003",
        user_id: null,
        full_name_en: "Amina Begum (Dummy)",
        full_name_ar: "أمينة بيغم (تجريبي)",
        photo_path: null,
        mobile: "+974 5000 0003",
        nationality: "Indian",
        gender: "female",
        job_title: "Master Tailor",
        role: "none",
        joining_date: addDays(today, -280),
        status: "active",
        left_date: null,
        left_reason: "",
        emergency_contact_name: "Dummy Contact C",
        emergency_contact_phone: "+974 5000 0093",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "11111111-1111-4111-8111-111111111104",
        employee_code: "EMP-004",
        user_id: "demo-cashier",
        full_name_en: "Mariam Ali (Dummy)",
        full_name_ar: "مريم علي (تجريبي)",
        photo_path: null,
        mobile: "+974 5000 0004",
        nationality: "Filipino",
        gender: "female",
        job_title: "Counter Cashier",
        role: "cashier",
        joining_date: addDays(today, -150),
        status: "active",
        left_date: null,
        left_reason: "",
        emergency_contact_name: "Dummy Contact D",
        emergency_contact_phone: "+974 5000 0094",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "11111111-1111-4111-8111-111111111105",
        employee_code: "EMP-005",
        user_id: null,
        full_name_en: "Sara Yusuf (Dummy)",
        full_name_ar: "سارة يوسف (تجريبي)",
        photo_path: null,
        mobile: "+974 5000 0005",
        nationality: "Moroccan",
        gender: "female",
        job_title: "Embroidery Finisher",
        role: "none",
        joining_date: addDays(today, -520),
        status: "left",
        left_date: addDays(today, -20),
        left_reason: "Contract completed (dummy record)",
        emergency_contact_name: "Dummy Contact E",
        emergency_contact_phone: "+974 5000 0095",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    // Isolated in-memory map — dummy QIDs only, never written to any browser storage
    const sensitive = new Map([
      ["11111111-1111-4111-8111-111111111101", { qid_number: "00000000001", qid_expiry_date: addDays(today, 120), date_of_birth: "1990-01-15", updated_at: new Date().toISOString() }],
      ["11111111-1111-4111-8111-111111111102", { qid_number: "00000000002", qid_expiry_date: addDays(today, 45), date_of_birth: "1993-05-22", updated_at: new Date().toISOString() }],
      ["11111111-1111-4111-8111-111111111103", { qid_number: "00000000003", qid_expiry_date: addDays(today, 18), date_of_birth: "1988-11-04", updated_at: new Date().toISOString() }],
      ["11111111-1111-4111-8111-111111111104", { qid_number: "00000000004", qid_expiry_date: addDays(today, -5), date_of_birth: "1997-08-19", updated_at: new Date().toISOString() }],
    ]);

    const photoMem = new Map(); // photo_path -> dataUrl (in memory only)
    const sensitiveAudit = []; // immutable in-memory log (never stores full QID)

    const isOwner = () => ctx.getRole() === "owner";
    const isOwnerMfa = () => isOwner() && mfaLevel === "aal2";
    const requireOwner = () => {
      if (!isOwner()) throw new Error("OWNER_ONLY");
    };
    const requireOwnerMfa = () => {
      if (!isOwnerMfa()) throw new Error("OWNER_MFA_REQUIRED");
    };

    const buildSummary = (emp) => {
      const s = sensitive.get(emp.id);
      const qid = s?.qid_number || null;
      const expiry = s?.qid_expiry_date || null;
      return {
        employee_id: emp.id,
        has_qid: Boolean(qid),
        qid_last4: qid ? qid.slice(-4) : null,
        qid_expiry_date: expiry,
        date_of_birth: s?.date_of_birth || null,
        days_until_expiry: expiry ? daysBetween(qatarToday(), expiry) : null,
        expiry_tier: computeExpiryTier(expiry, emp.status),
        updated_at: s?.updated_at || null,
      };
    };

    const pushAudit = ({ emp, action, changed_fields, qid_last4_before, qid_last4_after, old_dates, new_dates, reason }) => {
      sensitiveAudit.unshift({
        id: `sa-${crypto.randomUUID()}`,
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.full_name_en,
        actor_user_id: ctx.getUserId?.() || "demo-owner",
        actor_name: "Test Owner",
        action,
        changed_fields: changed_fields || [],
        qid_last4_before: qid_last4_before || null,
        qid_last4_after: qid_last4_after || null,
        old_dates: old_dates || null,
        new_dates: new_dates || null,
        reason: String(reason || "").trim().slice(0, 300),
        created_at: new Date().toISOString(),
      });
    };

    return {
      isLocalMemory: true,
      qatarToday,
      getCurrentUserId: () => ctx.getUserId?.() || "",

      async getMfaStatus() {
        if (!isOwner()) {
          return { currentLevel: "aal1", nextLevel: "aal1", isAal2: false, hasVerifiedTotp: false, verifiedFactorId: null };
        }
        return {
          currentLevel: mfaLevel,
          nextLevel: "aal2",
          isAal2: mfaLevel === "aal2",
          hasVerifiedTotp: enrolled.totp,
          verifiedFactorId: enrolled.totp ? "local-dummy-totp-factor" : null,
          localPreview: true,
        };
      },

      async enrollTotp() {
        requireOwner();
        return {
          factorId: "local-dummy-totp-factor",
          qrCode: "",
          secret: "DUMMY-LOCAL-CODE-123456",
          uri: "",
          localPreview: true,
        };
      },

      async verifyTotp({ code }) {
        requireOwner();
        const clean = String(code || "").replace(/\s+/g, "");
        if (clean !== LOCAL_DUMMY_TOTP) {
          throw new Error(`Invalid local preview code. Enter ${LOCAL_DUMMY_TOTP} to simulate 2FA.`);
        }
        enrolled.totp = true;
        mfaLevel = "aal2";
        return { isAal2: true };
      },

      async lockLocalMfa() {
        requireOwner();
        mfaLevel = "aal1";
      },

      async listEmployees() {
        requireOwner();
        return employees
          .slice()
          .sort((a, b) => a.employee_code.localeCompare(b.employee_code))
          .map((e) => ({ ...e }));
      },

      async nextEmployeeCode() {
        requireOwner();
        let code = "";
        do {
          seq += 1;
          code = `EMP-${String(seq).padStart(3, "0")}`;
        } while (employees.some((e) => e.employee_code === code));
        return code;
      },

      async saveEmployee(input) {
        requireOwner();
        const nameEn = String(input.full_name_en || "").trim().slice(0, 120);
        if (!nameEn) throw new Error("NAME_REQUIRED");
        const role = String(input.role || "none").trim() || "none";
        if (!ALLOWED_ROLES.includes(role)) throw new Error("INVALID_ROLE");
        const gender = String(input.gender || "").trim().toLowerCase();
        if (!ALLOWED_GENDERS.includes(gender)) throw new Error("INVALID_GENDER");

        let code = String(input.employee_code || "").trim().toUpperCase();
        if (!code) {
          code = input.id
            ? employees.find((e) => e.id === input.id)?.employee_code || ""
            : await this.nextEmployeeCode();
        }
        if (!/^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(code)) throw new Error("INVALID_EMPLOYEE_CODE");

        const userId = String(input.user_id || "").trim() || null;
        if (employees.some((e) => e.employee_code === code && e.id !== input.id)) {
          throw new Error("DUPLICATE_EMPLOYEE_CODE");
        }
        if (userId && employees.some((e) => e.user_id === userId && e.id !== input.id)) {
          throw new Error("AUTH_USER_ALREADY_LINKED");
        }

        const now = new Date().toISOString();
        if (input.id) {
          const emp = employees.find((e) => e.id === input.id);
          if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
          Object.assign(emp, {
            employee_code: code,
            user_id: userId,
            full_name_en: nameEn,
            full_name_ar: String(input.full_name_ar || "").trim().slice(0, 120),
            mobile: String(input.mobile || "").trim().slice(0, 30),
            nationality: String(input.nationality || "").trim().slice(0, 60),
            gender,
            job_title: String(input.job_title || "").trim().slice(0, 80),
            role,
            joining_date: input.joining_date || qatarToday(),
            emergency_contact_name: String(input.emergency_contact_name || "").trim().slice(0, 100),
            emergency_contact_phone: String(input.emergency_contact_phone || "").trim().slice(0, 30),
            updated_at: now,
          });
          return { ...emp };
        }

        const row = {
          id: crypto.randomUUID(),
          employee_code: code,
          user_id: userId,
          full_name_en: nameEn,
          full_name_ar: String(input.full_name_ar || "").trim().slice(0, 120),
          photo_path: null,
          mobile: String(input.mobile || "").trim().slice(0, 30),
          nationality: String(input.nationality || "").trim().slice(0, 60),
          gender,
          job_title: String(input.job_title || "").trim().slice(0, 80),
          role,
          joining_date: input.joining_date || qatarToday(),
          status: "active",
          left_date: null,
          left_reason: "",
          emergency_contact_name: String(input.emergency_contact_name || "").trim().slice(0, 100),
          emergency_contact_phone: String(input.emergency_contact_phone || "").trim().slice(0, 30),
          created_by: ctx.getUserId?.() || "demo-owner",
          created_at: now,
          updated_at: now,
        };
        employees.push(row);
        return { ...row };
      },

      async uploadPhoto(employeeId, file) {
        requireOwner();
        const emp = employees.find((e) => e.id === employeeId);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        const prepared = await preparePhoto(file);
        const path = `employees/${employeeId}/${crypto.randomUUID()}.${prepared.ext}`;
        const prev = emp.photo_path;
        photoMem.set(path, prepared.dataUrl);
        emp.photo_path = path;
        emp.updated_at = new Date().toISOString();
        if (prev) photoMem.delete(prev);
        return { employee_id: employeeId, photo_path: path };
      },

      async removePhoto(employeeId) {
        requireOwner();
        const emp = employees.find((e) => e.id === employeeId);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        if (emp.photo_path) photoMem.delete(emp.photo_path);
        emp.photo_path = null;
        emp.updated_at = new Date().toISOString();
        return { employee_id: employeeId, photo_path: null };
      },

      async getPhotoSignedUrl(photoPath) {
        requireOwner();
        if (!photoPath) return "";
        return photoMem.get(photoPath) || "";
      },

      async deactivateEmployee({ employee_id, left_date, reason }) {
        requireOwner();
        const cleanReason = String(reason || "").trim().slice(0, 300);
        if (!cleanReason) throw new Error("REASON_REQUIRED");
        const emp = employees.find((e) => e.id === employee_id);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        if (emp.user_id && emp.user_id === ctx.getUserId?.()) {
          throw new Error("CANNOT_DEACTIVATE_SELF");
        }
        const leftDt = left_date || qatarToday();
        emp.status = "left";
        emp.left_date = leftDt;
        emp.left_reason = cleanReason;
        emp.updated_at = new Date().toISOString();
        let loginDisabled = false;
        if (emp.user_id && ctx.disableStaffLogin) {
          try {
            await ctx.disableStaffLogin({ user_id: emp.user_id, reason: cleanReason });
            loginDisabled = true;
          } catch {
            // Staff profile may not exist yet in local preview
          }
        }
        return { employee_id, status: "left", left_date: leftDt, login_disabled: loginDisabled };
      },

      async getSensitiveSummaries() {
        requireOwnerMfa();
        return employees.map(buildSummary);
      },

      async getSensitiveDetail(employeeId) {
        requireOwnerMfa();
        const emp = employees.find((e) => e.id === employeeId);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        const summary = buildSummary(emp);
        pushAudit({
          emp,
          action: "sensitive_summary_viewed",
          changed_fields: ["date_of_birth", "qid_expiry_date", "qid_last4"],
          qid_last4_after: summary.qid_last4,
        });
        return summary;
      },

      async getExpiryAlerts() {
        requireOwnerMfa();
        return employees
          .filter((e) => e.status === "active")
          .map((e) => {
            const s = buildSummary(e);
            return {
              employee_id: e.id,
              employee_code: e.employee_code,
              full_name_en: e.full_name_en,
              full_name_ar: e.full_name_ar,
              qid_last4: s.qid_last4,
              qid_expiry_date: s.qid_expiry_date,
              days_until_expiry: s.days_until_expiry,
              expiry_tier: s.expiry_tier,
            };
          })
          .filter((x) => x.qid_expiry_date && x.days_until_expiry <= 60)
          .sort((a, b) => a.qid_expiry_date.localeCompare(b.qid_expiry_date));
      },

      async revealQid(employeeId, reason = "") {
        requireOwnerMfa();
        const emp = employees.find((e) => e.id === employeeId);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
        const s = sensitive.get(employeeId);
        if (!s?.qid_number) throw new Error("QID_NOT_SET");
        pushAudit({
          emp,
          action: "qid_revealed",
          changed_fields: ["qid_number"],
          qid_last4_after: s.qid_number.slice(-4),
          reason,
        });
        return {
          employee_id: employeeId,
          qid_number: s.qid_number,
          qid_last4: s.qid_number.slice(-4),
          revealed_at: new Date().toISOString(),
        };
      },

      async saveSensitive({ employee_id, qid_number = null, update_qid = false, qid_expiry_date = null, date_of_birth = null, reason = "" }) {
        requireOwnerMfa();
        const emp = employees.find((e) => e.id === employee_id);
        if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");

        const dob = date_of_birth ? String(date_of_birth).trim() : null;
        if (dob && (dob > qatarToday() || dob < "1920-01-01")) {
          throw new Error("INVALID_DATE_OF_BIRTH");
        }
        const exp = qid_expiry_date ? String(qid_expiry_date).trim() : null;
        const old = sensitive.get(employee_id) || null;

        let nextQid = old?.qid_number || null;
        if (update_qid) {
          const clean = String(qid_number ?? "").trim();
          if (clean === "") {
            nextQid = null;
          } else if (!/^\d{11}$/.test(clean)) {
            throw new Error("INVALID_QID_FORMAT");
          } else {
            for (const [k, v] of sensitive.entries()) {
              if (k !== employee_id && v.qid_number === clean) {
                throw new Error("DUPLICATE_QID");
              }
            }
            nextQid = clean;
          }
        }

        const changed = [];
        if ((!old && nextQid !== null) || (old && nextQid !== old.qid_number)) changed.push("qid_number");
        if ((!old && exp !== null) || (old && exp !== (old.qid_expiry_date || null))) changed.push("qid_expiry_date");
        if ((!old && dob !== null) || (old && dob !== (old.date_of_birth || null))) changed.push("date_of_birth");

        sensitive.set(employee_id, {
          qid_number: nextQid,
          qid_expiry_date: exp,
          date_of_birth: dob,
          updated_at: new Date().toISOString(),
        });

        if (changed.length) {
          const action = !old
            ? "sensitive_created"
            : nextQid === null && exp === null && dob === null
            ? "sensitive_cleared"
            : "sensitive_updated";
          pushAudit({
            emp,
            action,
            changed_fields: changed,
            qid_last4_before: old?.qid_number ? old.qid_number.slice(-4) : null,
            qid_last4_after: nextQid ? nextQid.slice(-4) : null,
            old_dates: old ? { date_of_birth: old.date_of_birth, qid_expiry_date: old.qid_expiry_date } : null,
            new_dates: { date_of_birth: dob, qid_expiry_date: exp },
            reason,
          });
        }

        return buildSummary(emp);
      },

      async listSensitiveAudit(limit = 200) {
        requireOwnerMfa();
        return sensitiveAudit.slice(0, Math.max(1, Math.min(500, Number(limit) || 200))).map((r) => ({ ...r }));
      },
    };
  }

  // --- Supabase production adapter (RLS + audited SECURITY DEFINER RPCs + AAL2 MFA) ---
  function createSupabaseStore(ctx) {
    return {
      isLocalMemory: false,
      qatarToday,
      getCurrentUserId: () => ctx.getUserId?.() || "",

      async getMfaStatus() {
        const [{ data: aalData, error: aalErr }, { data: facData, error: facErr }] = await Promise.all([
          db.auth.mfa.getAuthenticatorAssuranceLevel(),
          db.auth.mfa.listFactors(),
        ]);
        if (aalErr) throw new Error(friendlyError(aalErr));
        if (facErr) throw new Error(friendlyError(facErr));
        const verified = (facData?.totp || []).filter((f) => f.status === "verified");
        return {
          currentLevel: aalData?.currentLevel || "aal1",
          nextLevel: aalData?.nextLevel || "aal1",
          isAal2: aalData?.currentLevel === "aal2",
          hasVerifiedTotp: verified.length > 0,
          verifiedFactorId: verified[0]?.id || null,
          localPreview: false,
        };
      },

      async enrollTotp() {
        const { data: facData } = await db.auth.mfa.listFactors();
        for (const f of facData?.totp || []) {
          if (f.status === "unverified") {
            await db.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
          }
        }
        const { data, error } = await db.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Thobe Al-Meeza Owner",
        });
        if (error) throw new Error(friendlyError(error));
        return {
          factorId: data.id,
          qrCode: data.totp?.qr_code || "",
          secret: data.totp?.secret || "",
          uri: data.totp?.uri || "",
          localPreview: false,
        };
      },

      async verifyTotp({ factorId, code }) {
        const clean = String(code || "").replace(/\s+/g, "");
        if (!/^\d{6}$/.test(clean)) throw new Error("Enter the 6-digit authenticator code.");
        const ch = await db.auth.mfa.challenge({ factorId });
        if (ch.error) throw new Error(friendlyError(ch.error));
        const vr = await db.auth.mfa.verify({
          factorId,
          challengeId: ch.data.id,
          code: clean,
        });
        if (vr.error) throw new Error(friendlyError(vr.error));
        return { isAal2: true };
      },

      async lockLocalMfa() {
        // Real 2FA sessions lock on sign-out
      },

      async listEmployees() {
        const { data, error } = await db
          .from("employees")
          .select("id, employee_code, user_id, full_name_en, full_name_ar, photo_path, mobile, nationality, gender, job_title, role, joining_date, status, left_date, left_reason, emergency_contact_name, emergency_contact_phone, created_at, updated_at")
          .order("employee_code", { ascending: true });
        if (error) throw new Error(friendlyError(error));
        return data || [];
      },

      async nextEmployeeCode() {
        const { data, error } = await db.rpc("next_employee_code");
        if (error) throw new Error(friendlyError(error));
        return data || "";
      },

      async saveEmployee(input) {
        const { data, error } = await db.rpc("save_employee_record", {
          p_id: input.id || null,
          p_employee_code: input.employee_code || "",
          p_user_id: input.user_id || null,
          p_full_name_en: input.full_name_en || "",
          p_full_name_ar: input.full_name_ar || "",
          p_mobile: input.mobile || "",
          p_nationality: input.nationality || "",
          p_gender: input.gender || "",
          p_job_title: input.job_title || "",
          p_role: input.role || "none",
          p_joining_date: input.joining_date || null,
          p_emergency_contact_name: input.emergency_contact_name || "",
          p_emergency_contact_phone: input.emergency_contact_phone || "",
        });
        if (error) throw new Error(friendlyError(error));
        return data;
      },

      async uploadPhoto(employeeId, file) {
        const prepared = await preparePhoto(file);
        const path = `employees/${employeeId}/${crypto.randomUUID()}.${prepared.ext}`;
        const up = await db.storage.from("employee-photos").upload(path, prepared.file, {
          contentType: prepared.type,
          upsert: false,
        });
        if (up.error) throw new Error(friendlyError(up.error));

        const { data, error } = await db.rpc("set_employee_photo_path", {
          p_employee_id: employeeId,
          p_photo_path: path,
        });
        if (error) {
          await db.storage.from("employee-photos").remove([path]).catch(() => {});
          throw new Error(friendlyError(error));
        }
        if (data?.previous_photo_path) {
          await db.storage.from("employee-photos").remove([data.previous_photo_path]).catch(() => {});
        }
        return data;
      },

      async removePhoto(employeeId) {
        const { data, error } = await db.rpc("set_employee_photo_path", {
          p_employee_id: employeeId,
          p_photo_path: null,
        });
        if (error) throw new Error(friendlyError(error));
        if (data?.previous_photo_path) {
          await db.storage.from("employee-photos").remove([data.previous_photo_path]).catch(() => {});
        }
        return data;
      },

      async getPhotoSignedUrl(photoPath) {
        if (!photoPath) return "";
        const { data, error } = await db.storage
          .from("employee-photos")
          .createSignedUrl(photoPath, SIGNED_URL_TTL_SEC);
        if (error) throw new Error(friendlyError(error));
        return data?.signedUrl || "";
      },

      async deactivateEmployee({ employee_id, left_date, reason }) {
        const { data, error } = await db.rpc("deactivate_employee", {
          p_employee_id: employee_id,
          p_left_date: left_date || null,
          p_reason: reason || "",
        });
        if (error) throw new Error(friendlyError(error));
        return data;
      },

      async getSensitiveSummaries() {
        const { data, error } = await db.rpc("get_employee_sensitive_summaries");
        if (error) throw new Error(friendlyError(error));
        return data || [];
      },

      async getSensitiveDetail(employeeId) {
        const { data, error } = await db.rpc("get_employee_sensitive_detail", {
          p_employee_id: employeeId,
        });
        if (error) throw new Error(friendlyError(error));
        return data;
      },

      async getExpiryAlerts() {
        const { data, error } = await db.rpc("get_qid_expiry_alerts");
        if (error) throw new Error(friendlyError(error));
        return data || [];
      },

      async revealQid(employeeId, reason = "") {
        const { data, error } = await db.rpc("reveal_employee_qid", {
          p_employee_id: employeeId,
          p_reason: reason || "",
        });
        if (error) throw new Error(friendlyError(error));
        return data;
      },

      async saveSensitive({ employee_id, qid_number = null, update_qid = false, qid_expiry_date = null, date_of_birth = null, reason = "" }) {
        if (update_qid) {
          const clean = String(qid_number ?? "").trim();
          if (clean !== "" && !/^\d{11}$/.test(clean)) {
            throw new Error("QID number must be exactly 11 digits.");
          }
          qid_number = clean === "" ? null : clean;
        } else {
          qid_number = null;
        }
        const { data, error } = await db.rpc("save_employee_sensitive", {
          p_employee_id: employee_id,
          p_qid_number: qid_number,
          p_update_qid: Boolean(update_qid),
          p_qid_expiry_date: qid_expiry_date || null,
          p_date_of_birth: date_of_birth || null,
          p_reason: reason || "",
        });
        if (error) throw new Error(friendlyError(error));
        return data;
      },

      async listSensitiveAudit(limit = 200) {
        const { data, error } = await db.rpc("list_employee_sensitive_audit", {
          p_limit: Math.max(1, Math.min(500, Number(limit) || 200)),
        });
        if (error) throw new Error(friendlyError(error));
        return data || [];
      },
    };
  }

  window.EMP_STORE = {
    SIGNED_URL_TTL_SEC,
    LOCAL_DUMMY_TOTP,
    ALLOWED_PHOTO_TYPES,
    MAX_PHOTO_BYTES,
    qatarToday,
    computeExpiryTier,
    friendlyError,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalMemoryStore(ctx);
    },
  };
})();
