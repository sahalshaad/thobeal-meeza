/* Tailoring Workshop Data Adapter — Jobs, Stages, Tailor Assignment,
   Private Reference Photos, Shop-Fabric Stock Sync & Alterations. */
(() => {
  const STAGES = [
    ["received", "Received"],
    ["cutting", "Cutting"],
    ["stitching", "Stitching"],
    ["finishing", "Finishing"],
    ["trial", "Trial / Fitting"],
    ["alteration", "Alteration"],
    ["ready", "Ready"],
    ["delivered", "Delivered"],
    ["cancelled", "Cancelled"],
  ];

  const ALT_STATUSES = [
    ["pending", "Pending"],
    ["in_progress", "In Progress"],
    ["ready", "Ready"],
    ["delivered", "Delivered"],
    ["cancelled", "Cancelled"],
  ];

  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Action failed.");
    if (raw.includes("INSUFFICIENT_FABRIC_STOCK")) return "Not enough shop fabric stock for the requested meters.";
    if (raw.includes("CANNOT_RESTORE_AFTER_CUT")) return "Fabric can only be returned while job is Received or Cancelled.";
    if (raw.includes("TAILOR_FIELD_RESTRICTED")) return "Tailor accounts can update stitching stage only (not prices, payments, or cancellation).";
    if (raw.includes("UNAUTHORIZED")) return "You do not have permission for this workshop action.";
    if (/relation .* does not exist/i.test(raw)) {
      return "Run migration 20261230184102_tailoring_orders_stages_alterations.sql first.";
    }
    return raw;
  };

  function createSupabaseAdapter() {
    async function uploadPrivatePhoto(prefix, entityId, file) {
      if (!file) return "";
      const out = await compressToWebP(file, { maxSide: 1400, quality: 0.8 });
      const path = `${prefix}/${entityId}/${crypto.randomUUID()}.${out.ext}`;
      const { error } = await db.storage
        .from("tailoring-photos")
        .upload(path, out.file, { contentType: out.file.type, upsert: false });
      if (error) throw new Error(friendlyErr(error));
      return path;
    }

    async function signedPhotoUrls(paths) {
      const list = Array.isArray(paths) ? paths.filter(Boolean) : [];
      if (!list.length) return [];
      const { data, error } = await db.storage.from("tailoring-photos").createSignedUrls(list, 600);
      if (error || !Array.isArray(data)) return [];
      return data
        .filter((item) => item && item.signedUrl)
        .map((item) => ({ path: item.path, url: item.signedUrl }));
    }

    return {
      STAGES,
      ALT_STATUSES,
      friendlyErr,
      uploadPrivatePhoto,
      signedPhotoUrls,

      async loadAll() {
        const [jobsRes, altRes, custRes, empRes, matRes, prodRes, apptRes] = await Promise.all([
          db.from("tailoring_orders").select("*").order("delivery_date", { ascending: true }),
          db.from("tailoring_alterations").select("*").order("created_at", { ascending: false }),
          db.from("customers").select("id, name, phone_display, phone_key").order("name", { ascending: true }).then((r) => r, () => ({ data: [] })),
          db.from("employees").select("id, full_name_en, is_tailor, specialty, status").eq("status", "active").order("full_name_en", { ascending: true }).then((r) => r, () => ({ data: [] })),
          db.from("materials").select("id, name, unit, stock_qty, category").eq("active", true).order("name", { ascending: true }).then((r) => r, () => ({ data: [] })),
          db.from("products").select("id, name, name_ar, price").order("name", { ascending: true }).then((r) => r, () => ({ data: [] })),
          db.from("tailoring_appointments").select("id, appointment_code, customer_id, customer_name, customer_phone, fabric_source, product_id, notes, status").in("status", ["pending", "confirmed"]).order("preferred_date", { ascending: true }).then((r) => r, () => ({ data: [] })),
        ]);
        if (jobsRes.error) throw new Error(friendlyErr(jobsRes.error));
        if (altRes.error) throw new Error(friendlyErr(altRes.error));
        return {
          jobs: jobsRes.data || [],
          alterations: altRes.data || [],
          customers: Array.isArray(custRes.data) ? custRes.data : [],
          employees: Array.isArray(empRes.data) ? empRes.data : [],
          materials: Array.isArray(matRes.data) ? matRes.data : [],
          products: Array.isArray(prodRes.data) ? prodRes.data : [],
          appointments: Array.isArray(apptRes.data) ? apptRes.data : [],
        };
      },

      async loadCustomerMeasurements(customerId) {
        if (!customerId) return [];
        const { data } = await db
          .from("customer_measurements")
          .select("id, profile_name, unit, updated_at")
          .eq("customer_id", customerId)
          .order("updated_at", { ascending: false });
        return Array.isArray(data) ? data : [];
      },

      async createJob(payload) {
        const { data, error } = await db.rpc("create_tailoring_job", { p_payload: payload });
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async updateJob(id, patch) {
        const { data, error } = await db
          .from("tailoring_orders")
          .update(patch)
          .eq("id", id)
          .select()
          .single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async deductFabric(jobId) {
        const { data, error } = await db.rpc("deduct_tailoring_fabric", { p_job_id: jobId });
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async restoreFabric(jobId) {
        const { data, error } = await db.rpc("restore_tailoring_fabric", { p_job_id: jobId });
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async saveAlteration(input) {
        const payload = {
          tailoring_order_id: input.tailoring_order_id || null,
          customer_id: input.customer_id,
          description: String(input.description || "").trim().slice(0, 400),
          reason: input.reason || "post_trial_fit",
          is_chargeable: Boolean(input.is_chargeable),
          fee_qar: input.is_chargeable ? Math.max(0, Number(input.fee_qar || 0)) : 0,
          assigned_tailor_id: input.assigned_tailor_id || null,
          due_date: input.due_date || null,
          status: input.status || "pending",
          notes: String(input.notes || "").trim().slice(0, 500),
        };
        const { data, error } = input.id
          ? await db.from("tailoring_alterations").update(payload).eq("id", input.id).select().single()
          : await db.from("tailoring_alterations").insert(payload).select().single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async loadStageLogs(jobId) {
        const { data } = await db
          .from("tailoring_stage_logs")
          .select("*")
          .eq("tailoring_order_id", jobId)
          .order("changed_at", { ascending: false });
        return Array.isArray(data) ? data : [];
      },
    };
  }

  window.TAILORING_STORE = {
    STAGES,
    ALT_STATUSES,
    create() {
      if (!db) return null;
      return createSupabaseAdapter();
    },
  };
})();
