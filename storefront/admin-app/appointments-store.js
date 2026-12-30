/* Tailoring Appointments & Customer Measurements Data Adapter.
   Uses public.tailoring_appointments, public.customer_measurements,
   and public.customer_measurement_history (strictly staff-only RLS). */
(() => {
  const FIELDS = [
    "neck", "shoulder", "bust", "underbust", "waist", "hip",
    "armhole", "sleeve_length", "bicep", "wrist",
    "front_length", "back_length", "full_length", "skirt_length",
  ];

  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Action failed.");
    if (/row-level security/i.test(raw)) return "You do not have permission for this tailoring record.";
    if (/relation .* does not exist/i.test(raw)) {
      return "Run migration 20261230183507_tailoring_appointments_and_measurements.sql first.";
    }
    return raw;
  };

  function createSupabaseAdapter() {
    return {
      FIELDS,
      friendlyErr,

      async loadAppointments() {
        const [apRes, prRes] = await Promise.all([
          db
            .from("tailoring_appointments")
            .select("*")
            .order("preferred_date", { ascending: true })
            .order("created_at", { ascending: false }),
          db.from("products").select("id, name, name_ar"),
        ]);
        if (apRes.error) throw new Error(friendlyErr(apRes.error));
        return {
          appointments: apRes.data || [],
          products: Array.isArray(prRes.data) ? prRes.data : [],
        };
      },

      async updateAppointmentStatus(id, status) {
        const { data, error } = await db
          .from("tailoring_appointments")
          .update({ status })
          .eq("id", id)
          .select()
          .single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async deleteAppointment(id) {
        const { error } = await db.from("tailoring_appointments").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
      },

      async ensureCustomerByPhone(name, phone) {
        const { error } = await db.rpc("upsert_customer_from_tx", {
          p_name: name || "Customer",
          p_phone: phone || "",
        });
        if (error) throw new Error(friendlyErr(error));
        const key = window.CRM_STORE?.normalizePhone?.(phone) || String(phone || "").replace(/[^0-9]+/g, "");
        const { data, error: cErr } = await db
          .from("customers")
          .select("*")
          .eq("phone_key", key)
          .maybeSingle();
        if (cErr) throw new Error(friendlyErr(cErr));
        return data;
      },

      async loadMeasurements(customerId) {
        const [mRes, hRes] = await Promise.all([
          db
            .from("customer_measurements")
            .select("*")
            .eq("customer_id", customerId)
            .order("is_current", { ascending: false })
            .order("updated_at", { ascending: false }),
          db
            .from("customer_measurement_history")
            .select("*")
            .eq("customer_id", customerId)
            .order("changed_at", { ascending: false })
            .limit(40),
        ]);
        if (mRes.error) throw new Error(friendlyErr(mRes.error));
        return {
          profiles: mRes.data || [],
          history: Array.isArray(hRes.data) ? hRes.data : [],
        };
      },

      async saveMeasurement(input) {
        const payload = {
          customer_id: input.customer_id,
          profile_name: String(input.profile_name || "Default").trim().slice(0, 80) || "Default",
          unit: input.unit === "in" ? "in" : "cm",
          notes: String(input.notes || "").trim().slice(0, 600),
          is_current: input.is_current !== false,
          measured_at: new Date().toISOString(),
        };
        for (const k of FIELDS) {
          const v = input[k];
          payload[k] = v === "" || v === null || v === undefined ? null : Number(v);
        }
        const { data, error } = input.id
          ? await db.from("customer_measurements").update(payload).eq("id", input.id).select().single()
          : await db.from("customer_measurements").insert(payload).select().single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async deleteMeasurement(id) {
        const { error } = await db.from("customer_measurements").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
      },
    };
  }

  window.APPOINTMENTS_STORE = {
    FIELDS,
    create() {
      if (!db) return null;
      return createSupabaseAdapter();
    },
  };
})();
