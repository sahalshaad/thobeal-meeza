/* Customer Reviews Moderation Data Adapter (public.customer_reviews) */
(() => {
  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Action failed.");
    if (/row-level security/i.test(raw)) return "Only Owner or Manager can manage customer reviews.";
    if (/relation .* does not exist/i.test(raw)) {
      return "Run migration 20261230182829_customer_reviews_and_ratings.sql first.";
    }
    return raw;
  };

  function createSupabaseAdapter() {
    return {
      friendlyErr,

      async loadAll() {
        const { data, error } = await db
          .from("customer_reviews")
          .select("*")
          .order("created_at", { ascending: false });
        if (error) throw new Error(friendlyErr(error));
        return data || [];
      },

      async setStatus(id, status, verifiedVisit = null) {
        const patch = {
          status,
          approved_at: status === "approved" ? new Date().toISOString() : null,
        };
        if (verifiedVisit !== null) patch.verified_visit = Boolean(verifiedVisit);
        const { data, error } = await db
          .from("customer_reviews")
          .update(patch)
          .eq("id", id)
          .select()
          .single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async createManual(input) {
        const payload = {
          product_id: input.product_id || null,
          reviewer_name: String(input.reviewer_name || "").trim().slice(0, 80),
          rating: Math.max(1, Math.min(5, Number(input.rating || 5))),
          title: String(input.title || "").trim().slice(0, 120),
          comment: String(input.comment || "").trim().slice(0, 800),
          service_tag: String(input.service_tag || "tailoring"),
          verified_visit: Boolean(input.verified_visit),
          status: input.status || "approved",
          approved_at: (input.status || "approved") === "approved" ? new Date().toISOString() : null,
        };
        const { data, error } = await db
          .from("customer_reviews")
          .insert(payload)
          .select()
          .single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async remove(id) {
        const { error } = await db.from("customer_reviews").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
      },
    };
  }

  window.REVIEWS_STORE = {
    create() {
      if (!db) return null;
      return createSupabaseAdapter();
    },
  };
})();
