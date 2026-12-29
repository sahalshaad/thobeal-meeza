/* Online Orders & Fulfillment Settings Supabase Store */
(() => {
  function friendlyErr(err) {
    if (!err) return "Something went wrong.";
    const msg = String(err.message || err);
    if (/does not exist|schema cache/i.test(msg)) {
      return "Online Orders migration is not applied yet. Run supabase/migrations/20261229000001_online_orders.sql in Supabase SQL Editor.";
    }
    return msg;
  }

  function safeMapsUrl(raw) {
    const val = String(raw || "").trim();
    if (!val || val.length > 300) return "";
    try {
      const u = new URL(val);
      if (u.protocol !== "https:") return "";
      const host = u.hostname.toLowerCase();
      const ok =
        host === "maps.google.com" ||
        (host === "www.google.com" && u.pathname.startsWith("/maps")) ||
        host === "maps.app.goo.gl" ||
        (host === "goo.gl" && u.pathname.startsWith("/maps"));
      return ok ? u.toString() : "";
    } catch {
      return "";
    }
  }

  function phoneDigits(raw) {
    const digits = String(raw || "").replace(/[^0-9]/g, "");
    if (digits.length === 8) return "974" + digits;
    return digits;
  }

  function createStore() {
    return {
      async fetchAll() {
        const [ordersRes, itemsRes, settingsRes] = await Promise.all([
          db.from("online_orders").select("*").order("created_at", { ascending: false }).limit(200),
          db.from("online_order_items").select("*").order("id", { ascending: true }).limit(1000),
          db.from("store_settings").select("*").eq("id", 1).maybeSingle(),
        ]);
        if (ordersRes.error) throw ordersRes.error;
        const itemsByOrder = {};
        if (!itemsRes.error && Array.isArray(itemsRes.data)) {
          for (const it of itemsRes.data) {
            if (!itemsByOrder[it.order_id]) itemsByOrder[it.order_id] = [];
            itemsByOrder[it.order_id].push(it);
          }
        }
        const orders = (ordersRes.data || []).map((o) => ({
          ...o,
          items: itemsByOrder[o.id] || [],
        }));
        const settings = settingsRes.error ? null : settingsRes.data;
        return { orders, settings };
      },

      async updateStatus(orderId, status) {
        const { error } = await db.from("online_orders").update({ status }).eq("id", orderId);
        if (error) throw error;
      },

      async saveSettings(payload) {
        const { error } = await db.from("store_settings").upsert({ id: 1, ...payload });
        if (error) throw error;
      },

      async createManualOrder(payload) {
        const now = new Date();
        const qDate = now.toLocaleDateString("en-CA", { timeZone: "Asia/Qatar" }).replace(/-/g, "");
        const rand = String(Math.floor(1000 + Math.random() * 9000));
        const orderNumber = `TM-${qDate}-M${rand}`;
        const rawNorm = String(payload.customer_phone || "").replace(/[^0-9]/g, "");
        const phoneNorm = rawNorm.length >= 8 ? rawNorm.slice(-8) : rawNorm;

        const parts = [];
        if (payload.zone_no) parts.push(`Zone ${payload.zone_no}`);
        if (payload.street_no) parts.push(`St ${payload.street_no}`);
        if (payload.building_no) parts.push(`Bldg ${payload.building_no}`);
        if (payload.flat_no) parts.push(payload.flat_no);
        const addrSummary = payload.fulfillment_type === "cod" ? parts.join(" · ") : "";
        const price = payload.unit_price === "" || payload.unit_price === null ? null : Number(payload.unit_price);
        const qty = Math.max(1, Math.min(20, Number(payload.quantity) || 1));
        const fee = payload.fulfillment_type === "cod" ? Math.max(0, Number(payload.delivery_fee_qar) || 0) : 0;
        const hasPending = price === null || !Number.isFinite(price);
        const lineTotal = hasPending ? 0 : Math.round(price * qty * 100) / 100;

        const { data: order, error: oErr } = await db
          .from("online_orders")
          .insert({
            order_number: orderNumber,
            channel: "manual",
            fulfillment_type: payload.fulfillment_type,
            payment_method: payload.fulfillment_type === "pickup" ? "pay_on_pickup" : "cod",
            status: "confirmed",
            customer_name: payload.customer_name.trim(),
            customer_phone: payload.customer_phone.trim(),
            customer_phone_norm: phoneNorm,
            area: payload.fulfillment_type === "cod" ? (payload.area || "").trim() : "",
            zone_no: payload.fulfillment_type === "cod" ? (payload.zone_no || "").trim() : "",
            street_no: payload.fulfillment_type === "cod" ? (payload.street_no || "").trim() : "",
            building_no: payload.fulfillment_type === "cod" ? (payload.building_no || "").trim() : "",
            flat_no: payload.fulfillment_type === "cod" ? (payload.flat_no || "").trim() : "",
            zone_street_building: addrSummary,
            map_url: payload.fulfillment_type === "cod" ? safeMapsUrl(payload.map_url) : "",
            notes: (payload.notes || "").trim(),
            subtotal_qar: lineTotal,
            discount_qar: 0,
            delivery_fee_qar: fee,
            total_qar: lineTotal + fee,
            has_pending_price: hasPending,
          })
          .select("*")
          .single();
        if (oErr) throw oErr;

        const { error: iErr } = await db.from("online_order_items").insert({
          order_id: order.id,
          product_name: payload.product_name.trim(),
          size: (payload.size || "Standard").trim(),
          quantity: qty,
          base_unit_price_qar: hasPending ? null : price,
          final_unit_price_qar: hasPending ? null : price,
          discount_unit_qar: 0,
          line_total_qar: lineTotal,
          price_pending: hasPending,
        });
        if (iErr) throw iErr;
        return order;
      },
    };
  }

  window.ONLINE_ORDERS_STORE = { createStore, friendlyErr, safeMapsUrl, phoneDigits };
})();
