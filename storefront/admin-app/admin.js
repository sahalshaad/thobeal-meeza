(() => {
  const loginMsgEl = $("#login-msg");
  const msgEl = $("#msg");
  const cmsStatusEl = $("#cms-status");
  const states = ["new", "confirmed", "ready", "delivered", "cancelled"];
  const DEFAULT_SIZES = ["S", "M", "L", "XL"];
  const EDITORIAL_KEYS = [
    { key: "tall", label: "Tile 1 — Tall (Start)" },
    { key: "small1", label: "Tile 2 — Small Top Left" },
    { key: "small2", label: "Tile 3 — Small Top Right" },
    { key: "wide", label: "Tile 4 — Wide Bottom" },
  ];
  const COLLECTION_KEYS = [
    { key: "0", label: "Collection Tile 1" },
    { key: "1", label: "Collection Tile 2" },
    { key: "2", label: "Collection Tile 3" },
    { key: "3", label: "Collection Tile 4" },
  ];

  const VIEW_META = {
    overview: {
      title: "Overview",
      sub: "Live sales, tailoring due alerts, stock value, production, and supplier balances.",
      cta: "+ Add design",
      go: "add-product",
    },
    orders: {
      title: "Orders",
      sub: "Filter, search, and update order statuses.",
      cta: "",
      go: "",
    },
    "online-orders": {
      title: "Online Orders",
      sub: "Web, WhatsApp, and manual pickup/COD orders plus delivery settings.",
      cta: "",
      go: "",
    },
    products: {
      title: "Designs",
      sub: "Manage tailoring designs, photos, starting prices, stitching time, and ready rack pieces.",
      cta: "+ Add design",
      go: "add-product",
    },
    "add-product": {
      title: "Add Design",
      sub: "Create or update a tailoring design (or ready rack piece).",
      cta: "View designs",
      go: "products",
    },
    fabrics: {
      title: "Fabric Showcase",
      sub: "Manage public fabric options shown on /fabrics and Design Details (costs stay private).",
      cta: "",
      go: "",
    },
    reviews: {
      title: "Customer Reviews",
      sub: "Approve, hide, or verify real reviews about your designs and tailoring service.",
      cta: "",
      go: "",
    },
    appointments: {
      title: "Appointments",
      sub: "Incoming measurement visits, fabric consultations, fitting trials, and saved measurements.",
      cta: "",
      go: "",
    },
    tailoring: {
      title: "Tailoring Workshop",
      sub: "Job tickets, stitching stages, frozen measurements, tailor assignment, fabric deduction & alterations.",
      cta: "",
      go: "",
      access: "prod",
      ownerOnly: false,
    },
    reports: {
      title: "Reports",
      sub: "Unified Sales & Collections, Pending Orders, Customer Dues, and Owner-only Profit Report.",
      cta: "",
      go: "",
      access: "mgr",
      ownerOnly: false,
    },
    hero: {
      title: "Hero Banner",
      sub: "Edit the main homepage banner in English and Arabic.",
      cta: "",
      go: "",
    },
    offers: {
      title: "Offer Banner",
      sub: "Control the optional discount banner (hidden unless enabled).",
      cta: "",
      go: "",
    },
    tabs: {
      title: "Categories",
      sub: "Add and manage saved categories used across dresses, banners, and storefront tabs.",
      cta: "",
      go: "",
    },
    editorial: {
      title: "Editorial Grid",
      sub: "Edit the 4 editorial showcase tiles (tall, 2 small, wide).",
      cta: "",
      go: "",
    },
    collections: {
      title: "Collection Tiles",
      sub: "Edit the section heading and 4 collection tiles.",
      cta: "",
      go: "",
    },
    pos: {
      title: "Counter Billing",
      sub: "Fast billing for tablet & desktop. Cash or external card terminal. No tax.",
      cta: "",
      go: "",
      ownerOnly: false,
    },
    receipts: {
      title: "Receipts & Returns",
      sub: "Reprint 80mm/A4 receipts, process returns/exchanges, or cancel with reason.",
      cta: "",
      go: "",
      ownerOnly: false,
    },
    inventory: {
      title: "Inventory & Stock",
      sub: "Shared per-size stock count for website & counter plus movement ledger.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    labels: {
      title: "Barcode Labels",
      sub: "Printable Code 128 labels per dress and size.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    expenses: {
      title: "Expenses",
      sub: "Track shop expenses with private receipt uploads.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    "daily-cash": {
      title: "Daily Cash",
      sub: "Reconcile opening cash, sales, refunds, expenses & lock the day.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    profit: {
      title: "Profit Report",
      sub: "Owner-only revenue, COGS, gross profit, expenses & net profit.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    staff: {
      title: "Staff & Roles",
      sub: "Owner / Cashier permissions and per-cashier discount caps.",
      cta: "",
      go: "",
      ownerOnly: true,
    },
    crm: {
      title: "CRM",
      sub: "Customers, unified POS & website purchase history, WhatsApp enquiries & follow-ups.",
      cta: "",
      go: "",
      access: "owner",
    },
    suppliers: {
      title: "Suppliers",
      sub: "Contacts, purchase history, paid totals, and balances owed.",
      cta: "",
      go: "",
      access: "costs",
    },
    materials: {
      title: "Materials",
      sub: "Cloth, crystals, and accessories with stock, low-stock alerts, and movement log.",
      cta: "",
      go: "",
      access: "prod",
    },
    purchases: {
      title: "Purchases",
      sub: "Supplier POs, partial/full payments, and private invoice uploads.",
      cta: "",
      go: "",
      access: "costs",
    },
    production: {
      title: "Production Orders",
      sub: "Track cutting, stitching, finishing, materials used/wasted, and stock completions.",
      cta: "",
      go: "",
      access: "prod",
    },
    "production-costs": {
      title: "Production Costs",
      sub: "Frozen cost per dress (materials + labour + other), selling price & margin.",
      cta: "",
      go: "",
      access: "costs",
    },
    "my-attendance": {
      title: "My Attendance",
      sub: "Clock in and out using Doha server time and request corrections.",
      cta: "",
      go: "",
      access: "all",
    },
    "my-leave": {
      title: "My Leave",
      sub: "View your balances and submit leave requests.",
      cta: "",
      go: "",
      access: "all",
    },
    employees: {
      title: "Employees",
      sub: "Full employee records, private photos, 2FA-protected QID & console logins.",
      cta: "",
      go: "",
      access: "owner",
    },
    attendance: {
      title: "Attendance",
      sub: "Team attendance log and manager-approved correction queue.",
      cta: "",
      go: "",
      access: "mgr",
    },
    leave: {
      title: "Leave",
      sub: "Approve or reject leave requests; owner configures types and balances.",
      cta: "",
      go: "",
      access: "mgr",
    },
    salaries: {
      title: "Salaries & Payslips",
      sub: "Owner-only manual salary records, advances, and bilingual payslips.",
      cta: "",
      go: "",
      access: "owner",
    },
    "hr-audit": {
      title: "HR Audit Log",
      sub: "Immutable record of HR changes and 2FA-protected QID views/reveals/edits.",
      cta: "",
      go: "",
      access: "owner",
    },
  };

  let allOrders = [];
  let prods = [];
  let categories = [];
  let cmsCache = {};
  let previewUrl = "";
  let demoMode = false;
  let currentRole = "owner";
  let currentUserId = "demo-owner";
  let currentCanViewCosts = true;
  let posApi = null;
  let crmApi = null;
  let ppApi = null;
  let hrApi = null;
  let empApi = null;
  let catOffersApi = null;
  let fabricsApi = null;
  let reviewsApi = null;
  let appointmentsApi = null;
  let tailoringApi = null;
  let tailoringPayApi = null;
  let reportsApi = null;
  let onlineOrdersApi = null;
  let dashApi = null;
  let activeView = "overview";
  let orderStatusFilter = "";
  let orderSearch = "";
  let prodFilter = "";
  let prodSearch = "";

  const DEMO_KEYS = {
    orders: "tam_demo_orders",
    products: "tam_demo_products",
    siteContent: "tam_demo_site_content",
  };

  function readDemo(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      const parsed = JSON.parse(raw);
      return parsed ?? structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function writeDemo(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error("Browser storage is full. Try a smaller image or clear old test items.");
    }
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected image file."));
      reader.readAsDataURL(file);
    });
  }

  function sayLogin(text, isError = false) {
    if (!loginMsgEl) return;
    loginMsgEl.textContent = text;
    loginMsgEl.classList.toggle("is-error", isError);
  }

  function say(text, isError = false) {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.classList.toggle("is-error", isError);
  }

  function sayCms(text, isError = false) {
    if (!cmsStatusEl) return;
    cmsStatusEl.textContent = text;
    cmsStatusEl.classList.toggle("is-error", isError);
  }

  function clearPreview() {
    const wrap = $("#pf-preview-wrap");
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = "";
    }
    if (wrap) {
      wrap.hidden = true;
      wrap.innerHTML = "";
    }
  }

  function showPreview(url) {
    const wrap = $("#pf-preview-wrap");
    if (!wrap || !url) return;
    wrap.innerHTML = `<img id="pf-preview" class="admin-preview" src="${esc(url)}" alt="Selected photo preview">`;
    wrap.hidden = false;
  }

  function field(form, name) {
    return form.elements.namedItem(name);
  }

  function parseSizes(raw) {
    const list = String(raw || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return list.length ? [...new Set(list)] : [];
  }

  function isOfferLive(offer) {
    if (!offer || offer.active !== true) return false;
    return Boolean(String(offer.title_en || "").trim() || String(offer.title_ar || "").trim());
  }

  // --- Navigation & Mobile Sidebar ---
  const sidebar = $("#admin-sidebar");
  const sidebarBackdrop = $("#sidebar-backdrop");
  const sidebarOpenBtn = $("#sidebar-open");
  const sidebarCloseBtn = $("#sidebar-close");

  function setSidebar(open) {
    if (!sidebar || !sidebarBackdrop || !sidebarOpenBtn) return;
    sidebar.classList.toggle("is-open", open);
    sidebarBackdrop.hidden = !open;
    sidebarOpenBtn.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
    if (open) sidebarCloseBtn?.focus();
  }

  sidebarOpenBtn?.addEventListener("click", () => setSidebar(true));
  sidebarCloseBtn?.addEventListener("click", () => setSidebar(false));
  sidebarBackdrop?.addEventListener("click", () => setSidebar(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar?.classList.contains("is-open")) setSidebar(false);
  });

  // --- Collapsible Sidebar Accordion & Rolled-Up Alert Badges ---
  function setNavGroupOpen(groupEl, open) {
    if (!groupEl) return;
    const btn = groupEl.querySelector(".admin-nav-toggle");
    const panel = groupEl.querySelector(".admin-nav-items");
    if (btn) btn.setAttribute("aria-expanded", String(open));
    if (panel) panel.hidden = !open;
  }

  function syncGroupBadges() {
    document.querySelectorAll(".admin-nav-group--acc").forEach((grp) => {
      const grpBadge = grp.querySelector(".admin-nav-group-count");
      const panel = grp.querySelector(".admin-nav-items");
      if (!grpBadge || !panel) return;
      let total = 0;
      panel.querySelectorAll(".admin-nav-count").forEach((b) => {
        if (!b.hidden) total += Math.max(0, Number(b.textContent) || 0);
      });
      const show = panel.hidden && total > 0;
      if (grpBadge.textContent !== String(total)) grpBadge.textContent = String(total);
      if (grpBadge.hidden !== !show) grpBadge.hidden = !show;
    });
    dashApi?.syncTopBell?.();
  }

  function openGroupForView(key) {
    const activeLink = document.querySelector(`[data-nav="${key}"]`);
    const targetGrp = activeLink?.closest(".admin-nav-group--acc");
    document.querySelectorAll(".admin-nav-group--acc").forEach((grp) => {
      setNavGroupOpen(grp, grp === targetGrp);
    });
    syncGroupBadges();
  }

  document.querySelector(".admin-sidebar-nav")?.addEventListener("click", (e) => {
    const toggle = e.target.closest(".admin-nav-toggle");
    if (!toggle) return;
    const targetGrp = toggle.closest(".admin-nav-group--acc");
    const willOpen = toggle.getAttribute("aria-expanded") !== "true";
    document.querySelectorAll(".admin-nav-group--acc").forEach((grp) => {
      setNavGroupOpen(grp, willOpen && grp === targetGrp);
    });
    syncGroupBadges();
  });

  // Auto-sync rolled-up counts whenever child badges change in CRM / PP / HR / Orders
  const navRoot = document.querySelector(".admin-sidebar-nav");
  if (navRoot && typeof MutationObserver !== "undefined") {
    let scheduled = false;
    new MutationObserver((records) => {
      if (scheduled) return;
      if (!records.some((r) => !r.target.classList?.contains?.("admin-nav-group-count"))) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        syncGroupBadges();
      });
    }).observe(navRoot, { attributes: true, attributeFilter: ["hidden"], childList: true, characterData: true, subtree: true });
  }

  function syncTopbarBadge() {
    const badge = $("#topbar-badge");
    if (!badge) return;
    if (activeView === "offers") {
      const live = isOfferLive(cmsCache.offer);
      badge.hidden = false;
      badge.textContent = live ? "Live" : "Hidden";
      badge.className = `admin-badge${live ? " is-shown" : ""}`;
    } else {
      badge.hidden = true;
    }
  }

  function canAccessView(key) {
    const meta = VIEW_META[key];
    if (!meta) return false;
    if (meta.access === "all") return true;
    if (currentRole === "owner") return true;
    if (currentRole === "cashier") return meta.ownerOnly === false;
    if (currentRole === "production_staff") return meta.access === "prod";
    if (currentRole === "manager") {
      if (meta.access === "prod" || meta.access === "mgr") return true;
      if (meta.access === "costs") return currentCanViewCosts;
      return false;
    }
    return false;
  }

  function defaultViewForRole() {
    if (currentRole === "owner") return "overview";
    if (currentRole === "manager" || currentRole === "production_staff") return "production";
    return "pos";
  }

  function navigate(viewId, updateHash = true, preserveMsg = false) {
    const alias = viewId === "staff" ? "employees" : viewId;
    let key = VIEW_META[alias] ? alias : defaultViewForRole();
    if (!canAccessView(key)) {
      key = defaultViewForRole();
    }
    activeView = key;

    if (!preserveMsg) {
      say("");
      sayCms("");
    } else {
      sayCms("");
    }

    document.querySelectorAll(".admin-view").forEach((sec) => {
      sec.hidden = sec.dataset.view !== key;
    });

    document.querySelectorAll("[data-nav]").forEach((link) => {
      if (link.dataset.nav === key) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    openGroupForView(key);

    const meta = VIEW_META[key];
    const titleEl = $("#topbar-title");
    const subEl = $("#topbar-sub");
    const actionBtn = $("#topbar-action");
    if (titleEl) {
      titleEl.textContent = key === "add-product" && field($("#pf"), "id")?.value ? "Edit Design" : meta.title;
    }
    if (subEl) subEl.textContent = meta.sub;
    if (actionBtn) {
      if (meta.cta && meta.go) {
        actionBtn.hidden = false;
        actionBtn.textContent = meta.cta;
        actionBtn.dataset.go = meta.go;
      } else {
        actionBtn.hidden = true;
      }
    }

    if (key === "overview" && demoMode && !preserveMsg && !msgEl?.textContent) {
      say("Dynamic local test mode — zero static placeholder rows. All storefront orders and admin edits sync live in this browser.");
    }

    const dateBar = $("#dash-date-bar");
    if (dateBar) dateBar.hidden = !(key === "overview" && currentRole === "owner");

    syncTopbarBadge();
    setSidebar(false);

    if ((updateHash || key !== alias) && window.location.hash !== `#${key}`) {
      history.replaceState(null, "", `#${key}`);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  document.addEventListener("click", (e) => {
    const navLink = e.target.closest("[data-nav]");
    if (navLink) {
      e.preventDefault();
      navigate(navLink.dataset.nav);
      return;
    }
    const goBtn = e.target.closest("[data-go]");
    if (goBtn) {
      if (goBtn.dataset.go === "add-product" && activeView !== "add-product") {
        $("#pf")?.reset();
      }
      if (goBtn.dataset.go === "tailoring" && "tlJump" in goBtn.dataset) {
        tailoringApi?.setStageFilter?.(goBtn.dataset.tlJump || "");
      }
      navigate(goBtn.dataset.go);
    }
  });

  window.addEventListener("hashchange", () => {
    const hashKey = window.location.hash.replace(/^#/, "");
    if (VIEW_META[hashKey] && !$("#panel").hidden) {
      navigate(hashKey, false);
    }
  });

  // --- CMS Tile Form Builders ---
  function renderTileBoxes(containerId, prefix, defs) {
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = defs
      .map(
        (d) => `
        <div class="admin-tile-box">
          <h3>${esc(d.label)}</h3>
          <div class="field">
            <label for="${prefix}-${d.key}-title-en">Title (EN)</label>
            <input id="${prefix}-${d.key}-title-en" name="${d.key}__title_en" placeholder="English title">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-title-ar">Title (AR)</label>
            <input id="${prefix}-${d.key}-title-ar" name="${d.key}__title_ar" dir="rtl" placeholder="العنوان بالعربية">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-sub-en">Subtitle (EN)</label>
            <input id="${prefix}-${d.key}-sub-en" name="${d.key}__sub_en" placeholder="Short subtitle">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-sub-ar">Subtitle (AR)</label>
            <input id="${prefix}-${d.key}-sub-ar" name="${d.key}__sub_ar" dir="rtl" placeholder="وصف مختصر">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-cta-en">CTA label (EN)</label>
            <input id="${prefix}-${d.key}-cta-en" name="${d.key}__cta_en" placeholder="Explore">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-cta-ar">CTA label (AR)</label>
            <input id="${prefix}-${d.key}-cta-ar" name="${d.key}__cta_ar" dir="rtl" placeholder="استكشفي">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-cat">Filter category (optional)</label>
            <select id="${prefix}-${d.key}-cat" name="${d.key}__category" data-cat-select="optional">
              <option value="">None — show all</option>
            </select>
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-href">Link URL (default #new-arrivals)</label>
            <input id="${prefix}-${d.key}-href" name="${d.key}__href" placeholder="#new-arrivals">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-mob-img-url">Mobile image URL (optional)</label>
            <input id="${prefix}-${d.key}-mob-img-url" name="${d.key}__image_mobile_url" placeholder="https://... or upload below">
            <small class="cms-hint">Portrait 3:4 or 4:5 (auto-compressed to 1080px WebP).</small>
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-mob-img-file">Upload mobile image (optional)</label>
            <input id="${prefix}-${d.key}-mob-img-file" name="${d.key}__image_mobile_file" type="file" accept="image/*">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-img-url">Desktop image URL (optional)</label>
            <input id="${prefix}-${d.key}-img-url" name="${d.key}__image_url" placeholder="https://... or upload below">
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-img-file">Upload desktop image (optional)</label>
            <input id="${prefix}-${d.key}-img-file" name="${d.key}__image_file" type="file" accept="image/*">
          </div>
          <div class="cms-media-previews" data-tile-preview="${prefix}-${d.key}"></div>
          <div class="cms-reset-row">
            <button type="button" class="btn-outline" data-tile-clear="${prefix}:${d.key}" style="min-height:30px;padding:0.2rem 0.7rem;font-size:0.7rem">Clear images</button>
          </div>
          <div class="field">
            <label for="${prefix}-${d.key}-alt-en">Image alt text (EN / AR)</label>
            <input id="${prefix}-${d.key}-alt-en" name="${d.key}__image_alt_en" placeholder="Describe image (EN)">
            <input name="${d.key}__image_alt_ar" dir="rtl" placeholder="وصف الصورة (AR)" style="margin-top:0.35rem">
          </div>
        </div>`
      )
      .join("");
  }

  renderTileBoxes("#cms-editorial-grid", "ed", EDITORIAL_KEYS);
  renderTileBoxes("#cms-collections-grid", "col", COLLECTION_KEYS);

  function normalizeCategoryList(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw
      .filter((item) => item && String(item.value || "").trim())
      .map((item) => {
        const value = String(item.value).trim();
        const labelEn = String(item.label_en || value).trim();
        const labelAr = String(item.label_ar || "").trim();
        return { value, label_en: labelEn, label_ar: labelAr };
      })
      .filter((item) => {
        const key = item.value.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function categoryOptionLabel(cat) {
    return cat.label_ar ? `${cat.label_en} (${cat.label_ar})` : cat.label_en;
  }

  function syncCategorySelect(selectEl, currentValue = null) {
    if (!selectEl) return;
    const isRequired = selectEl.dataset.catSelect === "required";
    const desired = currentValue !== null ? String(currentValue || "") : String(selectEl.value || "");

    const placeholder = isRequired
      ? categories.length
        ? `<option value="">Select a category…</option>`
        : `<option value="">Add a category first (Categories page)</option>`
      : `<option value="">None — use link / show all</option>`;

    const opts = categories.map(
      (c) => `<option value="${esc(c.value)}">${esc(categoryOptionLabel(c))}</option>`
    );

    if (desired && !categories.some((c) => c.value === desired)) {
      opts.push(`<option value="${esc(desired)}">${esc(desired)}</option>`);
    }

    selectEl.innerHTML = placeholder + opts.join("");
    selectEl.value = desired;
  }

  function syncAllCategorySelects() {
    document.querySelectorAll("[data-cat-select]").forEach((sel) => {
      syncCategorySelect(sel);
    });
  }

  function renderCategoriesUI() {
    // 1. Live storefront tab preview chips
    const previewEl = $("#tabs-preview");
    if (previewEl) {
      const chips = [`<span class="admin-tab-chip">All</span>`].concat(
        categories.map(
          (c) =>
            `<span class="admin-tab-chip">${esc(c.label_en)}${c.label_ar ? ` · ${esc(c.label_ar)}` : ""}</span>`
        )
      );
      previewEl.innerHTML = chips.join("");
    }

    // 2. Saved categories table
    const tableEl = $("#cats-table");
    if (tableEl) {
      if (!categories.length) {
        tableEl.innerHTML = `<tbody><tr><td class="admin-empty">No saved categories yet. Use the form above and click "+ Add category".</td></tr></tbody>`;
      } else {
        tableEl.innerHTML =
          `<thead><tr><th>Key</th><th>English</th><th>Arabic</th><th>Dresses</th><th>Actions</th></tr></thead><tbody>` +
          categories
            .map((c, idx) => {
              const count = prods.filter(
                (p) => String(p.category || "").toLowerCase() === c.value.toLowerCase()
              ).length;
              return `<tr>
                <td><code>${esc(c.value)}</code></td>
                <td><strong>${esc(c.label_en)}</strong></td>
                <td dir="rtl">${c.label_ar ? esc(c.label_ar) : "—"}</td>
                <td>${count}</td>
                <td><div class="admin-row-actions">
                  <button type="button" class="btn-outline" data-cat-edit="${idx}">Edit</button>
                  <button type="button" class="btn-outline" data-cat-del="${idx}">Delete</button>
                </div></td>
              </tr>`;
            })
            .join("") +
          `</tbody>`;
      }
    }

    syncAllCategorySelects();
  }

  async function uploadImage(file, folder = "", opts = {}) {
    const out = await compressToWebP(file, {
      maxSide: demoMode ? 1200 : (opts.maxSide || 1400),
      quality: demoMode ? 0.74 : (opts.quality || 0.8),
      maxBytes: demoMode ? 220 * 1024 : 0,
    });
    if (demoMode) return out.dataUrl;
    const prefix = folder ? `${folder}/` : "";
    const path = `${prefix}${crypto.randomUUID()}.${out.ext}`;
    const { error } = await db.storage.from("products").upload(path, out.file, { contentType: out.file.type });
    if (error) throw error;
    return db.storage.from("products").getPublicUrl(path).data.publicUrl;
  }

  // --- Mobile-first Live Previews for Hero, Offer, Editorial & Collections ---
  let heroPreviewVp = "mobile";
  let heroPreviewLang = "en";
  const cmsObjectUrls = new Map();

  function getPreviewSrc(key, fileInput, urlInput) {
    const file = fileInput?.files?.[0];
    if (file) {
      const prev = cmsObjectUrls.get(key);
      if (prev && prev.file === file) return prev.url;
      if (prev) URL.revokeObjectURL(prev.url);
      const url = URL.createObjectURL(file);
      cmsObjectUrls.set(key, { file, url });
      return url;
    }
    const prev = cmsObjectUrls.get(key);
    if (prev) {
      URL.revokeObjectURL(prev.url);
      cmsObjectUrls.delete(key);
    }
    return (urlInput?.value || "").trim();
  }

  function renderDualThumbPreview(container, desktopSrc, mobileSrc) {
    if (!container) return;
    const deskHtml = desktopSrc
      ? `<img class="cms-media-thumb" src="${esc(desktopSrc)}" alt="Desktop preview">`
      : `<div class="cms-media-thumb cms-media-thumb-empty">Default</div>`;
    const mobHtml = mobileSrc
      ? `<img class="cms-media-thumb cms-media-thumb--mobile" src="${esc(mobileSrc)}" alt="Mobile preview">`
      : `<div class="cms-media-thumb cms-media-thumb--mobile cms-media-thumb-empty">${desktopSrc ? "Uses desktop" : "Default"}</div>`;
    container.innerHTML =
      `<div class="cms-media-thumb-card"><span class="cms-media-thumb-label">Mobile</span>${mobHtml}</div>` +
      `<div class="cms-media-thumb-card"><span class="cms-media-thumb-label">Desktop</span>${deskHtml}</div>`;
  }

  function updateHeroPreview() {
    const form = $("#cms-hero");
    const stage = $("#hr-preview-stage");
    const img = $("#hr-preview-img");
    if (!form || !stage || !img) return;
    const isDesk = heroPreviewVp === "desktop";
    const isAr = heroPreviewLang === "ar";
    stage.classList.toggle("is-desktop", isDesk);
    stage.classList.toggle("is-ar", isAr);
    stage.setAttribute("dir", isAr ? "rtl" : "ltr");

    const desktopSrc = getPreviewSrc("hero-desk", field(form, "image_file"), field(form, "image_url"));
    const mobileSrc = getPreviewSrc("hero-mob", field(form, "image_mobile_file"), field(form, "image_mobile_url"));
    const usesCustom = Boolean(desktopSrc || mobileSrc);
    const chosen = isDesk
      ? (desktopSrc || mobileSrc || "/img/hero-desktop.webp")
      : (mobileSrc || desktopSrc || "/img/hero-mobile.webp");
    img.src = chosen;
    const pos = isDesk
      ? (field(form, "image_position_desktop")?.value || "74% 16%")
      : (field(form, "image_position_mobile")?.value || "center 8%");
    img.style.objectPosition = pos;
    const shouldFlip = usesCustom ? Boolean(field(form, "flip_ar")?.checked) : true;
    img.dataset.flipAr = shouldFlip ? "true" : "false";

    const eyeDef = isAr ? "تشكيلة جاهزة جديدة" : "New Ready-Made Collection";
    const headDef = isAr ? "أناقة.\nحرفة.\nجاهزية." : "Elegance.\nCraft.\nReady.";
    const subDef = isAr
      ? "أثواب وفساتين نسائية جاهزة تُنفّذ داخل الدار في العزيزية، قطر."
      : "Ready-made women's thobes and dresses crafted in-house in Al Aziziya, Qatar.";
    const ctaDef = isAr ? "تسوقي التشكيلة" : "Shop collection";

    const setTxt = (id, fieldName, fallback) => {
      const el = $(id);
      if (el) el.textContent = (field(form, fieldName)?.value || "").trim() || fallback;
    };
    setTxt("#hr-preview-eyebrow", isAr ? "eyebrow_ar" : "eyebrow_en", eyeDef);
    setTxt("#hr-preview-title", isAr ? "heading_ar" : "heading_en", headDef);
    setTxt("#hr-preview-sub", isAr ? "sub_ar" : "sub_en", subDef);
    setTxt("#hr-preview-cta", isAr ? "cta_ar" : "cta_en", ctaDef);
  }

  function updateOfferPreview() {
    const form = $("#cms-offer");
    const box = $("#of-preview-row");
    if (!form || !box) return;
    const desktopSrc = getPreviewSrc("offer-desk", field(form, "image_file"), field(form, "image_url"));
    const mobileSrc = getPreviewSrc("offer-mob", field(form, "image_mobile_file"), field(form, "image_mobile_url"));
    renderDualThumbPreview(box, desktopSrc, mobileSrc);
  }

  function updateTilePreview(form, prefix, key) {
    if (!form) return;
    const box = document.querySelector(`[data-tile-preview="${prefix}-${key}"]`);
    if (!box) return;
    const desktopSrc = getPreviewSrc(`${prefix}-${key}-desk`, field(form, `${key}__image_file`), field(form, `${key}__image_url`));
    const mobileSrc = getPreviewSrc(`${prefix}-${key}-mob`, field(form, `${key}__image_mobile_file`), field(form, `${key}__image_mobile_url`));
    renderDualThumbPreview(box, desktopSrc, mobileSrc);
  }

  function updateAllCmsPreviews() {
    updateHeroPreview();
    updateOfferPreview();
    const edForm = $("#cms-editorial");
    EDITORIAL_KEYS.forEach(({ key }) => updateTilePreview(edForm, "ed", key));
    const colForm = $("#cms-collections");
    COLLECTION_KEYS.forEach(({ key }) => updateTilePreview(colForm, "col", key));
  }

  function setFormValue(form, name, val) {
    const el = field(form, name);
    if (!el) return;
    if (el.type === "checkbox") el.checked = Boolean(val);
    else el.value = val ?? "";
  }

  function hydrateCmsForms(rows) {
    const map = Object.fromEntries((rows || []).map((r) => [r.key, r.data || {}]));
    cmsCache = map;

    const ofForm = $("#cms-offer");
    const offer = map.offer || {};
    setFormValue(ofForm, "active", offer.active === true);
    ["title_en", "title_ar", "sub_en", "sub_ar", "cta_en", "cta_ar", "cta_href", "image_url", "image_mobile_url", "image_alt_en", "image_alt_ar"].forEach((k) => {
      setFormValue(ofForm, k, offer[k] ?? (k === "cta_href" ? "#new-arrivals" : ""));
    });

    const hrForm = $("#cms-hero");
    const hero = map.hero || {};
    ["eyebrow_en", "eyebrow_ar", "heading_en", "heading_ar", "sub_en", "sub_ar", "cta_en", "cta_ar", "cta_href", "image_url", "image_mobile_url", "image_alt_en", "image_alt_ar"].forEach((k) => {
      setFormValue(hrForm, k, hero[k] ?? (k === "cta_href" ? "#new-arrivals" : ""));
    });
    setFormValue(hrForm, "image_position_mobile", hero.image_position_mobile || "center 8%");
    setFormValue(hrForm, "image_position_desktop", hero.image_position_desktop || "74% 16%");
    setFormValue(hrForm, "flip_ar", hero.flip_ar === true);

    categories = normalizeCategoryList(map.tabs?.items);
    renderCategoriesUI();
    syncCategorySelect(field(ofForm, "category"), offer.category ?? "");
    syncCategorySelect(field(hrForm, "cta_category"), hero.cta_category ?? "");

    const edForm = $("#cms-editorial");
    const ed = map.editorial || {};
    EDITORIAL_KEYS.forEach(({ key }) => {
      const tile = ed[key] || {};
      ["title_en", "title_ar", "sub_en", "sub_ar", "cta_en", "cta_ar", "href", "image_url", "image_mobile_url", "image_alt_en", "image_alt_ar"].forEach((k) => {
        setFormValue(edForm, `${key}__${k}`, tile[k] ?? "");
      });
      syncCategorySelect(field(edForm, `${key}__category`), tile.category ?? "");
    });

    const colForm = $("#cms-collections");
    const col = map.collections || {};
    setFormValue(colForm, "heading_en", col.heading_en ?? "");
    setFormValue(colForm, "heading_ar", col.heading_ar ?? "");
    const tiles = Array.isArray(col.tiles) ? col.tiles : [];
    COLLECTION_KEYS.forEach(({ key }, i) => {
      const tile = tiles[i] || {};
      ["title_en", "title_ar", "sub_en", "sub_ar", "cta_en", "cta_ar", "href", "image_url", "image_mobile_url", "image_alt_en", "image_alt_ar"].forEach((k) => {
        setFormValue(colForm, `${key}__${k}`, tile[k] ?? "");
      });
      syncCategorySelect(field(colForm, `${key}__category`), tile.category ?? "");
    });

    updateAllCmsPreviews();
    syncStorefrontSummary();
    syncTopbarBadge();
  }

  function syncStorefrontSummary() {
    const shownCount = prods.filter((p) => p.active).length;
    const hiddenCount = prods.filter((p) => !p.active).length;
    const tabsList = Array.isArray(cmsCache.tabs?.items) ? cmsCache.tabs.items : [];
    const offerLive = isOfferLive(cmsCache.offer);

    if ($("#sum-shown")) $("#sum-shown").textContent = String(shownCount);
    if ($("#sum-hidden")) $("#sum-hidden").textContent = String(hiddenCount);
    if ($("#sum-tabs")) $("#sum-tabs").textContent = tabsList.length ? `${tabsList.length} custom` : "Default";
    const sumOffer = $("#sum-offer");
    if (sumOffer) {
      sumOffer.textContent = offerLive ? "Live" : "Hidden";
      sumOffer.className = `admin-badge${offerLive ? " is-shown" : ""}`;
    }
  }

  async function saveCmsKey(key, data, btn, okText) {
    if (btn) btn.disabled = true;
    try {
      if (demoMode) {
        const all = readDemo(DEMO_KEYS.siteContent, {});
        all[key] = data;
        writeDemo(DEMO_KEYS.siteContent, all);
        cmsCache[key] = data;
        syncStorefrontSummary();
        syncTopbarBadge();
        sayCms(`${okText} (Saved dynamically — open storefront tabs update live.)`);
        return;
      }
      const { error } = await db
        .from("site_content")
        .upsert({ key, data, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) {
        sayCms(error.message, true);
        return;
      }
      cmsCache[key] = data;
      syncStorefrontSummary();
      syncTopbarBadge();
      sayCms(okText);
    } catch (err) {
      sayCms(err?.message || "Could not save storefront content.", true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // --- Tables & Metrics Rendering ---
  function orderRowHtml(r) {
    const sizeQty = [
      r.size ? `Size: ${esc(r.size)}` : "",
      r.quantity ? `Qty: ${esc(r.quantity)}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const statusOptions = states.includes(r.status) ? states : [r.status, ...states];
    return `<tr>
      <td>${new Date(r.created_at).toLocaleDateString()}</td>
      <td><strong>${esc(r.name)}</strong><br><span dir="ltr">${esc(r.phone)}</span></td>
      <td><strong>${esc(r.product)}</strong>${sizeQty ? `<br>${sizeQty}` : ""}${r.notes ? `<br><em>${esc(r.notes)}</em>` : ""}</td>
      <td><select aria-label="Order status for ${esc(r.name)}" data-order="${esc(r.id)}">${statusOptions
        .map((s) => `<option value="${esc(s)}" ${s === r.status ? "selected" : ""}>${esc(s)}</option>`)
        .join("")}</select></td>
    </tr>`;
  }

  function renderOrdersTable() {
    const q = orderSearch.toLowerCase();
    const filtered = allOrders.filter((r) => {
      if (orderStatusFilter && r.status !== orderStatusFilter) return false;
      if (q) {
        const hay = `${r.name || ""} ${r.phone || ""} ${r.product || ""} ${r.notes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const el = $("#orders");
    if (!el) return;
    if (!filtered.length) {
      el.innerHTML = `<tbody><tr><td class="admin-empty">${allOrders.length ? "No orders match this filter." : "No orders yet."}</td></tr></tbody>`;
      return;
    }
    el.innerHTML =
      `<thead><tr><th>Date</th><th>Customer</th><th>Dress, size &amp; qty</th><th>Status</th></tr></thead><tbody>` +
      filtered.map(orderRowHtml).join("") +
      `</tbody>`;
  }

  function renderRecentOrders() {
    const el = $("#recent-orders");
    if (!el) return;
    const recent = allOrders.slice(0, 5);
    if (!recent.length) {
      el.innerHTML = `<tbody><tr><td class="admin-empty">No orders yet. Orders placed on the storefront will appear here.</td></tr></tbody>`;
      return;
    }
    el.innerHTML =
      `<thead><tr><th>Date</th><th>Customer</th><th>Dress, size &amp; qty</th><th>Status</th></tr></thead><tbody>` +
      recent.map(orderRowHtml).join("") +
      `</tbody>`;
  }

  function renderProductsTable() {
    const q = prodSearch.toLowerCase();
    const filtered = prods
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => {
        if (prodFilter === "shown" && !r.active) return false;
        if (prodFilter === "hidden" && r.active) return false;
        if (prodFilter === "sold_out" && !r.sold_out) return false;
        if (prodFilter === "new_arrival" && !r.is_new_arrival) return false;
        if (q) {
          const hay = `${r.name || ""} ${r.category || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    const el = $("#prods");
    if (!el) return;
    if (!filtered.length) {
      el.innerHTML = `<tbody><tr><td class="admin-empty">${prods.length ? "No dresses match this filter." : "No dresses added yet. Click \"+ Add dress\" to create your first listing."}</td></tr></tbody>`;
      return;
    }
    el.innerHTML =
      `<thead><tr><th>Photo</th><th>Name</th><th>Category</th><th>Sizes</th><th>Price</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      filtered
        .map(({ r, i }) => {
          const sizesList = Array.isArray(r.sizes) && r.sizes.length ? r.sizes.map(esc).join(", ") : "—";
          const badges = [
            `<span class="admin-badge ${r.active ? "is-shown" : ""}">${r.active ? "Shown" : "Hidden"}</span>`,
            r.is_new_arrival ? `<span class="admin-badge is-shown">New</span>` : "",
            r.sold_out ? `<span class="admin-badge is-sold-out">Sold out</span>` : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `<tr>
            <td>${r.image_url ? `<img class="admin-thumb" src="${esc(r.image_url)}" alt="${esc(r.name)}">` : `<div class="admin-thumb" aria-hidden="true"></div>`}</td>
            <td><strong>${esc(r.name)}</strong></td>
            <td>${esc(r.category)}</td>
            <td>${sizesList}</td>
            <td dir="ltr">${r.price !== null && r.price !== undefined && r.price !== "" ? `QAR ${esc(r.price)}` : "Ask for price"}</td>
            <td>${badges}</td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-edit="${i}">Edit</button>
              <button type="button" class="btn-outline" data-new-arrival="${i}">${r.is_new_arrival ? "Remove new" : "Mark new"}</button>
              <button type="button" class="btn-outline" data-sold="${i}">${r.sold_out ? "Mark available" : "Mark sold out"}</button>
              <button type="button" class="btn-outline" data-del="${esc(r.id)}">Delete</button>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function renderTables(orders, productsList) {
    allOrders = orders;
    prods = productsList;

    const activeCount = allOrders.filter((r) => !["delivered", "cancelled"].includes(r.status)).length;
    if ($("#stat-orders")) $("#stat-orders").textContent = String(allOrders.length);
    if ($("#stat-open")) $("#stat-open").textContent = String(activeCount);
    if ($("#stat-prods")) $("#stat-prods").textContent = String(prods.length);
    if ($("#stat-sold-out")) $("#stat-sold-out").textContent = String(prods.filter((r) => r.sold_out).length);

    const navBadge = $("#nav-orders-count");
    if (navBadge) {
      navBadge.textContent = String(activeCount);
      navBadge.hidden = activeCount === 0;
    }

    syncStorefrontSummary();
    renderCategoriesUI();
    renderRecentOrders();
    renderOrdersTable();
    renderProductsTable();
  }

  // Filters & search bindings
  $("#order-filters")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-order-status]");
    if (!btn) return;
    orderStatusFilter = btn.dataset.orderStatus || "";
    $("#order-filters").querySelectorAll("[data-order-status]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b === btn));
    });
    renderOrdersTable();
  });

  $("#order-search")?.addEventListener("input", (e) => {
    orderSearch = e.target.value.trim();
    renderOrdersTable();
  });

  $("#product-filters")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-prod-filter]");
    if (!btn) return;
    prodFilter = btn.dataset.prodFilter || "";
    $("#product-filters").querySelectorAll("[data-prod-filter]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b === btn));
    });
    renderProductsTable();
  });

  $("#product-search")?.addEventListener("input", (e) => {
    prodSearch = e.target.value.trim();
    renderProductsTable();
  });

  // --- Panel Entry (Real Supabase or Dynamic Local Test Mode) ---
  function applyRoleVisibility() {
    const isOwner = currentRole === "owner";
    const isMgrOrOwner = isOwner || currentRole === "manager";
    const isPosStaff = isOwner || currentRole === "cashier";
    const isProdStaff = isOwner || currentRole === "manager" || currentRole === "production_staff";
    const isWorkshopStaff = isPosStaff || isProdStaff;
    const canReports = isOwner || currentRole === "cashier" || currentRole === "manager";
    const canCosts = isOwner || (currentRole === "manager" && currentCanViewCosts);
    document.querySelectorAll("[data-owner-only]").forEach((el) => {
      el.hidden = !isOwner;
    });
    document.querySelectorAll("[data-mgr-only]").forEach((el) => {
      el.hidden = !isMgrOrOwner;
    });
    document.querySelectorAll("[data-pos-only]").forEach((el) => {
      el.hidden = !isPosStaff;
    });
    document.querySelectorAll("[data-prod-only]").forEach((el) => {
      el.hidden = !isProdStaff;
    });
    document.querySelectorAll("[data-workshop-only]").forEach((el) => {
      el.hidden = !isWorkshopStaff;
    });
    document.querySelectorAll("[data-reports-only]").forEach((el) => {
      el.hidden = !canReports;
    });
    document.querySelectorAll("[data-cost-only]").forEach((el) => {
      el.hidden = !canCosts;
    });
  }

  function enterWorkspace(isDemo, role = "owner", canViewCosts = role === "owner", userId = "") {
    currentRole = ["owner", "manager", "cashier", "production_staff"].includes(role) ? role : "cashier";
    currentCanViewCosts = currentRole === "owner" ? true : currentRole === "manager" ? Boolean(canViewCosts) : false;
    currentUserId =
      userId ||
      (currentRole === "owner"
        ? "demo-owner"
        : currentRole === "manager"
        ? currentCanViewCosts
          ? "demo-manager-costs"
          : "demo-manager-ops"
        : currentRole === "production_staff"
        ? "demo-prod"
        : "demo-cashier");
    const authBoot = $("#auth-boot");
    if (authBoot) authBoot.hidden = true;
    $("#login-shell").hidden = true;
    $("#panel").hidden = false;
    const modePill = $("#mode-pill");
    const clearBtn = $("#clear-demo");
    if (modePill) {
      modePill.hidden = !isDemo;
      modePill.textContent = isDemo
        ? currentRole === "manager"
          ? `Test manager (${currentCanViewCosts ? "costs" : "no costs"})`
          : currentRole === "production_staff"
          ? "Test production"
          : `Test ${currentRole}`
        : "";
    }
    if (clearBtn) clearBtn.hidden = !isDemo || currentRole !== "owner";
    applyRoleVisibility();

    if (!posApi && window.POS_UI) {
      posApi = window.POS_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        getProducts: () => prods,
        say,
        navigate,
        refreshStore: () => (demoMode ? loadDemo(currentRole, currentCanViewCosts, currentUserId) : load()),
      });
    }

    if (!crmApi && window.CRM_UI) {
      crmApi = window.CRM_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        say,
        openMeasurements: (customer) => appointmentsApi?.openMeasurementsModal?.(customer),
      });
    }

    if (!ppApi && window.PP_UI) {
      ppApi = window.PP_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        canViewCosts: () => currentCanViewCosts,
        say,
        refreshStore: () => (demoMode ? loadDemo(currentRole, currentCanViewCosts, currentUserId) : load()),
      });
    }

    if (!hrApi && window.HR_UI) {
      hrApi = window.HR_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        getUserId: () => currentUserId,
        say,
      });
    }

    if (!empApi && window.EMP_UI) {
      empApi = window.EMP_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        getUserId: () => currentUserId,
        say,
        disableStaffLogin: (args) => hrApi?.store?.disableEmployee?.(args),
        refreshHr: () => hrApi?.refresh?.(),
      });
    }

    if (!catOffersApi && window.CAT_OFFERS_UI && !isDemo) {
      catOffersApi = window.CAT_OFFERS_UI.init({
        getRole: () => currentRole,
        getProducts: () => prods,
        say,
        reloadStore: () => load(),
      });
    }

    if (!fabricsApi && window.FABRICS_UI && !isDemo) {
      fabricsApi = window.FABRICS_UI.init({
        getRole: () => currentRole,
        say,
      });
    }

    if (!reviewsApi && window.REVIEWS_UI && !isDemo) {
      reviewsApi = window.REVIEWS_UI.init({
        getRole: () => currentRole,
        getProducts: () => prods,
        say,
      });
    }

    if (!appointmentsApi && window.APPOINTMENTS_UI && !isDemo) {
      appointmentsApi = window.APPOINTMENTS_UI.init({
        getRole: () => currentRole,
        say,
      });
    }

    if (!tailoringApi && window.TAILORING_UI && !isDemo) {
      tailoringApi = window.TAILORING_UI.init({
        getRole: () => currentRole,
        say,
        openPayments: (job) => tailoringPayApi?.openModal?.(job),
      });
    }

    if (!tailoringPayApi && window.TAILORING_PAYMENTS && !isDemo) {
      tailoringPayApi = window.TAILORING_PAYMENTS.init({
        getRole: () => currentRole,
        say,
        getTailoringState: () => tailoringApi?.getState?.(),
        refreshTailoring: () => tailoringApi?.refresh?.(),
      });
    }

    if (!reportsApi && window.REPORTS_UI && !isDemo) {
      reportsApi = window.REPORTS_UI.init({
        getRole: () => currentRole,
        say,
      });
    }

    if (!onlineOrdersApi && window.ONLINE_ORDERS_UI && !isDemo) {
      onlineOrdersApi = window.ONLINE_ORDERS_UI.init({
        getRole: () => currentRole,
        say,
      });
    }

    if (!dashApi && window.DASHBOARD_UI) {
      dashApi = window.DASHBOARD_UI.init({
        isDemo: () => demoMode,
        getRole: () => currentRole,
        say,
        navigate,
      });
    }

    const avatarMap = { owner: "OW", manager: "MG", cashier: "CS", production_staff: "PS" };
    const roleTextMap = { owner: "Owner", manager: currentCanViewCosts ? "Manager (Costs)" : "Manager", cashier: "Cashier", production_staff: "Production Staff" };
    if ($("#topbar-avatar")) $("#topbar-avatar").textContent = avatarMap[currentRole] || "ST";
    if ($("#topbar-user-role")) $("#topbar-user-role").textContent = roleTextMap[currentRole] || currentRole;
    if ($("#topbar-user-name")) $("#topbar-user-name").textContent = isDemo ? `Test ${roleTextMap[currentRole] || currentRole}` : "Thobe Al-Meeza";

    const initialHash = window.location.hash.replace(/^#/, "");
    const fallback = defaultViewForRole();
    navigate(VIEW_META[initialHash] || initialHash === "staff" ? initialHash : fallback, false);
  }

  function loadDemo(role = currentRole, canViewCosts = currentCanViewCosts, userId = "") {
    demoMode = true;
    enterWorkspace(true, role, role === "owner" ? true : role === "manager" ? Boolean(canViewCosts) : false, userId);

    const orders = readDemo(DEMO_KEYS.orders, []);
    const productsList = readDemo(DEMO_KEYS.products, []);
    const cmsMap = readDemo(DEMO_KEYS.siteContent, {});
    const cmsRows = Object.entries(cmsMap).map(([key, data]) => ({ key, data }));

    hydrateCmsForms(cmsRows);
    sayCms("");
    renderTables(orders, productsList);
    posApi?.refresh();
    crmApi?.refresh();
    ppApi?.refresh();
    hrApi?.refresh();
    if (currentRole === "owner") empApi?.refresh?.();
    else empApi?.clearSensitiveMemory?.();
    dashApi?.refresh();
  }

  window.addEventListener("storage", (e) => {
    if (!demoMode) return;
    if (
      Object.values(DEMO_KEYS).includes(e.key) ||
      (window.POS_STORE && Object.values(window.POS_STORE.KEYS).includes(e.key)) ||
      (window.CRM_STORE && Object.values(window.CRM_STORE.KEYS).includes(e.key)) ||
      (window.PP_STORE && Object.values(window.PP_STORE.KEYS).includes(e.key)) ||
      (window.HR_STORE && Object.values(window.HR_STORE.KEYS).includes(e.key))
    ) {
      const orders = readDemo(DEMO_KEYS.orders, []);
      const productsList = readDemo(DEMO_KEYS.products, []);
      const cmsMap = readDemo(DEMO_KEYS.siteContent, {});
      hydrateCmsForms(Object.entries(cmsMap).map(([key, data]) => ({ key, data })));
      renderTables(orders, productsList);
      posApi?.refresh();
      crmApi?.refresh();
      ppApi?.refresh();
      hrApi?.refresh();
      dashApi?.refresh();
    }
  });

  $("#clear-demo")?.addEventListener("click", (e) => {
    if (!demoMode) return;
    const btn = e.currentTarget;
    if (btn.textContent === "Clear local data") {
      btn.textContent = "Confirm clear";
      return;
    }
    Object.values(DEMO_KEYS).forEach((k) => window.localStorage.removeItem(k));
    if (window.POS_STORE) Object.values(window.POS_STORE.KEYS).forEach((k) => window.localStorage.removeItem(k));
    if (window.CRM_STORE) Object.values(window.CRM_STORE.KEYS).forEach((k) => window.localStorage.removeItem(k));
    if (window.PP_STORE) Object.values(window.PP_STORE.KEYS).forEach((k) => window.localStorage.removeItem(k));
    if (window.HR_STORE) Object.values(window.HR_STORE.KEYS).forEach((k) => window.localStorage.removeItem(k));
    btn.textContent = "Clear local data";
    say("All local test data cleared.");
    loadDemo(currentRole, currentCanViewCosts, currentUserId);
  });

  function showLoginScreen() {
    const authBoot = $("#auth-boot");
    if (authBoot) authBoot.hidden = true;
    $("#panel").hidden = true;
    $("#login-shell").hidden = false;
  }

  async function load() {
    if (demoMode) {
      loadDemo(currentRole, currentCanViewCosts, currentUserId);
      return;
    }

    let session = null;
    try {
      const res = await db.auth.getSession();
      session = res?.data?.session || null;
    } catch {
      showLoginScreen();
      return;
    }
    if (!session) {
      showLoginScreen();
      return;
    }

    // Check staff_profiles FIRST so active=false revokes access immediately even if in legacy admins
    let role = null;
    let canViewCosts = false;
    const { data: prof } = await db
      .from("staff_profiles")
      .select("role, can_view_costs, active")
      .eq("user_id", session.user.id)
      .maybeSingle();

    if (prof) {
      if (prof.active === false) {
        await db.auth.signOut();
        showLoginScreen();
        return sayLogin("This employee account has been disabled.", true);
      }
      if (["owner", "manager", "cashier", "production_staff"].includes(prof.role)) {
        role = prof.role;
        canViewCosts = role === "owner" || (role === "manager" && Boolean(prof.can_view_costs));
      }
    } else {
      const { data: ownerOk } = await db.rpc("is_admin");
      if (ownerOk) {
        role = "owner";
        canViewCosts = true;
      }
    }

    if (!role) {
      await db.auth.signOut();
      showLoginScreen();
      return sayLogin("This account does not have active staff access.", true);
    }

    enterWorkspace(false, role, canViewCosts, session.user.id);

    if (role === "cashier") {
      await Promise.all([posApi?.refresh(), hrApi?.refresh(), appointmentsApi?.refresh?.(), tailoringApi?.refresh?.()]);
      return;
    }
    if (role === "production_staff") {
      await Promise.all([ppApi?.refresh(), hrApi?.refresh(), tailoringApi?.refresh?.()]);
      return;
    }
    if (role === "manager") {
      await Promise.all([ppApi?.refresh(), hrApi?.refresh(), appointmentsApi?.refresh?.(), tailoringApi?.refresh?.()]);
      return;
    }

    const [o, p, c] = await Promise.all([
      db.from("orders").select("*").order("created_at", { ascending: false }),
      db.from("products").select("*").order("created_at", { ascending: false }),
      db.from("site_content").select("key, data").then((r) => r, (e) => ({ error: e, data: null })),
    ]);

    if (o.error || p.error) {
      return say("Could not load data. Refresh the page.", true);
    }

    if (c.error) {
      sayCms("Storefront editor requires migration_storefront_cms.sql to be run in Supabase SQL Editor.", true);
    } else {
      sayCms("");
      hydrateCmsForms(c.data || []);
    }

    renderTables(o.data || [], p.data || []);
    await Promise.all([posApi?.refresh(), crmApi?.refresh(), ppApi?.refresh(), hrApi?.refresh(), empApi?.refresh?.(), catOffersApi?.refresh?.(), fabricsApi?.refresh?.(), reviewsApi?.refresh?.(), appointmentsApi?.refresh?.(), tailoringApi?.refresh?.(), reportsApi?.refresh?.(), onlineOrdersApi?.refresh?.(), dashApi?.refresh()]);
    await tailoringPayApi?.syncDailyCashTailoring?.();
  }

  if (!db) {
    showLoginScreen();
    sayLogin("Supabase is not connected in config.js yet. Use a test role below for dynamic local preview.");
    $("#login-btn").disabled = true;
    const testBox = $("#test-admin-box");
    if (testBox) testBox.hidden = false;
  } else {
    load();
  }

  $("#test-admin-btn")?.addEventListener("click", () => {
    if (db) return;
    loadDemo("owner", true, "demo-owner");
  });

  $("#test-manager-costs-btn")?.addEventListener("click", () => {
    if (db) return;
    loadDemo("manager", true, "demo-manager-costs");
  });

  $("#test-manager-ops-btn")?.addEventListener("click", () => {
    if (db) return;
    loadDemo("manager", false, "demo-manager-ops");
  });

  $("#test-cashier-btn")?.addEventListener("click", () => {
    if (db) return;
    loadDemo("cashier", false, "demo-cashier");
  });

  $("#test-prod-btn")?.addEventListener("click", () => {
    if (db) return;
    loadDemo("production_staff", false, "demo-prod");
  });

  $("#login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!db) return;
    const btn = $("#login-btn");
    btn.disabled = true;
    const creds = Object.fromEntries(new FormData(e.target));
    const { error } = await db.auth.signInWithPassword(creds);
    btn.disabled = false;
    if (error) return sayLogin(error.message, true);
    sayLogin("");
    load();
  });

  $("#out")?.addEventListener("click", async () => {
    if (demoMode) {
      location.hash = "";
      location.reload();
      return;
    }
    await db.auth.signOut();
    location.hash = "";
    location.reload();
  });

  // Order status updates (uses atomic stock transition RPC for shared stock!)
  async function handleOrderStatusChange(e) {
    const orderId = e.target.dataset.order;
    if (!orderId) return;
    try {
      if (posApi?.transitionWebOrder) {
        await posApi.transitionWebOrder(orderId, e.target.value);
      } else {
        const { error } = await db.from("orders").update({ status: e.target.value }).eq("id", orderId);
        if (error) throw new Error(error.message);
      }
      say("Order status updated.");
      if (demoMode) loadDemo(currentRole);
      else await load();
    } catch (err) {
      say(err?.message || "Could not update order status.", true);
      if (demoMode) renderTables(readDemo(DEMO_KEYS.orders, []), prods);
      else load();
    }
  }

  $("#orders")?.addEventListener("change", handleOrderStatusChange);
  $("#recent-orders")?.addEventListener("change", handleOrderStatusChange);

  // Product Form & Table Actions
  const pf = $("#pf");
  let galleryObjectUrls = [];

  function parseGalleryTextarea() {
    return String(field(pf, "gallery_urls")?.value || "")
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
  }

  function renderGalleryGrid() {
    const wrap = $("#pf-gallery-preview-wrap");
    const grid = $("#pf-gallery-grid");
    if (!wrap || !grid) return;
    galleryObjectUrls.forEach((u) => URL.revokeObjectURL(u));
    galleryObjectUrls = [];

    const savedUrls = parseGalleryTextarea();
    const pendingFiles = Array.from(field(pf, "gallery_files")?.files || []);
    if (!savedUrls.length && !pendingFiles.length) {
      wrap.hidden = true;
      grid.innerHTML = "";
      return;
    }
    wrap.hidden = false;
    const savedHtml = savedUrls
      .map(
        (u, idx) =>
          `<div style="position:relative;width:82px;border:1px solid var(--line-strong);border-radius:8px;overflow:hidden;background:#f5f5f3">
            <img src="${esc(u)}" alt="" style="width:82px;height:102px;object-fit:cover;display:block">
            <div style="display:flex;justify-content:space-between;padding:2px;background:#fff;border-top:1px solid var(--line)">
              <button type="button" data-gal-move="${idx}" data-dir="-1" ${idx === 0 ? "disabled" : ""} style="border:0;background:transparent;cursor:pointer;font-size:0.7rem" aria-label="Move left">&larr;</button>
              <button type="button" data-gal-del="${idx}" style="border:0;background:transparent;cursor:pointer;font-size:0.78rem;color:#7a2323" aria-label="Remove">&times;</button>
              <button type="button" data-gal-move="${idx}" data-dir="1" ${idx === savedUrls.length - 1 ? "disabled" : ""} style="border:0;background:transparent;cursor:pointer;font-size:0.7rem" aria-label="Move right">&rarr;</button>
            </div>
          </div>`
      )
      .join("");
    const fileHtml = pendingFiles
      .map((f) => {
        const u = URL.createObjectURL(f);
        galleryObjectUrls.push(u);
        return `<div style="position:relative;width:82px;border:1px dashed var(--ink);border-radius:8px;overflow:hidden;background:#f5f5f3">
          <img src="${esc(u)}" alt="" style="width:82px;height:102px;object-fit:cover;display:block">
          <div style="padding:2px 4px;font-size:0.62rem;text-align:center;background:#111110;color:#fff">Pending</div>
        </div>`;
      })
      .join("");
    grid.innerHTML = savedHtml + fileHtml;
  }

  field(pf, "gallery_urls")?.addEventListener("input", renderGalleryGrid);
  field(pf, "gallery_files")?.addEventListener("change", renderGalleryGrid);
  $("#pf-gallery-grid")?.addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-gal-del]");
    const mvBtn = e.target.closest("[data-gal-move]");
    const urls = parseGalleryTextarea();
    if (delBtn) {
      urls.splice(Number(delBtn.dataset.galDel), 1);
      field(pf, "gallery_urls").value = urls.join("\n");
      renderGalleryGrid();
    } else if (mvBtn) {
      const i = Number(mvBtn.dataset.galMove);
      const j = i + Number(mvBtn.dataset.dir);
      if (j >= 0 && j < urls.length) {
        [urls[i], urls[j]] = [urls[j], urls[i]];
        field(pf, "gallery_urls").value = urls.join("\n");
        renderGalleryGrid();
      }
    }
  });

  field(pf, "photo")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    clearPreview();
    if (file) {
      previewUrl = URL.createObjectURL(file);
      showPreview(previewUrl);
    }
  });

  $("#prods")?.addEventListener("click", async (e) => {
    const editBtn = e.target.closest("[data-edit]");
    const soldBtn = e.target.closest("[data-sold]");
    const newArrBtn = e.target.closest("[data-new-arrival]");
    const delBtn = e.target.closest("[data-del]");

    if (editBtn) {
      const r = prods[Number(editBtn.dataset.edit)];
      if (!r) return;
      ["id", "name", "price"].forEach((k) => {
        field(pf, k).value = r[k] ?? "";
      });
      syncCategorySelect(field(pf, "category"), r.category ?? "");
      catOffersApi?.syncProductFormCategories?.(r.category_id ?? "", r.subcategory_id ?? "");
      field(pf, "sizes").value = (Array.isArray(r.sizes) ? r.sizes : DEFAULT_SIZES).join(", ");
      field(pf, "active").checked = Boolean(r.active);
      field(pf, "sold_out").checked = Boolean(r.sold_out);
      if (field(pf, "is_new_arrival")) field(pf, "is_new_arrival").checked = Boolean(r.is_new_arrival);
      if (field(pf, "is_starting_price")) field(pf, "is_starting_price").checked = r.is_starting_price !== false;
      if (field(pf, "is_ready_piece")) field(pf, "is_ready_piece").checked = Boolean(r.is_ready_piece);
      if (field(pf, "stitching_days_min")) field(pf, "stitching_days_min").value = r.stitching_days_min ?? "";
      if (field(pf, "stitching_days_max")) field(pf, "stitching_days_max").value = r.stitching_days_max ?? "";
      if (field(pf, "stitching_note_en")) field(pf, "stitching_note_en").value = r.stitching_note_en ?? "";
      if (field(pf, "stitching_note_ar")) field(pf, "stitching_note_ar").value = r.stitching_note_ar ?? "";
      if (field(pf, "gallery_urls")) field(pf, "gallery_urls").value = (Array.isArray(r.gallery_urls) ? r.gallery_urls : []).join("\n");
      if (field(pf, "gallery_files")) field(pf, "gallery_files").value = "";
      renderGalleryGrid();
      clearPreview();
      if (r.image_url) showPreview(r.image_url);
      $("#pf-heading").textContent = "Edit design";
      navigate("add-product");
      field(pf, "name").focus();
      return;
    }

    if (newArrBtn) {
      const r = prods[Number(newArrBtn.dataset.newArrival)];
      if (!r) return;
      const nextNew = !r.is_new_arrival;
      if (demoMode) {
        const list = readDemo(DEMO_KEYS.products, []).map((item) =>
          item.id === r.id ? { ...item, is_new_arrival: nextNew } : item
        );
        writeDemo(DEMO_KEYS.products, list);
        say(nextNew ? "Added to New Arrivals." : "Removed from New Arrivals.");
        renderTables(allOrders, list);
        return;
      }
      const { error } = await db
        .from("products")
        .update({ is_new_arrival: nextNew })
        .eq("id", r.id);
      if (error) return say(error.message, true);
      say(nextNew ? "Added to New Arrivals." : "Removed from New Arrivals.");
      load();
      return;
    }

    if (soldBtn) {
      const r = prods[Number(soldBtn.dataset.sold)];
      if (!r) return;
      const nextSoldOut = !r.sold_out;
      if (demoMode) {
        const list = readDemo(DEMO_KEYS.products, []).map((item) =>
          item.id === r.id ? { ...item, sold_out: nextSoldOut } : item
        );
        writeDemo(DEMO_KEYS.products, list);
        say(nextSoldOut ? "Marked as sold out." : "Marked as available.");
        renderTables(allOrders, list);
        dashApi?.refresh();
        return;
      }
      const { error } = await db
        .from("products")
        .update({ sold_out: nextSoldOut })
        .eq("id", r.id);
      if (error) return say(error.message, true);
      say(nextSoldOut ? "Marked as sold out." : "Marked as available.");
      load();
      return;
    }

    if (delBtn) {
      if (delBtn.textContent === "Delete") {
        delBtn.textContent = "Confirm delete";
        return;
      }
      if (demoMode) {
        const list = readDemo(DEMO_KEYS.products, []).filter(
          (item) => item.id !== delBtn.dataset.del
        );
        writeDemo(DEMO_KEYS.products, list);
        say("Dress deleted.");
        renderTables(allOrders, list);
        dashApi?.refresh();
        return;
      }
      const { error } = await db.from("products").delete().eq("id", delBtn.dataset.del);
      if (error) return say(error.message, true);
      say("Dress deleted.");
      load();
    }
  });

  pf?.addEventListener("reset", () => {
    field(pf, "id").value = "";
    field(pf, "sizes").value = DEFAULT_SIZES.join(", ");
    field(pf, "sold_out").checked = false;
    if (field(pf, "is_new_arrival")) field(pf, "is_new_arrival").checked = true;
    if (field(pf, "is_starting_price")) field(pf, "is_starting_price").checked = true;
    if (field(pf, "is_ready_piece")) field(pf, "is_ready_piece").checked = false;
    if (field(pf, "gallery_files")) field(pf, "gallery_files").value = "";
    if (field(pf, "gallery_urls")) field(pf, "gallery_urls").value = "";
    renderGalleryGrid();
    $("#pf-heading").textContent = "Add a new design";
    if (activeView === "add-product") $("#topbar-title").textContent = "Add Design";
    clearPreview();
  });

  pf?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const saveBtn = $("#pf-save");
    saveBtn.disabled = true;

    const priceRaw = field(pf, "price").value;
    const stMinRaw = field(pf, "stitching_days_min")?.value ?? "";
    const stMaxRaw = field(pf, "stitching_days_max")?.value ?? "";
    const catIdEl = field(pf, "category_id");
    const subIdEl = field(pf, "subcategory_id");
    const existingGallery = String(field(pf, "gallery_urls")?.value || "")
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
    const row = {
      name: field(pf, "name").value.trim(),
      category: field(pf, "category").value.trim(),
      category_id: catIdEl && catIdEl.value ? catIdEl.value : null,
      subcategory_id: subIdEl && subIdEl.value ? subIdEl.value : null,
      sizes: parseSizes(field(pf, "sizes").value),
      price: priceRaw === "" ? null : Number(priceRaw),
      active: field(pf, "active").checked,
      sold_out: field(pf, "sold_out").checked,
      ...(field(pf, "is_new_arrival") ? { is_new_arrival: field(pf, "is_new_arrival").checked } : {}),
      ...(field(pf, "is_starting_price") ? { is_starting_price: field(pf, "is_starting_price").checked } : {}),
      ...(field(pf, "is_ready_piece") ? { is_ready_piece: field(pf, "is_ready_piece").checked } : {}),
      ...(field(pf, "stitching_days_min") ? { stitching_days_min: stMinRaw === "" ? null : Number(stMinRaw) } : {}),
      ...(field(pf, "stitching_days_max") ? { stitching_days_max: stMaxRaw === "" ? null : Number(stMaxRaw) } : {}),
      ...(field(pf, "stitching_note_en") ? { stitching_note_en: field(pf, "stitching_note_en").value.trim() } : {}),
      ...(field(pf, "stitching_note_ar") ? { stitching_note_ar: field(pf, "stitching_note_ar").value.trim() } : {}),
      ...(field(pf, "gallery_urls") ? { gallery_urls: existingGallery } : {}),
    };

    try {
      const file = field(pf, "photo").files?.[0];
      if (file) row.image_url = await uploadImage(file);
      const extraFiles = Array.from(field(pf, "gallery_files")?.files || []);
      if (extraFiles.length) {
        const uploaded = [];
        for (const f of extraFiles) {
          uploaded.push(await uploadImage(f, "gallery"));
        }
        row.gallery_urls = [...new Set([...(row.gallery_urls || []), ...uploaded])];
      }

      const id = field(pf, "id").value;
      if (demoMode) {
        const list = readDemo(DEMO_KEYS.products, []);
        let savedItem = null;
        if (id) {
          const updated = list.map((item) => {
            if (item.id === id) {
              savedItem = { ...item, ...row };
              return savedItem;
            }
            return item;
          });
          writeDemo(DEMO_KEYS.products, updated);
          renderTables(allOrders, updated);
        } else {
          savedItem = {
            id: `demo-${crypto.randomUUID()}`,
            image_url: "",
            created_at: new Date().toISOString(),
            ...row,
          };
          list.unshift(savedItem);
          writeDemo(DEMO_KEYS.products, list);
          renderTables(allOrders, list);
        }
        if (savedItem && posApi?.ensureProductVariants) {
          await posApi.ensureProductVariants(savedItem);
          await posApi.refresh();
        }
        pf.reset();
        say("Dress saved. Size variants & Code 128 barcodes synced.");
        navigate("products", true, true);
        return;
      }

      const { data: savedRow, error } = id
        ? await db.from("products").update(row).eq("id", id).select().single()
        : await db.from("products").insert(row).select().single();

      if (error) {
        say(error.message, true);
        return;
      }

      if (savedRow && posApi?.ensureProductVariants) {
        await posApi.ensureProductVariants(savedRow);
      }

      pf.reset();
      say("Dress saved. Size variants & Code 128 barcodes synced.");
      await load();
      navigate("products", true, true);
    } catch (err) {
      say(err?.message || "Could not save dress.", true);
    } finally {
      saveBtn.disabled = false;
    }
  });

  // --- Storefront CMS Form Handlers ---
  async function collectTile(form, key) {
    let imageUrl = field(form, `${key}__image_url`).value.trim();
    const fileInput = field(form, `${key}__image_file`);
    const file = fileInput?.files?.[0];
    if (file) {
      imageUrl = await uploadImage(file, "site", { maxSide: 1400, quality: 0.8 });
      field(form, `${key}__image_url`).value = imageUrl;
      fileInput.value = "";
    }
    let mobileImageUrl = field(form, `${key}__image_mobile_url`)?.value.trim() || "";
    const mobFileInput = field(form, `${key}__image_mobile_file`);
    const mobFile = mobFileInput?.files?.[0];
    if (mobFile) {
      mobileImageUrl = await uploadImage(mobFile, "site", { maxSide: 1080, quality: 0.8 });
      field(form, `${key}__image_mobile_url`).value = mobileImageUrl;
      mobFileInput.value = "";
    }
    return {
      title_en: field(form, `${key}__title_en`).value.trim(),
      title_ar: field(form, `${key}__title_ar`).value.trim(),
      sub_en: field(form, `${key}__sub_en`).value.trim(),
      sub_ar: field(form, `${key}__sub_ar`).value.trim(),
      cta_en: field(form, `${key}__cta_en`).value.trim(),
      cta_ar: field(form, `${key}__cta_ar`).value.trim(),
      category: field(form, `${key}__category`).value.trim(),
      href: field(form, `${key}__href`).value.trim(),
      image_url: imageUrl,
      image_mobile_url: mobileImageUrl,
      image_alt_en: field(form, `${key}__image_alt_en`).value.trim(),
      image_alt_ar: field(form, `${key}__image_alt_ar`).value.trim(),
    };
  }

  // Live preview bindings for Hero, Offer, Editorial & Collections
  $("#cms-hero")?.addEventListener("input", updateHeroPreview);
  $("#cms-hero")?.addEventListener("change", updateHeroPreview);
  $("#hr-live-preview")?.addEventListener("click", (e) => {
    const vpBtn = e.target.closest("[data-hr-vp]");
    if (vpBtn) {
      heroPreviewVp = vpBtn.dataset.hrVp;
      document.querySelectorAll("[data-hr-vp]").forEach((b) => b.setAttribute("aria-pressed", String(b === vpBtn)));
      updateHeroPreview();
      return;
    }
    const langBtn = e.target.closest("[data-hr-lang]");
    if (langBtn) {
      heroPreviewLang = langBtn.dataset.hrLang;
      document.querySelectorAll("[data-hr-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b === langBtn)));
      updateHeroPreview();
    }
  });
  $("#hr-reset-imgs")?.addEventListener("click", () => {
    const form = $("#cms-hero");
    if (!form) return;
    ["image_url", "image_mobile_url"].forEach((n) => {
      if (field(form, n)) field(form, n).value = "";
    });
    ["image_file", "image_mobile_file"].forEach((n) => {
      if (field(form, n)) field(form, n).value = "";
    });
    if (field(form, "flip_ar")) field(form, "flip_ar").checked = false;
    updateHeroPreview();
    sayCms("Hero images cleared. Click \"Save hero banner\" to restore the built-in studio images.");
  });

  $("#cms-offer")?.addEventListener("input", updateOfferPreview);
  $("#cms-offer")?.addEventListener("change", updateOfferPreview);
  $("#of-reset-imgs")?.addEventListener("click", () => {
    const form = $("#cms-offer");
    if (!form) return;
    ["image_url", "image_mobile_url"].forEach((n) => {
      if (field(form, n)) field(form, n).value = "";
    });
    ["image_file", "image_mobile_file"].forEach((n) => {
      if (field(form, n)) field(form, n).value = "";
    });
    updateOfferPreview();
  });

  const bindTilePreviewListeners = (formId, prefix, defs) => {
    const form = $(formId);
    if (!form) return;
    const syncAll = () => defs.forEach(({ key }) => updateTilePreview(form, prefix, key));
    form.addEventListener("input", syncAll);
    form.addEventListener("change", syncAll);
    form.addEventListener("click", (e) => {
      const clearBtn = e.target.closest("[data-tile-clear]");
      if (!clearBtn) return;
      const [, key] = String(clearBtn.dataset.tileClear || "").split(":");
      if (!key) return;
      [`${key}__image_url`, `${key}__image_mobile_url`].forEach((n) => {
        if (field(form, n)) field(form, n).value = "";
      });
      [`${key}__image_file`, `${key}__image_mobile_file`].forEach((n) => {
        if (field(form, n)) field(form, n).value = "";
      });
      updateTilePreview(form, prefix, key);
    });
  };
  bindTilePreviewListeners("#cms-editorial", "ed", EDITORIAL_KEYS);
  bindTilePreviewListeners("#cms-collections", "col", COLLECTION_KEYS);

  $("#cms-offer")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      let imageUrl = field(form, "image_url").value.trim();
      const fileInput = field(form, "image_file");
      const file = fileInput?.files?.[0];
      if (file) {
        imageUrl = await uploadImage(file, "site", { maxSide: 1400, quality: 0.8 });
        field(form, "image_url").value = imageUrl;
        fileInput.value = "";
      }
      let mobileImageUrl = field(form, "image_mobile_url")?.value.trim() || "";
      const mobFileInput = field(form, "image_mobile_file");
      const mobFile = mobFileInput?.files?.[0];
      if (mobFile) {
        mobileImageUrl = await uploadImage(mobFile, "site", { maxSide: 1080, quality: 0.8 });
        field(form, "image_mobile_url").value = mobileImageUrl;
        mobFileInput.value = "";
      }
      const data = {
        active: field(form, "active").checked,
        title_en: field(form, "title_en").value.trim(),
        title_ar: field(form, "title_ar").value.trim(),
        sub_en: field(form, "sub_en").value.trim(),
        sub_ar: field(form, "sub_ar").value.trim(),
        cta_en: field(form, "cta_en").value.trim(),
        cta_ar: field(form, "cta_ar").value.trim(),
        category: field(form, "category").value.trim(),
        cta_href: field(form, "cta_href").value.trim() || "#new-arrivals",
        image_url: imageUrl,
        image_mobile_url: mobileImageUrl,
        image_alt_en: field(form, "image_alt_en").value.trim(),
        image_alt_ar: field(form, "image_alt_ar").value.trim(),
      };
      await saveCmsKey("offer", data, btn, "Offer banner saved.");
      updateOfferPreview();
    } catch (err) {
      sayCms(err?.message || "Could not upload offer image.", true);
    }
  });

  $("#cms-hero")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      let imageUrl = field(form, "image_url").value.trim();
      const fileInput = field(form, "image_file");
      const file = fileInput?.files?.[0];
      if (file) {
        imageUrl = await uploadImage(file, "site", { maxSide: 1920, quality: 0.82 });
        field(form, "image_url").value = imageUrl;
        fileInput.value = "";
      }
      let mobileImageUrl = field(form, "image_mobile_url")?.value.trim() || "";
      const mobFileInput = field(form, "image_mobile_file");
      const mobFile = mobFileInput?.files?.[0];
      if (mobFile) {
        mobileImageUrl = await uploadImage(mobFile, "site", { maxSide: 1080, quality: 0.8 });
        field(form, "image_mobile_url").value = mobileImageUrl;
        mobFileInput.value = "";
      }
      const data = {
        eyebrow_en: field(form, "eyebrow_en").value.trim(),
        eyebrow_ar: field(form, "eyebrow_ar").value.trim(),
        heading_en: field(form, "heading_en").value.trim(),
        heading_ar: field(form, "heading_ar").value.trim(),
        sub_en: field(form, "sub_en").value.trim(),
        sub_ar: field(form, "sub_ar").value.trim(),
        cta_en: field(form, "cta_en").value.trim(),
        cta_ar: field(form, "cta_ar").value.trim(),
        cta_category: field(form, "cta_category").value.trim(),
        cta_href: field(form, "cta_href").value.trim() || "#new-arrivals",
        image_url: imageUrl,
        image_mobile_url: mobileImageUrl,
        image_position_mobile: field(form, "image_position_mobile")?.value || "center 8%",
        image_position_desktop: field(form, "image_position_desktop")?.value || "74% 16%",
        flip_ar: Boolean(field(form, "flip_ar")?.checked),
        image_alt_en: field(form, "image_alt_en").value.trim(),
        image_alt_ar: field(form, "image_alt_ar").value.trim(),
      };
      await saveCmsKey("hero", data, btn, "Hero banner saved.");
      updateHeroPreview();
    } catch (err) {
      sayCms(err?.message || "Could not upload hero image.", true);
    }
  });

  // --- Categories CRUD (saved under site_content key 'tabs') ---
  const catForm = $("#cms-tabs");

  catForm?.addEventListener("reset", () => {
    field(catForm, "edit_index").value = "";
    $("#cat-form-heading").textContent = "Add Category";
    $("#cat-save-btn").textContent = "+ Add category";
  });

  catForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const labelEn = field(catForm, "label_en").value.trim();
    const labelAr = field(catForm, "label_ar").value.trim();
    const rawVal = field(catForm, "value").value.trim();
    const value = rawVal || labelEn;
    if (!labelEn || !value) {
      sayCms("Enter an English category name first.", true);
      return;
    }

    const editIdxRaw = field(catForm, "edit_index").value;
    const isEdit = editIdxRaw !== "";
    const editIdx = Number(editIdxRaw);

    const dup = categories.some(
      (c, i) => c.value.toLowerCase() === value.toLowerCase() && (!isEdit || i !== editIdx)
    );
    if (dup) {
      sayCms(`Category "${value}" already exists.`, true);
      return;
    }

    const next = [...categories];
    const entry = { value, label_en: labelEn, label_ar: labelAr || labelEn };
    if (isEdit && Number.isInteger(editIdx) && editIdx >= 0 && editIdx < next.length) {
      next[editIdx] = entry;
    } else {
      next.push(entry);
    }

    const btn = $("#cat-save-btn");
    await saveCmsKey(
      "tabs",
      { items: next },
      btn,
      isEdit ? `Category "${labelEn}" updated.` : `Category "${labelEn}" added.`
    );
    categories = normalizeCategoryList(cmsCache.tabs?.items);
    renderCategoriesUI();
    catForm.reset();
  });

  $("#cats-table")?.addEventListener("click", async (e) => {
    const editBtn = e.target.closest("[data-cat-edit]");
    const delBtn = e.target.closest("[data-cat-del]");

    if (editBtn) {
      const idx = Number(editBtn.dataset.catEdit);
      const c = categories[idx];
      if (!c) return;
      field(catForm, "edit_index").value = String(idx);
      field(catForm, "label_en").value = c.label_en;
      field(catForm, "label_ar").value = c.label_ar;
      field(catForm, "value").value = c.value;
      $("#cat-form-heading").textContent = "Edit Category";
      $("#cat-save-btn").textContent = "Save category";
      field(catForm, "label_en").focus();
      return;
    }

    if (delBtn) {
      if (delBtn.textContent === "Delete") {
        delBtn.textContent = "Confirm delete";
        return;
      }
      const idx = Number(delBtn.dataset.catDel);
      const removed = categories[idx];
      const next = categories.filter((_, i) => i !== idx);
      await saveCmsKey(
        "tabs",
        { items: next },
        delBtn,
        removed ? `Category "${removed.label_en}" deleted.` : "Category deleted."
      );
      categories = normalizeCategoryList(cmsCache.tabs?.items);
      renderCategoriesUI();
    }
  });

  $("#cms-editorial")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      if (btn) btn.disabled = true;
      const data = {};
      for (const { key } of EDITORIAL_KEYS) {
        data[key] = await collectTile(form, key);
      }
      await saveCmsKey("editorial", data, btn, "Editorial tiles saved.");
    } catch (err) {
      sayCms(err?.message || "Could not upload editorial tile image.", true);
      if (btn) btn.disabled = false;
    }
  });

  $("#cms-collections")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    try {
      if (btn) btn.disabled = true;
      const tiles = [];
      for (const { key } of COLLECTION_KEYS) {
        tiles.push(await collectTile(form, key));
      }
      const data = {
        heading_en: field(form, "heading_en").value.trim(),
        heading_ar: field(form, "heading_ar").value.trim(),
        tiles,
      };
      await saveCmsKey("collections", data, btn, "Collection tiles saved.");
    } catch (err) {
      sayCms(err?.message || "Could not upload collection tile image.", true);
      if (btn) btn.disabled = false;
    }
  });
})();
