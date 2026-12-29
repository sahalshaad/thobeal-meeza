/* Two-Level Categories, Subcategories & MOCI-Gated Offers Data Adapter
   Uses public.categories, public.offers, public.offer_products, public.public_product_pricing.
   All prices & statuses use Asia/Qatar (+03:00) server time as single source of truth. */
(() => {
  const friendlyErr = (err) => {
    const raw = String(err?.message || err || "Action failed.");
    if (raw.includes("MAX_CATEGORY_DEPTH_EXCEEDED")) return "Categories support strictly 2 levels (Category → Subcategory).";
    if (raw.includes("CATEGORY_HAS_SUBCATEGORIES")) return "Delete or move all subcategories before deleting this category.";
    if (raw.includes("CATEGORY_HAS_PRODUCTS")) return "Cannot delete this category because products are still assigned to it.";
    if (raw.includes("CATEGORY_HAS_OFFERS")) return "Cannot delete this category because an offer still targets it.";
    if (raw.includes("INVALID_CATEGORY_PARENT")) return "A category cannot be its own parent.";
    if (raw.includes("INVALID_SUBCATEGORY_PARENT")) return "Selected subcategory does not belong to the chosen category.";
    if (raw.includes("MOCI_LICENCE_REQUIRED")) return "A MOCI licence number is required before scheduling or activating an offer.";
    if (raw.includes("INVALID_OFFER_DATES")) return "Offer end date/time must be after the start date/time.";
    if (raw.includes("INVALID_SCOPE_CATEGORY")) return "Choose a top-level category for category scope.";
    if (raw.includes("INVALID_SCOPE_SUBCATEGORY")) return "Choose a subcategory for subcategory scope.";
    if (raw.includes("OWNER_ONLY")) return "Only the Owner can manage categories and offers.";
    if (/relation .* does not exist/i.test(raw)) {
      return "Run supabase/migrations/20261228000009_categories_offers.sql in Supabase first.";
    }
    return raw;
  };

  function slugify(raw) {
    const cleaned = String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
    return cleaned || "";
  }

  function toQatarInput(iso) {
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
  }

  function fromQatarInput(val) {
    if (!val) return null;
    return new Date(`${val}:00+03:00`).toISOString();
  }

  function formatQatar(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-GB", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function effectiveStatus(offer) {
    if (!offer) return "draft";
    if (offer.status === "draft") return "draft";
    if (offer.status === "ended") return "ended";
    const now = Date.now();
    const s = new Date(offer.starts_at).getTime();
    const e = new Date(offer.ends_at).getTime();
    if (Number.isFinite(s) && now < s) return "scheduled";
    if (Number.isFinite(e) && now > e) return "ended";
    return "active";
  }

  function createSupabaseAdapter(ctx) {
    async function uploadImage(file, folder = "categories") {
      if (!file) return "";
      const out = await compressToWebP(file, { maxSide: 1200, quality: 0.8 });
      const path = `${folder}/${crypto.randomUUID()}.${out.ext}`;
      const { error } = await db.storage.from("products").upload(path, out.file, { contentType: out.file.type });
      if (error) throw new Error(friendlyErr(error));
      return db.storage.from("products").getPublicUrl(path).data.publicUrl;
    }

    async function syncLegacyTabs(categories) {
      try {
        const roots = categories
          .filter((c) => !c.parent_id && c.active !== false)
          .sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en));
        const items = roots.map((c) => ({
          value: c.name_en,
          label_en: c.name_en,
          label_ar: c.name_ar || c.name_en,
        }));
        await db
          .from("site_content")
          .upsert({ key: "tabs", data: { items }, updated_at: new Date().toISOString() }, { onConflict: "key" });
      } catch {
        // Non-fatal compatibility sync
      }
    }

    return {
      friendlyErr,
      slugify,
      toQatarInput,
      fromQatarInput,
      formatQatar,
      effectiveStatus,
      uploadImage,

      async loadAll() {
        const [cRes, oRes, opRes, prRes] = await Promise.all([
          db.from("categories").select("*").order("sort_order", { ascending: true }).order("name_en", { ascending: true }),
          db.from("offers").select("*").order("created_at", { ascending: false }),
          db.from("offer_products").select("offer_id, product_id"),
          db.from("public_product_pricing").select("*"),
        ]);
        if (cRes.error) throw new Error(friendlyErr(cRes.error));
        if (oRes.error) throw new Error(friendlyErr(oRes.error));

        const opMap = new Map();
        for (const row of opRes.data || []) {
          if (!opMap.has(row.offer_id)) opMap.set(row.offer_id, []);
          opMap.get(row.offer_id).push(row.product_id);
        }

        const categories = cRes.data || [];
        const offers = (oRes.data || []).map((o) => ({
          ...o,
          product_ids: opMap.get(o.id) || [],
          effective_status: effectiveStatus(o),
        }));
        const pricing = Object.fromEntries((prRes.data || []).map((p) => [p.product_id, p]));
        return { categories, offers, pricing };
      },

      async saveCategory(input, currentCategories = []) {
        const nameEn = String(input.name_en || "").trim();
        if (!nameEn) throw new Error("English category name is required.");
        const slug = slugify(input.slug || nameEn);
        const payload = {
          parent_id: input.parent_id || null,
          slug,
          name_en: nameEn.slice(0, 80),
          name_ar: String(input.name_ar || "").trim().slice(0, 80),
          image_url: String(input.image_url || "").trim().slice(0, 500),
          sort_order: Number.isFinite(Number(input.sort_order)) ? Number(input.sort_order) : (currentCategories.length + 1) * 10,
          active: input.active !== false,
        };
        const { data, error } = input.id
          ? await db.from("categories").update(payload).eq("id", input.id).select().single()
          : await db.from("categories").insert(payload).select().single();
        if (error) throw new Error(friendlyErr(error));

        const all = await db.from("categories").select("*").order("sort_order", { ascending: true });
        if (!all.error) await syncLegacyTabs(all.data || []);
        return data;
      },

      async setCategoryActive(id, active) {
        const { data, error } = await db.from("categories").update({ active: Boolean(active) }).eq("id", id).select().single();
        if (error) throw new Error(friendlyErr(error));
        const all = await db.from("categories").select("*").order("sort_order", { ascending: true });
        if (!all.error) await syncLegacyTabs(all.data || []);
        return data;
      },

      async reorderCategories(orderedIds) {
        const { error } = await db.rpc("reorder_categories", { p_ordered_ids: orderedIds });
        if (error) throw new Error(friendlyErr(error));
        const all = await db.from("categories").select("*").order("sort_order", { ascending: true });
        if (!all.error) await syncLegacyTabs(all.data || []);
      },

      async deleteCategory(id) {
        const { error } = await db.from("categories").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
        const all = await db.from("categories").select("*").order("sort_order", { ascending: true });
        if (!all.error) await syncLegacyTabs(all.data || []);
      },

      async saveOffer(input) {
        if (["scheduled", "active"].includes(input.status) && !String(input.moci_licence_no || "").trim()) {
          throw new Error("A MOCI licence number is required before scheduling or activating an offer.");
        }
        const { data, error } = await db.rpc("save_offer", {
          p_id: input.id || null,
          p_name_en: input.name_en,
          p_name_ar: input.name_ar || "",
          p_discount_type: input.discount_type,
          p_discount_value: Number(input.discount_value),
          p_starts_at: input.starts_at,
          p_ends_at: input.ends_at,
          p_moci_licence_no: input.moci_licence_no || "",
          p_banner_title_en: input.banner_title_en || "",
          p_banner_title_ar: input.banner_title_ar || "",
          p_banner_sub_en: input.banner_sub_en || "",
          p_banner_sub_ar: input.banner_sub_ar || "",
          p_banner_image_url: input.banner_image_url || "",
          p_scope_type: input.scope_type,
          p_scope_category_id: input.scope_type === "products" ? null : input.scope_category_id || null,
          p_status: input.status || "draft",
          p_product_ids: input.scope_type === "products" ? input.product_ids || [] : [],
        });
        if (error) throw new Error(friendlyErr(error));
        return data;
      },

      async deleteOffer(id) {
        const { error } = await db.from("offers").delete().eq("id", id);
        if (error) throw new Error(friendlyErr(error));
      },
    };
  }

  window.CAT_OFFERS_STORE = {
    friendlyErr,
    slugify,
    toQatarInput,
    fromQatarInput,
    formatQatar,
    effectiveStatus,
    create(ctx) {
      if (!db) return null;
      return createSupabaseAdapter(ctx);
    },
  };
})();
