(() => {
  const { t, getLang } = window.I18N;
  const lang = getLang();
  const BASE = document.documentElement.dataset.base || "";
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const DEFAULT_SIZES = ["S", "M", "L", "XL"];
  const DEFAULT_LIMIT = 8;
  const WISH_KEY = "tam_wishlist";

  const SAMPLE_ITEMS = [
    {
      id: "sample-evening",
      nameKey: "sample1Name",
      categoryKey: "catEvening",
      category: "Evening",
      image_url: "",
      sizes: DEFAULT_SIZES,
      sold_out: false,
      price: null,
      isSample: true,
    },
    {
      id: "sample-embroidered",
      nameKey: "sample2Name",
      categoryKey: "catEmbroidered",
      category: "Embroidered",
      image_url: "",
      sizes: DEFAULT_SIZES,
      sold_out: false,
      price: null,
      isSample: true,
    },
    {
      id: "sample-floral",
      nameKey: "sample3Name",
      categoryKey: "catFloral",
      category: "Floral",
      image_url: "",
      sizes: DEFAULT_SIZES,
      sold_out: false,
      price: null,
      isSample: true,
    },
    {
      id: "sample-silk",
      nameKey: "sample4Name",
      categoryKey: "catEvening",
      category: "Evening",
      image_url: "",
      sizes: DEFAULT_SIZES,
      sold_out: false,
      price: null,
      isSample: true,
    },
  ];

  let items = SAMPLE_ITEMS;
  let variantStatusMap = new Map(); // Key: `${product_id}::${size}` -> boolean in_stock ONLY (never qty/cost!)
  let customTabs = null; // Array<{ value, label_en, label_ar }> when set in site_content
  let activeCategory = "";
  let searchQuery = "";
  let showAll = false;
  let loadFailed = false;
  let chosen = null;
  let lastTrigger = null;
  let wishlist = loadWishlist();

  // Helpers
  function pickLang(obj, field) {
    if (!obj || typeof obj !== "object") return "";
    const primary = String(obj[`${field}_${lang}`] ?? "").trim();
    if (primary) return primary;
    const alt = lang === "ar" ? "en" : "ar";
    return String(obj[`${field}_${alt}`] ?? "").trim();
  }

  function safeHref(raw, fallback = "#new-arrivals") {
    const val = String(raw || "").trim();
    if (!val) return fallback;
    if (
      val.startsWith("#") ||
      val.startsWith("/") ||
      val.startsWith("./") ||
      val.startsWith("../") ||
      val.startsWith("https://") ||
      val.startsWith("http://") ||
      val.startsWith("mailto:") ||
      val.startsWith("tel:")
    ) {
      return val;
    }
    return fallback;
  }

  function resolveImgSrc(raw) {
    const val = String(raw || "").trim();
    if (!val) return "";
    if (
      val.startsWith("https://") ||
      val.startsWith("http://") ||
      val.startsWith("//") ||
      val.startsWith("/") ||
      val.startsWith("data:")
    ) {
      return val;
    }
    return BASE + val;
  }

  function replacePictureWithImg(imgEl, src, altText) {
    if (!imgEl || !src) return;
    const picture = imgEl.parentElement;
    if (picture && picture.tagName === "PICTURE") {
      picture.querySelectorAll("source").forEach((s) => s.remove());
    }
    imgEl.src = src;
    if (altText !== undefined && altText !== "") {
      imgEl.alt = altText;
    }
  }

  function itemName(item) {
    return item.isSample && item.nameKey ? t(item.nameKey) : String(item.name || "");
  }

  function itemWishKey(item) {
    return String(item.id || itemName(item));
  }

  function itemSizes(item) {
    if (Array.isArray(item.sizes)) {
      const cleaned = item.sizes.map((s) => String(s || "").trim()).filter(Boolean);
      return cleaned.length ? cleaned : [t("oneSize")];
    }
    return DEFAULT_SIZES;
  }

  function itemCategoryLabel(catValue) {
    if (Array.isArray(customTabs)) {
      const match = customTabs.find((tab) => tab.value === catValue);
      if (match) return pickLang(match, "label") || catValue;
    }
    const sample = SAMPLE_ITEMS.find((s) => s.category === catValue);
    if (sample && sample.categoryKey) return t(sample.categoryKey);
    return catValue;
  }

  function formatPrice(price) {
    if (price === null || price === undefined || price === "") {
      return esc(t("askForPrice"));
    }
    return `<span dir="ltr">QAR ${esc(price)}</span>`;
  }

  // WhatsApp & year bindings
  const waHref = "https://wa.me/" + CONFIG.whatsapp;
  ["#header-wa", "#footer-wa"].forEach((sel) => {
    const el = $(sel);
    if (el) el.href = waHref;
  });

  const yearEl = $("#year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Header scroll state
  const siteHeader = $("#site-header");
  function syncHeader() {
    if (!siteHeader) return;
    siteHeader.classList.toggle("is-scrolled", window.scrollY > 36);
  }
  syncHeader();
  window.addEventListener("scroll", syncHeader, { passive: true });

  // Drawers (menu + wishlist) & Search bar
  const menuDrawer = $("#menu-drawer");
  const menuOpen = $("#menu-open");
  const menuClose = $("#menu-close");

  const wishDrawer = $("#wish-drawer");
  const wishOpen = $("#wish-open");
  const wishClose = $("#wish-close");

  const searchBar = $("#search-bar");
  const searchOpen = $("#search-open");
  const searchClose = $("#search-close");
  const searchInput = $("#search-input");

  function syncBodyLock() {
    const locked =
      (menuDrawer && !menuDrawer.hidden) ||
      (wishDrawer && !wishDrawer.hidden);
    document.body.style.overflow = locked ? "hidden" : "";
  }

  function setMenu(open, restoreFocus = true) {
    if (!menuDrawer || !menuOpen) return;
    if (open) {
      setWish(false, false);
      setSearch(false, false);
    }
    menuDrawer.hidden = !open;
    menuOpen.setAttribute("aria-expanded", String(open));
    syncBodyLock();
    if (open) menuClose?.focus();
    else if (restoreFocus) menuOpen.focus();
  }

  function setWish(open, restoreFocus = true) {
    if (!wishDrawer || !wishOpen) return;
    if (open) {
      setMenu(false, false);
      setSearch(false, false);
      renderWishlistDrawer();
    }
    wishDrawer.hidden = !open;
    wishOpen.setAttribute("aria-expanded", String(open));
    syncBodyLock();
    if (open) wishClose?.focus();
    else if (restoreFocus) wishOpen.focus();
  }

  function setSearch(open, restoreFocus = true) {
    if (!searchBar || !searchOpen) return;
    if (open) {
      setMenu(false, false);
      setWish(false, false);
    }
    searchBar.hidden = !open;
    searchOpen.setAttribute("aria-expanded", String(open));
    if (open) {
      searchInput?.focus();
    } else if (restoreFocus) {
      searchOpen.focus();
    }
  }

  menuOpen?.addEventListener("click", () => setMenu(true));
  menuClose?.addEventListener("click", () => setMenu(false));
  menuDrawer?.addEventListener("click", (e) => {
    if (e.target === menuDrawer) setMenu(false);
  });
  menuDrawer?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false, false));
  });

  wishOpen?.addEventListener("click", () => setWish(true));
  wishClose?.addEventListener("click", () => setWish(false));
  wishDrawer?.addEventListener("click", (e) => {
    if (e.target === wishDrawer) setWish(false);
  });

  searchOpen?.addEventListener("click", () => setSearch(searchBar?.hidden ?? true));
  searchClose?.addEventListener("click", () => setSearch(false));

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (searchBar && !searchBar.hidden) setSearch(false);
    else if (wishDrawer && !wishDrawer.hidden) setWish(false);
    else if (menuDrawer && !menuDrawer.hidden) setMenu(false);
  });

  // Search filtering
  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    showAll = true;
    drawProducts();
  });

  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      searchQuery = searchInput.value.trim();
      showAll = true;
      drawProducts();
      setSearch(false, false);
      $("#new-arrivals")?.scrollIntoView({ behavior: motionQuery.matches ? "auto" : "smooth" });
    }
  });

  // Wishlist persistence & UI
  function loadWishlist() {
    try {
      const raw = window.localStorage.getItem(WISH_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((w) => w && w.key) : [];
    } catch {
      return [];
    }
  }

  function saveWishlist() {
    try {
      window.localStorage.setItem(WISH_KEY, JSON.stringify(wishlist));
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }

  function isWished(key) {
    return wishlist.some((w) => w.key === key);
  }

  function syncWishUI() {
    const countEl = $("#wish-count");
    if (countEl) {
      countEl.textContent = String(wishlist.length);
      countEl.hidden = wishlist.length === 0;
    }

    document.querySelectorAll(".wish-btn").forEach((btn) => {
      const key = btn.dataset.wish || "";
      const active = key ? isWished(key) : false;
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-label", active ? t("removeWish") : t("addWish"));
    });

    if (wishDrawer && !wishDrawer.hidden) {
      renderWishlistDrawer();
    }
  }

  function toggleWish(item) {
    if (!item) return;
    const key = itemWishKey(item);
    const existingIdx = wishlist.findIndex((w) => w.key === key);
    if (existingIdx >= 0) {
      wishlist.splice(existingIdx, 1);
    } else {
      wishlist.unshift({
        key,
        id: item.id || "",
        name: itemName(item),
        category: item.category || "",
        price: item.price ?? null,
        image_url: String(item.image_url || "").trim(),
        sizes: itemSizes(item),
        sold_out: Boolean(item.sold_out),
      });
    }
    saveWishlist();
    syncWishUI();
  }

  function renderWishlistDrawer() {
    const container = $("#wish-list");
    if (!container) return;

    if (!wishlist.length) {
      container.innerHTML = `<p class="empty-state" style="padding-block:2rem">${esc(t("wishEmpty"))}</p>`;
      return;
    }

    container.innerHTML = wishlist
      .map((w, idx) => {
        const thumb = w.image_url
          ? `<img src="${esc(resolveImgSrc(w.image_url))}" alt="${esc(w.name)}" loading="lazy">`
          : `<span>${esc(t("photoComingSoon"))}</span>`;
        const orderBtn = w.sold_out
          ? `<span style="font-size:0.74rem;color:var(--ink-muted)">${esc(t("soldOut"))}</span>`
          : `<button type="button" class="btn-text" data-wish-order="${idx}">${esc(t("wishOrder"))}</button>`;
        return `
          <div class="wish-row">
            <div class="wish-thumb">${thumb}</div>
            <div>
              <p style="margin:0;font-size:0.86rem;font-weight:500">${esc(w.name)}</p>
              <p style="margin:0.2rem 0 0;font-size:0.8rem;color:var(--ink-muted)">${formatPrice(w.price)}</p>
              <div class="wish-actions">
                ${orderBtn}
                <button type="button" class="btn-text" data-wish-remove="${idx}">${esc(t("wishRemove"))}</button>
              </div>
            </div>
          </div>`;
      })
      .join("");
  }

  $("#wish-list")?.addEventListener("click", (e) => {
    const removeBtn = e.target.closest("[data-wish-remove]");
    if (removeBtn) {
      const idx = Number(removeBtn.dataset.wishRemove);
      if (Number.isInteger(idx) && idx >= 0 && idx < wishlist.length) {
        wishlist.splice(idx, 1);
        saveWishlist();
        syncWishUI();
      }
      return;
    }

    const orderBtn = e.target.closest("[data-wish-order]");
    if (orderBtn) {
      const entry = wishlist[Number(orderBtn.dataset.wishOrder)];
      if (!entry || entry.sold_out) return;
      setWish(false, false);
      openOrderForItem(entry, wishOpen);
    }
  });

  // Tabs
  function getTabDefinitions() {
    if (Array.isArray(customTabs) && customTabs.length) {
      return customTabs.map((tab) => ({
        value: String(tab.value || "").trim(),
        label: pickLang(tab, "label") || String(tab.value || "").trim(),
      })).filter((tab) => tab.value);
    }
    const cats = [...new Set(items.map((p) => String(p.category || "").trim()).filter(Boolean))];
    return cats.map((c) => ({ value: c, label: itemCategoryLabel(c) }));
  }

  function renderTabs(forceRebuild = false) {
    const tabsEl = $("#cat-tabs");
    if (!tabsEl) return;

    const defs = getTabDefinitions();
    const validValues = defs.map((d) => d.value);
    if (activeCategory && !validValues.includes(activeCategory)) {
      activeCategory = "";
    }

    const signature = defs.map((d) => `${d.value}:${d.label}`).join("|");
    const legacySig = defs.map((d) => d.value).join("|");
    const existingSig = tabsEl.dataset.sig || "";

    if (forceRebuild || (existingSig !== signature && existingSig !== legacySig)) {
      tabsEl.dataset.sig = signature;
      const allTab = `<button type="button" class="tab-btn" data-cat="" aria-pressed="${activeCategory === ""}">${esc(t("allCategories"))}</button>`;
      const rest = defs
        .map(
          (d) =>
            `<button type="button" class="tab-btn" data-cat="${esc(d.value)}" aria-pressed="${activeCategory === d.value}">${esc(d.label)}</button>`
        )
        .join("");
      tabsEl.innerHTML = allTab + rest;
      return;
    }

    // Preserve DOM nodes & keyboard focus when switching active category
    tabsEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.cat === activeCategory));
    });
  }

  function updateFilterNote(matchCount) {
    const noteEl = $("#filter-note");
    if (!noteEl) return;

    const parts = [];
    if (activeCategory) parts.push(itemCategoryLabel(activeCategory));
    if (searchQuery) parts.push(`"${searchQuery}"`);

    if (!parts.length) {
      noteEl.hidden = true;
      noteEl.innerHTML = "";
      return;
    }

    noteEl.hidden = false;
    noteEl.innerHTML = `${esc(t("filteringLabel"))}: ${esc(parts.join(" · "))} (${matchCount}) <button type="button" id="clear-filter-btn">${esc(t("clearFilter"))}</button>`;
    $("#clear-filter-btn")?.addEventListener("click", resetFilters);
  }

  function resetFilters() {
    activeCategory = "";
    searchQuery = "";
    showAll = false;
    if (searchInput) searchInput.value = "";
    renderTabs();
    drawProducts();
  }

  function getFilteredItems() {
    const q = searchQuery.toLowerCase();
    return items
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => {
        if (activeCategory && String(p.category || "").toLowerCase() !== activeCategory.toLowerCase()) {
          return false;
        }
        if (q) {
          const hay = [
            itemName(p),
            String(p.category || ""),
            itemCategoryLabel(String(p.category || "")),
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  // Product grid rendering (zero 3D / zero tilt)
  function drawProducts() {
    const listEl = $("#list");
    const viewAllBtn = $("#view-all-btn");
    if (!listEl) return;

    if (loadFailed) {
      listEl.innerHTML = `<p class="empty-state">${esc(t("loadError"))}</p>`;
      if (viewAllBtn) viewAllBtn.hidden = true;
      updateFilterNote(0);
      return;
    }

    const filtered = getFilteredItems();
    const hasFilter = Boolean(activeCategory || searchQuery);
    updateFilterNote(filtered.length);

    if (!filtered.length) {
      listEl.innerHTML = `<p class="empty-state">${esc(t("emptyCollection"))}</p>`;
      if (viewAllBtn) {
        viewAllBtn.hidden = !hasFilter;
        viewAllBtn.textContent = t("viewAll");
      }
      return;
    }

    const visible = hasFilter || showAll ? filtered : filtered.slice(0, DEFAULT_LIMIT);

    listEl.innerHTML = visible
      .map(({ p, idx }) => {
        const displayName = itemName(p);
        const key = itemWishKey(p);
        const wished = isWished(key);
        const isSoldOut = Boolean(p.sold_out);
        const imgSrc = resolveImgSrc(p.image_url);
        const badge = isSoldOut
          ? `<span class="product-badge product-badge--sold">${esc(t("soldOut"))}</span>`
          : `<span class="product-badge">${esc(t("badgeNew"))}</span>`;
        const media = imgSrc
          ? `<img src="${esc(imgSrc)}" alt="${esc(displayName)}" width="420" height="560" loading="lazy" decoding="async">`
          : `<div class="card-placeholder" role="img" aria-label="${esc(t("photoComingSoon"))}"><span class="card-placeholder-rule" aria-hidden="true"></span><p class="card-placeholder-text">${esc(t("photoComingSoon"))}</p></div>`;
        return `
          <article class="product-card${isSoldOut ? " is-sold-out" : ""}">
            <div class="product-media" data-open="${idx}">${badge}${media}</div>
            <div class="product-info">
              <button type="button" class="product-name" data-open="${idx}">${esc(displayName)}</button>
              <div class="product-bottom">
                <p class="product-price">${formatPrice(p.price)}</p>
                <button type="button" class="wish-btn" data-wish="${esc(key)}" data-wish-idx="${idx}" aria-pressed="${wished}" aria-label="${esc(wished ? t("removeWish") : t("addWish"))}">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 20s-7.5-4.7-9.2-9.2C1.7 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.3 3.3 4.2 6.3C19.5 15.3 12 20 12 20z"/></svg>
                </button>
              </div>
            </div>
          </article>`;
      })
      .join("");

    if (viewAllBtn) {
      if (hasFilter) {
        viewAllBtn.hidden = false;
        viewAllBtn.textContent = t("viewAll");
      } else if (filtered.length > DEFAULT_LIMIT) {
        viewAllBtn.hidden = false;
        viewAllBtn.textContent = showAll ? t("showLess") : t("viewAll");
      } else {
        viewAllBtn.hidden = true;
      }
    }
  }

  // Initial sync for pre-rendered static cards
  function hydrateStaticCards() {
    const listEl = $("#list");
    if (!listEl) return;
    listEl.querySelectorAll(".wish-btn").forEach((btn, idx) => {
      const item = SAMPLE_ITEMS[idx];
      if (!item) return;
      btn.dataset.wish = itemWishKey(item);
      btn.dataset.wishIdx = String(idx);
    });
    syncWishUI();
    const viewAllBtn = $("#view-all-btn");
    if (viewAllBtn && SAMPLE_ITEMS.length <= DEFAULT_LIMIT) {
      viewAllBtn.hidden = true;
    }
  }
  hydrateStaticCards();

  // Category tab filtering
  $("#cat-tabs")?.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-cat]");
    if (!tab) return;
    activeCategory = tab.dataset.cat || "";
    showAll = false;
    renderTabs();
    drawProducts();
  });

  // View all / show fewer / clear filter button
  $("#view-all-btn")?.addEventListener("click", () => {
    if (activeCategory || searchQuery) {
      resetFilters();
      return;
    }
    showAll = !showAll;
    drawProducts();
  });

  // Product card click delegation (open order modal or toggle wishlist)
  $("#list")?.addEventListener("click", (e) => {
    const wishBtn = e.target.closest(".wish-btn");
    if (wishBtn) {
      const idx = Number(wishBtn.dataset.wishIdx);
      const targetItem =
        Number.isInteger(idx) && items[idx]
          ? items[idx]
          : items.find((p) => itemWishKey(p) === wishBtn.dataset.wish);
      toggleWish(targetItem);
      return;
    }

    const trigger = e.target.closest("[data-open]");
    if (!trigger) return;
    const item = items[Number(trigger.dataset.open)];
    if (!item || item.sold_out) return;
    openOrderForItem(item, trigger);
  });

  // Editorial & collection tiles filter by category when pointing to #new-arrivals
  document.addEventListener("click", (e) => {
    const tile = e.target.closest("[data-filter-cat]");
    if (!tile) return;
    const href = tile.getAttribute("href") || "";
    if (href && href !== "#new-arrivals") return;
    const cat = String(tile.dataset.filterCat || "").trim();
    if (!cat) return;
    e.preventDefault();
    activeCategory = cat;
    searchQuery = "";
    showAll = false;
    if (searchInput) searchInput.value = "";
    renderTabs();
    drawProducts();
    $("#new-arrivals")?.scrollIntoView({ behavior: motionQuery.matches ? "auto" : "smooth" });
  });

  // Apply editable CMS content from public.site_content
  function applyHeroContent(data) {
    if (!data || typeof data !== "object") return;
    const eyebrow = pickLang(data, "eyebrow");
    const heading = pickLang(data, "heading");
    const sub = pickLang(data, "sub");
    const cta = pickLang(data, "cta");
    const ctaHref = safeHref(data.cta_href, "#new-arrivals");
    const imgSrc = resolveImgSrc(data.image_url);
    const imgAlt = pickLang(data, "image_alt");

    if (eyebrow && $("#hero-eyebrow")) $("#hero-eyebrow").textContent = eyebrow;
    if (heading && $("#hero-heading")) $("#hero-heading").textContent = heading;
    if (sub && $("#hero-sub")) $("#hero-sub").textContent = sub;
    const heroCtaEl = $("#hero-cta");
    if (heroCtaEl) {
      if (cta) heroCtaEl.textContent = cta;
      const ctaCat = String(data.cta_category || "").trim();
      if (ctaCat) {
        heroCtaEl.setAttribute("href", "#new-arrivals");
        heroCtaEl.dataset.filterCat = ctaCat;
      } else {
        delete heroCtaEl.dataset.filterCat;
        heroCtaEl.setAttribute("href", ctaHref);
      }
    }
    if (imgSrc) replacePictureWithImg($("#hero-img"), imgSrc, imgAlt);
  }

  function applyTabsContent(data) {
    if (!data || !Array.isArray(data.items)) return;
    const cleaned = data.items
      .filter((row) => row && String(row.value || "").trim())
      .map((row) => ({
        value: String(row.value).trim(),
        label_en: String(row.label_en || row.value).trim(),
        label_ar: String(row.label_ar || row.label_en || row.value).trim(),
      }));
    if (cleaned.length) {
      customTabs = cleaned;
      renderTabs(true);
    }
  }

  function applyTile(el, data, arrow) {
    if (!el || !data || typeof data !== "object") return;
    const title = pickLang(data, "title");
    const sub = pickLang(data, "sub");
    const cta = pickLang(data, "cta");
    const imgSrc = resolveImgSrc(data.image_url);
    const imgAlt = pickLang(data, "image_alt");

    const titleEl = el.querySelector(".ed-title, .col-title");
    const subEl = el.querySelector(".ed-sub, .col-sub");
    const ctaEl = el.querySelector(".ed-cta, .col-cta");
    const imgEl = el.querySelector("img");

    if (title && titleEl) titleEl.textContent = title;
    if (sub && subEl) subEl.textContent = sub;
    if (cta && ctaEl) ctaEl.textContent = `${cta} ${arrow}`;
    if (imgSrc && imgEl) replacePictureWithImg(imgEl, imgSrc, imgAlt || title);

    if (data.href !== undefined && String(data.href).trim() !== "") {
      el.setAttribute("href", safeHref(data.href, "#new-arrivals"));
    }
    if (data.category !== undefined) {
      const cat = String(data.category || "").trim();
      if (cat) el.dataset.filterCat = cat;
      else delete el.dataset.filterCat;
    }
  }

  function applyEditorialContent(data) {
    if (!data || typeof data !== "object") return;
    const arrow = lang === "ar" ? "←" : "→";
    const map = [
      [".ed-tile--tall", data.tall],
      [".ed-tile--small1", data.small1],
      [".ed-tile--small2", data.small2],
      [".ed-tile--wide", data.wide],
    ];
    map.forEach(([sel, tileData]) => applyTile($(sel), tileData, arrow));
  }

  function applyCollectionsContent(data) {
    if (!data || typeof data !== "object") return;
    const heading = pickLang(data, "heading");
    if (heading && $("#collections-heading")) {
      $("#collections-heading").textContent = heading;
    }
    if (!Array.isArray(data.tiles)) return;
    const arrow = lang === "ar" ? "←" : "→";
    const tileEls = document.querySelectorAll("#collections-grid .col-tile");
    data.tiles.forEach((tileData, i) => {
      if (tileEls[i]) applyTile(tileEls[i], tileData, arrow);
    });
  }

  // Strictly show discount offer banner ONLY when admin enables a real offer with a title
  function applyOfferContent(data) {
    const band = $("#offer-band");
    if (!band) return;
    const title = pickLang(data, "title");
    const active = Boolean(data && data.active === true && title);
    if (!active) {
      band.hidden = true;
      return;
    }

    $("#offer-title").textContent = title;
    const sub = pickLang(data, "sub");
    const subEl = $("#offer-sub");
    if (subEl) {
      subEl.textContent = sub;
      subEl.hidden = !sub;
    }

    const ctaEl = $("#offer-cta");
    if (ctaEl) {
      const ctaLabel = pickLang(data, "cta");
      if (ctaLabel) {
        ctaEl.textContent = ctaLabel;
        const offerCat = String(data.category || "").trim();
        if (offerCat) {
          ctaEl.setAttribute("href", "#new-arrivals");
          ctaEl.dataset.filterCat = offerCat;
        } else {
          delete ctaEl.dataset.filterCat;
          ctaEl.setAttribute("href", safeHref(data.cta_href, "#new-arrivals"));
        }
        ctaEl.hidden = false;
      } else {
        ctaEl.hidden = true;
      }
    }

    const imgSrc = resolveImgSrc(data.image_url);
    const mediaEl = $("#offer-media");
    const imgEl = $("#offer-img");
    if (imgSrc && mediaEl && imgEl) {
      imgEl.src = imgSrc;
      imgEl.alt = pickLang(data, "image_alt") || title;
      mediaEl.hidden = false;
    } else if (mediaEl) {
      mediaEl.hidden = true;
    }

    band.hidden = false;
  }

  function applyLocalPreview() {
    const sampleNote = $("#sample-note");
    try {
      const demoCmsRaw = window.localStorage.getItem("tam_demo_site_content");
      if (demoCmsRaw) {
        const map = JSON.parse(demoCmsRaw) || {};
        if (map.tabs) applyTabsContent(map.tabs);
        if (map.hero) applyHeroContent(map.hero);
        if (map.editorial) applyEditorialContent(map.editorial);
        if (map.collections) applyCollectionsContent(map.collections);
        applyOfferContent(map.offer || null);
      }
      const demoVarsRaw = window.localStorage.getItem("tam_demo_variants");
      if (demoVarsRaw) {
        const vars = JSON.parse(demoVarsRaw);
        if (Array.isArray(vars)) {
          const nextMap = new Map();
          vars.forEach((v) => {
            if (v && v.product_id && v.size) {
              nextMap.set(`${v.product_id}::${v.size}`, Boolean(v.active !== false && Number(v.stock_qty) > 0));
            }
          });
          variantStatusMap = nextMap;
        }
      }
      const demoProdsRaw = window.localStorage.getItem("tam_demo_products");
      if (demoProdsRaw !== null) {
        const parsed = JSON.parse(demoProdsRaw);
        if (Array.isArray(parsed)) {
          items = parsed.filter((p) => p && p.active !== false);
          if (sampleNote) sampleNote.hidden = true;
          renderTabs(Boolean(customTabs));
          drawProducts();
          return;
        }
      }
    } catch {
      // Ignore malformed local preview data
    }
    if (sampleNote) sampleNote.hidden = false;
  }

  // Load live products & editable site_content from Supabase
  (async () => {
    const sampleNote = $("#sample-note");
    if (!db) {
      applyLocalPreview();
      window.addEventListener("storage", (e) => {
        if (["tam_demo_site_content", "tam_demo_products", "tam_demo_variants"].includes(e.key)) {
          applyLocalPreview();
        }
      });
      return;
    }

    const [prodRes, cmsRes, varRes] = await Promise.all([
      db
        .from("products")
        .select("*")
        .eq("active", true)
        .order("created_at", { ascending: false })
        .then((r) => r, (e) => ({ error: e, data: null })),
      db
        .from("site_content")
        .select("key, data")
        .then((r) => r, (e) => ({ error: e, data: null })),
      db
        .from("public_variant_status")
        .select("product_id, size, in_stock")
        .then((r) => r, (e) => ({ error: e, data: null })),
    ]);

    if (!varRes.error && Array.isArray(varRes.data)) {
      const nextMap = new Map();
      varRes.data.forEach((v) => {
        nextMap.set(`${v.product_id}::${v.size}`, Boolean(v.in_stock));
      });
      variantStatusMap = nextMap;
    }

    if (!cmsRes.error && Array.isArray(cmsRes.data)) {
      const map = Object.fromEntries(cmsRes.data.map((row) => [row.key, row.data]));
      if (map.tabs) applyTabsContent(map.tabs);
      if (map.hero) applyHeroContent(map.hero);
      if (map.editorial) applyEditorialContent(map.editorial);
      if (map.collections) applyCollectionsContent(map.collections);
      if (map.offer) applyOfferContent(map.offer);
    }

    if (prodRes.error) {
      loadFailed = true;
      items = [];
    } else {
      items = prodRes.data || [];
    }

    if (sampleNote) sampleNote.hidden = true;
    renderTabs(Boolean(customTabs));
    drawProducts();
  })();

  // Order request dialog (dress, size, quantity, name, phone, optional notes)
  const dlg = $("#dlg");
  const form = $("#f");
  const msg = $("#msg");
  const submitBtn = $("#ord-submit");
  const dressInput = $("#ord-dress");
  const sizeSelect = $("#ord-size");
  const qtyInput = $("#ord-qty");

  function openOrderForItem(item, trigger) {
    chosen = item;
    if (!chosen || chosen.sold_out || !dlg) return;
    lastTrigger = trigger || null;

    const selectedName = itemName(chosen);
    $("#pn").textContent = selectedName;
    if (dressInput) dressInput.value = selectedName;

    if (sizeSelect) {
      const sizes = itemSizes(chosen);
      sizeSelect.innerHTML = sizes
        .map((s) => {
          const statusKey = `${chosen.id}::${s}`;
          const known = variantStatusMap.has(statusKey);
          const inStock = !known || variantStatusMap.get(statusKey);
          return `<option value="${esc(s)}"${inStock ? "" : " disabled"}>${esc(s)}${inStock ? "" : ` — ${esc(t("soldOut"))}`}</option>`;
        })
        .join("");
      const firstAvail = Array.from(sizeSelect.options).find((o) => !o.disabled);
      if (firstAvail) sizeSelect.value = firstAvail.value;
    }
    if (qtyInput) qtyInput.value = "1";

    msg.textContent = "";
    msg.classList.remove("is-error");
    submitBtn.textContent = db ? t("submitOrder") : t("whatsappOrder");
    submitBtn.disabled = false;
    dlg.showModal();
    sizeSelect?.focus();
  }

  function closeOrderDialog() {
    if (dlg && dlg.open) dlg.close();
  }

  $("#dlg-close")?.addEventListener("click", closeOrderDialog);
  $("#dlg-cancel")?.addEventListener("click", closeOrderDialog);
  dlg?.addEventListener("click", (e) => {
    if (e.target === dlg) closeOrderDialog();
  });
  dlg?.addEventListener("close", () => {
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!chosen) return;

    const data = Object.fromEntries(new FormData(form));
    const product = itemName(chosen);
    const size = String(data.size || "").trim() || t("oneSize");
    const parsedQty = parseInt(String(data.quantity || "1"), 10);
    const quantity = Number.isFinite(parsedQty) ? Math.max(1, Math.min(50, parsedQty)) : 1;
    const name = String(data.name || "").trim();
    const phone = String(data.phone || "").trim();
    const notes = String(data.notes || "").trim();

    msg.classList.remove("is-error");

    if (!db) {
      // Also record real storefront orders dynamically in local browser storage so Test Super Admin shows them immediately
      try {
        const existingRaw = window.localStorage.getItem("tam_demo_orders");
        const existing = existingRaw ? JSON.parse(existingRaw) : [];
        const orders = Array.isArray(existing) ? existing : [];
        orders.unshift({
          id: `demo-ord-${crypto.randomUUID()}`,
          created_at: new Date().toISOString(),
          product,
          size,
          quantity,
          name,
          phone,
          notes,
          status: "new",
        });
        window.localStorage.setItem("tam_demo_orders", JSON.stringify(orders));
      } catch {
        // Ignore storage errors (private mode / quota)
      }

      const text = [
        t("waHeader"),
        `${t("waDress")}: ${product}`,
        `${t("waSize")}: ${size}`,
        `${t("waQty")}: ${quantity}`,
        `${t("waCustomer")}: ${name}`,
        `${t("waPhone")}: ${phone}`,
        notes ? `${t("waNotes")}: ${notes}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const url = `${waHref}?text=${encodeURIComponent(text)}`;
      window.open(url, "_blank", "noopener,noreferrer");
      msg.textContent = t("waOpening");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = t("sendingOrder");

    try {
      const { error } = await db
        .from("orders")
        .insert({ product, size, quantity, name, phone, notes });

      if (error) {
        msg.textContent = t("orderError");
        msg.classList.add("is-error");
      } else {
        msg.textContent = t("orderSuccess");
        form.reset();
        if (dressInput) dressInput.value = product;
        if (qtyInput) qtyInput.value = "1";
      }
    } catch {
      msg.textContent = t("orderError");
      msg.classList.add("is-error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = t("submitOrder");
    }
  });

  // Lazy-load Three.js silk veil strictly in the Hero section after first paint
  function bootHeroSilk() {
    if (motionQuery.matches) return;
    import("./hero-silk.js")
      .then((mod) => mod.initHeroSilk())
      .catch(() => {
        // Static backdrop remains visible on load error
      });
  }

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(bootHeroSilk, { timeout: 450 });
  } else {
    window.setTimeout(bootHeroSilk, 140);
  }
})();
