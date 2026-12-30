/* Public Fabric Options Data Adapter (zero cost/supplier leakage to storefront).
   Reads/writes public.public_fabric_options; optionally links material_id privately. */
(() => {
  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Action failed.");
    if (/row-level security/i.test(raw)) return "Only Owner or Manager can manage public fabric options.";
    if (/relation .* does not exist/i.test(raw)) {
      return "Run migration 20261230180509_tailoring_designs_and_fabrics.sql first.";
    }
    return raw;
  };

  function createSupabaseAdapter() {
    async function uploadImage(file) {
      if (!file) return "";
      const out = await compressToWebP(file, { maxSide: 1200, quality: 0.8 });
      const path = `fabrics/${crypto.randomUUID()}.${out.ext}`;
      const { error } = await db.storage.from("products").upload(path, out.file, { contentType: out.file.type });
      if (error) throw new Error(friendlyErr(error));
      return db.storage.from("products").getPublicUrl(path).data.publicUrl;
    }

    return {
      friendlyErr,
      uploadImage,

      async loadAll() {
        const [fRes, mRes] = await Promise.all([
          db
            .from("public_fabric_options")
            .select("*")
            .order("sort_order", { ascending: true })
            .order("name_en", { ascending: true }),
          db
            .from("materials")
            .select("id, name, category")
            .order("name", { ascending: true })
            .then((r) => r, () => ({ data: [], error: null })),
        ]);
        if (fRes.error) throw new Error(friendlyErr(fRes.error));
        return {
          fabrics: fRes.data || [],
          materials: Array.isArray(mRes.data) ? mRes.data : [],
        };
      },

      async save(input) {
        const nameEn = String(input.name_en || "").trim();
        if (!nameEn) throw new Error("English fabric name is required.");
        const priceRaw = input.price_per_meter_qar;
        const payload = {
          material_id: input.material_id || null,
          name_en: nameEn.slice(0, 100),
          name_ar: String(input.name_ar || "").trim().slice(0, 100),
          category: String(input.category || "silk"),
          color_en: String(input.color_en || "").trim().slice(0, 60),
          color_ar: String(input.color_ar || "").trim().slice(0, 60),
          description_en: String(input.description_en || "").trim().slice(0, 400),
          description_ar: String(input.description_ar || "").trim().slice(0, 400),
          price_per_meter_qar:
            priceRaw === "" || priceRaw === null || priceRaw === undefined ? null : Math.max(0, Number(priceRaw)),
          image_url: String(input.image_url || "").trim().slice(0, 500),
          available: input.available !== false,
          active: input.active !== false,
          sort_order: Number.isFinite(Number(input.sort_order)) ? Number(input.sort_order) : 10,
        };
        const { data, error } = input.id
          ? await db.from("public_fabric_options").update(payload).eq("id", input.id).select().single()
          : await db.from("public_fabric_options").insert(payload).select().single();
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async remove(id) {
        const { error } = await db.from("public_fabric_options").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
      },
    };
  }

  window.FABRICS_STORE = {
    create() {
      if (!db) return null;
      return createSupabaseAdapter();
    },
  };
})();
