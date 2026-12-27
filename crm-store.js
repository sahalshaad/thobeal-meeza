/* CRM Data Adapter — Customers, Unified Purchase History (POS + Web), WhatsApp Enquiries & Follow-ups.
   Strictly Owner-only in both Supabase RLS and Test Mode (!db).
   Normalizes Qatar phone numbers so +974 3134 6654, 0097431346654, and 31346654 map to one customer. */
(() => {
  const KEYS = {
    customers: "tam_demo_customers",
    enquiries: "tam_demo_enquiries",
  };

  const POS_KEYS = {
    sales: "tam_demo_sales",
    saleItems: "tam_demo_sale_items",
    returns: "tam_demo_returns",
    orders: "tam_demo_orders",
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

  function normalizePhone(raw) {
    const digits = String(raw ?? "").replace(/[^0-9]+/g, "");
    if (!digits) return "";
    if (digits.startsWith("00")) return digits.slice(2);
    if (digits.length === 8) return `974${digits}`;
    return digits;
  }

  function parseTags(raw) {
    if (Array.isArray(raw)) {
      return [...new Set(raw.map((t) => String(t || "").trim()).filter(Boolean))];
    }
    return [...new Set(String(raw || "").split(",").map((t) => t.trim()).filter(Boolean))];
  }

  function waChatUrl(phone, text = "") {
    const key = normalizePhone(phone);
    if (!key) return "";
    const base = `https://wa.me/${key}`;
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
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

  function summarizeCustomers(customers, sales, returns, orders, enquiries) {
    // Auto-build virtual entries for any phone seen in POS sales or web orders that isn't saved yet
    const byKey = new Map();
    customers.forEach((c) => {
      const k = c.phone_key || normalizePhone(c.phone_display);
      if (k) byKey.set(k, { ...c, phone_key: k, saved: true });
    });

    const ensure = (name, phone, createdAt) => {
      const k = normalizePhone(phone);
      if (k.length < 6) return null;
      if (!byKey.has(k)) {
        byKey.set(k, {
          id: `auto-${k}`,
          name: String(name || "").trim() || "Walk-in Customer",
          phone_key: k,
          phone_display: String(phone || "").trim(),
          preferred_size: "",
          tags: [],
          notes: "",
          whatsapp_opt_in: false,
          created_at: createdAt || new Date().toISOString(),
          updated_at: createdAt || new Date().toISOString(),
          saved: false,
        });
      }
      return byKey.get(k);
    };

    const salesByKey = new Map();
    sales.forEach((s) => {
      const c = ensure(s.customer_name, s.customer_phone, s.created_at);
      if (!c) return;
      if (!salesByKey.has(c.phone_key)) salesByKey.set(c.phone_key, []);
      salesByKey.get(c.phone_key).push(s);
    });

    const ordersByKey = new Map();
    orders.forEach((o) => {
      const c = ensure(o.name, o.phone, o.created_at);
      if (!c) return;
      if (!ordersByKey.has(c.phone_key)) ordersByKey.set(c.phone_key, []);
      ordersByKey.get(c.phone_key).push(o);
    });

    const returnsBySale = new Map();
    returns.forEach((r) => {
      if (!returnsBySale.has(r.sale_id)) returnsBySale.set(r.sale_id, []);
      returnsBySale.get(r.sale_id).push(r);
    });

    const enqByKey = new Map();
    enquiries.forEach((e) => {
      const k = e.phone_key || normalizePhone(e.phone_display);
      if (!k) return;
      if (!enqByKey.has(k)) enqByKey.set(k, []);
      enqByKey.get(k).push(e);
    });

    return [...byKey.values()]
      .map((c) => {
        const cSales = salesByKey.get(c.phone_key) || [];
        const cOrders = ordersByKey.get(c.phone_key) || [];
        const cEnqs = enqByKey.get(c.phone_key) || [];
        const validSales = cSales.filter((s) => s.status !== "cancelled");
        const grossSpent = validSales.reduce((a, s) => a + Number(s.total || 0), 0);
        const totalRefunded = validSales.reduce((a, s) => {
          const rets = returnsBySale.get(s.id) || [];
          return a + rets.reduce((x, r) => x + Number(r.refund_amount || 0), 0);
        }, 0);
        const dates = [
          c.updated_at,
          ...cSales.map((s) => s.created_at),
          ...cOrders.map((o) => o.created_at),
          ...cEnqs.map((e) => e.created_at),
        ].filter(Boolean);
        dates.sort();

        return {
          ...c,
          sales_count: validSales.length,
          orders_count: cOrders.length,
          enquiries_count: cEnqs.length,
          total_spent: round2(Math.max(0, grossSpent - totalRefunded)),
          total_refunded: round2(totalRefunded),
          last_activity: dates[dates.length - 1] || c.created_at,
          history_sales: cSales.map((s) => ({ ...s, returns: returnsBySale.get(s.id) || [] })),
          history_orders: cOrders,
          history_enquiries: cEnqs,
        };
      })
      .sort((a, b) => String(b.last_activity || "").localeCompare(String(a.last_activity || "")));
  }

  function createLocalStore(ctx) {
    const requireOwner = () => {
      if (ctx.getRole() !== "owner") throw new Error("OWNER_ONLY: CRM is restricted to the Owner.");
    };

    return {
      qatarToday,
      normalizePhone,
      waChatUrl,

      async loadAll() {
        requireOwner();
        const customers = read(KEYS.customers, []);
        const enquiries = read(KEYS.enquiries, []);
        const sales = read(POS_KEYS.sales, []);
        const saleItems = read(POS_KEYS.saleItems, []);
        const returns = read(POS_KEYS.returns, []);
        const orders = read(POS_KEYS.orders, []);

        const salesWithItems = sales.map((s) => ({
          ...s,
          items: saleItems.filter((si) => si.sale_id === s.id),
        }));

        const enriched = summarizeCustomers(customers, salesWithItems, returns, orders, enquiries);
        return { customers: enriched, enquiries };
      },

      async saveCustomer(input) {
        requireOwner();
        const phoneKey = normalizePhone(input.phone_display || input.phone_key);
        if (phoneKey.length < 6) throw new Error("Enter a valid phone number (at least 6 digits).");
        const name = String(input.name || "").trim();
        if (!name) throw new Error("Customer name is required.");

        const list = read(KEYS.customers, []);
        const existingIdx = list.findIndex(
          (c) => (input.id && !String(input.id).startsWith("auto-") && c.id === input.id) || c.phone_key === phoneKey
        );
        const now = new Date().toISOString();
        const row = {
          id: existingIdx >= 0 ? list[existingIdx].id : `cust-${crypto.randomUUID()}`,
          name: name.slice(0, 100),
          phone_key: phoneKey,
          phone_display: String(input.phone_display || phoneKey).trim().slice(0, 30),
          preferred_size: String(input.preferred_size || "").trim().slice(0, 20),
          tags: parseTags(input.tags),
          notes: String(input.notes || "").trim().slice(0, 600),
          whatsapp_opt_in: Boolean(input.whatsapp_opt_in),
          created_at: existingIdx >= 0 ? list[existingIdx].created_at : now,
          updated_at: now,
        };
        if (existingIdx >= 0) list[existingIdx] = row;
        else list.unshift(row);
        write(KEYS.customers, list);
        return row;
      },

      async saveEnquiry(input) {
        requireOwner();
        const contactName = String(input.contact_name || "").trim();
        if (!contactName) throw new Error("Contact name is required.");
        const subject = String(input.subject || "").trim();
        if (!subject) throw new Error("Enter the dress or enquiry subject.");

        const phoneDisplay = String(input.phone_display || "").trim();
        const phoneKey = normalizePhone(phoneDisplay);
        const channel = ["whatsapp", "instagram", "phone", "walk_in"].includes(input.channel) ? input.channel : "whatsapp";
        const status = ["new", "replied", "converted", "closed"].includes(input.status) ? input.status : "new";
        const followUpDate = String(input.follow_up_date || "").trim() || null;

        // Auto-save/link customer if valid phone provided
        let customerId = input.customer_id || null;
        if (phoneKey.length >= 6) {
          const savedCust = await this.saveCustomer({
            id: customerId && !String(customerId).startsWith("auto-") ? customerId : null,
            name: contactName,
            phone_display: phoneDisplay,
            phone_key: phoneKey,
            // Preserve existing profile metadata if customer already exists
            ...(() => {
              const ex = read(KEYS.customers, []).find((c) => c.phone_key === phoneKey);
              return ex ? { preferred_size: ex.preferred_size, tags: ex.tags, notes: ex.notes, whatsapp_opt_in: ex.whatsapp_opt_in } : {};
            })(),
          });
          customerId = savedCust.id;
        }

        const list = read(KEYS.enquiries, []);
        const idx = input.id ? list.findIndex((e) => e.id === input.id) : -1;
        const now = new Date().toISOString();
        const row = {
          id: idx >= 0 ? list[idx].id : `enq-${crypto.randomUUID()}`,
          customer_id: customerId,
          contact_name: contactName.slice(0, 100),
          phone_key: phoneKey,
          phone_display: phoneDisplay.slice(0, 30),
          channel,
          subject: subject.slice(0, 160),
          notes: String(input.notes || "").trim().slice(0, 600),
          status,
          follow_up_date: followUpDate,
          completed_at: ["converted", "closed"].includes(status) ? now : null,
          created_at: idx >= 0 ? list[idx].created_at : now,
          updated_at: now,
        };
        if (idx >= 0) list[idx] = row;
        else list.unshift(row);
        write(KEYS.enquiries, list);
        return row;
      },

      async updateEnquiry(id, patch) {
        requireOwner();
        const list = read(KEYS.enquiries, []);
        const idx = list.findIndex((e) => e.id === id);
        if (idx < 0) throw new Error("Enquiry not found.");
        const nextStatus = patch.status ?? list[idx].status;
        list[idx] = {
          ...list[idx],
          ...patch,
          status: nextStatus,
          completed_at: ["converted", "closed"].includes(nextStatus) ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        };
        write(KEYS.enquiries, list);
        return list[idx];
      },
    };
  }

  function createSupabaseStore(ctx) {
    return {
      qatarToday,
      normalizePhone,
      waChatUrl,

      async loadAll() {
        const [cRes, eRes, sRes, siRes, rRes, oRes] = await Promise.all([
          db.from("customers").select("*").order("updated_at", { ascending: false }),
          db.from("customer_enquiries").select("*").order("created_at", { ascending: false }).limit(300),
          db.from("sales").select("*").order("created_at", { ascending: false }).limit(500),
          db.from("sale_items").select("*"),
          db.from("sale_returns").select("*"),
          db.from("orders").select("*").order("created_at", { ascending: false }).limit(500),
        ]);
        if (cRes.error) throw new Error(cRes.error.message);
        if (eRes.error) throw new Error(eRes.error.message);

        const items = siRes.data || [];
        const salesWithItems = (sRes.data || []).map((s) => ({
          ...s,
          items: items.filter((si) => si.sale_id === s.id),
        }));
        const enriched = summarizeCustomers(
          cRes.data || [],
          salesWithItems,
          rRes.data || [],
          oRes.data || [],
          eRes.data || []
        );
        return { customers: enriched, enquiries: eRes.data || [] };
      },

      async saveCustomer(input) {
        const phoneKey = normalizePhone(input.phone_display || input.phone_key);
        if (phoneKey.length < 6) throw new Error("Enter a valid phone number (at least 6 digits).");
        const payload = {
          name: String(input.name || "").trim().slice(0, 100),
          phone_key: phoneKey,
          phone_display: String(input.phone_display || phoneKey).trim().slice(0, 30),
          preferred_size: String(input.preferred_size || "").trim().slice(0, 20),
          tags: parseTags(input.tags),
          notes: String(input.notes || "").trim().slice(0, 600),
          whatsapp_opt_in: Boolean(input.whatsapp_opt_in),
          updated_at: new Date().toISOString(),
        };
        const { data, error } = await db
          .from("customers")
          .upsert(payload, { onConflict: "phone_key" })
          .select()
          .single();
        if (error) throw new Error(error.message);
        return data;
      },

      async saveEnquiry(input) {
        const phoneDisplay = String(input.phone_display || "").trim();
        const phoneKey = normalizePhone(phoneDisplay);
        let customerId = input.customer_id && !String(input.customer_id).startsWith("auto-") ? input.customer_id : null;
        if (!customerId && phoneKey.length >= 6) {
          const { data: ex } = await db.from("customers").select("id").eq("phone_key", phoneKey).maybeSingle();
          if (ex) customerId = ex.id;
        }
        const status = ["new", "replied", "converted", "closed"].includes(input.status) ? input.status : "new";
        const payload = {
          customer_id: customerId,
          contact_name: String(input.contact_name || "").trim().slice(0, 100),
          phone_key: phoneKey,
          phone_display: phoneDisplay.slice(0, 30),
          channel: ["whatsapp", "instagram", "phone", "walk_in"].includes(input.channel) ? input.channel : "whatsapp",
          subject: String(input.subject || "").trim().slice(0, 160),
          notes: String(input.notes || "").trim().slice(0, 600),
          status,
          follow_up_date: String(input.follow_up_date || "").trim() || null,
          completed_at: ["converted", "closed"].includes(status) ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        };
        const { data, error } = input.id
          ? await db.from("customer_enquiries").update(payload).eq("id", input.id).select().single()
          : await db.from("customer_enquiries").insert(payload).select().single();
        if (error) throw new Error(error.message);
        return data;
      },

      async updateEnquiry(id, patch) {
        const payload = { ...patch, updated_at: new Date().toISOString() };
        if (patch.status) {
          payload.completed_at = ["converted", "closed"].includes(patch.status) ? new Date().toISOString() : null;
        }
        const { data, error } = await db
          .from("customer_enquiries")
          .update(payload)
          .eq("id", id)
          .select()
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
    };
  }

  window.CRM_STORE = {
    KEYS,
    normalizePhone,
    waChatUrl,
    create(ctx) {
      return db ? createSupabaseStore(ctx) : createLocalStore(ctx);
    },
  };
})();
