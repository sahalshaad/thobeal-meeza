/* Two-Level Categories & MOCI-Gated Offers UI Controller
   Owns:
   - #tabs: Categories & Subcategories tree (add/edit/reorder/hide/image/safe delete)
   - #pf cascading Category -> Subcategory dropdowns
   - #offers: Offers Manager (EN/AR, %/fixed QAR, Qatar time, MOCI licence, scope, banner) */
(() => {
  const ST = () => window.CAT_OFFERS_STORE;
  const STATUS_BADGE = {
    active: { label: "Active", cls: "is-shown" },
    scheduled: { label: "Scheduled", cls: "emp-badge-warn" },
    draft: { label: "Draft", cls: "" },
    ended: { label: "Ended", cls: "is-sold-out" },
  };

  let ctx = null;
  let store = null;
  let categories = [];
  let offers = [];
  let pricing = {};
  let ready = false;

  const isOwner = () => ctx?.getRole() === "owner";
  const showErr = (err) => ctx?.say(ST().friendlyErr(err), true);
  const productsList = () => ctx?.getProducts?.() || [];

  const rootCats = () =>
    categories
      .filter((c) => !c.parent_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en));

  const childCats = (parentId) =>
    categories
      .filter((c) => c.parent_id === parentId)
      .sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en));

  function productCountForCat(cat) {
    const prods = productsList();
    return prods.filter((p) => {
      if (cat.parent_id) return p.subcategory_id === cat.id;
      return p.category_id === cat.id || (!p.category_id && String(p.category || "").toLowerCase() === cat.name_en.toLowerCase());
    }).length;
  }

  function syncProductFormCategories(selectedCatId = null, selectedSubId = null) {
    const catSel = $("#pf-cat-id");
    const subSel = $("#pf-sub-id");
    const legacyHidden = $("#pf-cat");
    if (!catSel) return;

    const roots = rootCats();
    const curCat = selectedCatId !== null ? String(selectedCatId || "") : String(catSel.value || "");
    catSel.innerHTML =
      (roots.length ? `<option value="">Select a category…</option>` : `<option value="">Add a category first</option>`) +
      roots.map((c) => `<option value="${esc(c.id)}">${esc(c.name_en)}${c.name_ar ? ` (${esc(c.name_ar)})` : ""}${c.active ? "" : " [hidden]"}</option>`).join("");
    catSel.value = curCat;

    const chosenRoot = roots.find((c) => c.id === catSel.value);
    if (legacyHidden) legacyHidden.value = chosenRoot ? chosenRoot.name_en : "";

    if (subSel) {
      const subs = chosenRoot ? childCats(chosenRoot.id) : [];
      const curSub = selectedSubId !== null ? String(selectedSubId || "") : String(subSel.value || "");
      subSel.innerHTML =
        `<option value="">${subs.length ? "None (parent category only)" : "No subcategories"}</option>` +
        subs.map((s) => `<option value="${esc(s.id)}">${esc(s.name_en)}${s.name_ar ? ` (${esc(s.name_ar)})` : ""}${s.active ? "" : " [hidden]"}</option>`).join("");
      subSel.value = subs.some((s) => s.id === curSub) ? curSub : "";
      subSel.disabled = subs.length === 0;
    }
  }

  function syncCategoryParentSelect(excludeId = "") {
    const sel = $("#co-cat-parent");
    if (!sel) return;
    const prev = sel.value;
    const roots = rootCats().filter((c) => c.id !== excludeId);
    sel.innerHTML =
      `<option value="">Top-level Category</option>` +
      roots.map((c) => `<option value="${esc(c.id)}">Subcategory of ${esc(c.name_en)}</option>`).join("");
    sel.value = roots.some((c) => c.id === prev) ? prev : "";
  }

  function renderCategoriesTree() {
    const tbl = $("#co-cats-table");
    if (!tbl || !isOwner()) return;
    syncCategoryParentSelect($("#co-cat-form")?.elements?.id?.value || "");
    const roots = rootCats();

    if (!roots.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No categories yet. Add your first category above.</td></tr></tbody>`;
      return;
    }

    const rows = [];
    roots.forEach((root, ri) => {
      const subs = childCats(root.id);
      const count = productCountForCat(root);
      rows.push(`<tr class="co-cat-root-row">
        <td>${root.image_url ? `<img class="admin-thumb" src="${esc(root.image_url)}" alt="${esc(root.name_en)}">` : `<div class="admin-thumb" aria-hidden="true"></div>`}</td>
        <td><strong>${esc(root.name_en)}</strong>${root.name_ar ? `<br><span dir="rtl" lang="ar">${esc(root.name_ar)}</span>` : ""}<br><code class="emp-code">/${esc(root.slug)}</code></td>
        <td><span class="admin-badge is-shown">Category</span></td>
        <td class="admin-nowrap">${count} product${count === 1 ? "" : "s"} &middot; ${subs.length} sub</td>
        <td><span class="admin-badge ${root.active ? "is-shown" : "is-sold-out"}">${root.active ? "Visible" : "Hidden"}</span></td>
        <td><div class="admin-row-actions admin-row-actions--compact">
          <button type="button" class="btn-outline" data-co-add-sub="${esc(root.id)}">+ Add sub</button>
          <button type="button" class="btn-outline" data-co-move="up" data-co-id="${esc(root.id)}" ${ri === 0 ? "disabled" : ""} aria-label="Move up">&uarr;</button>
          <button type="button" class="btn-outline" data-co-move="down" data-co-id="${esc(root.id)}" ${ri === roots.length - 1 ? "disabled" : ""} aria-label="Move down">&darr;</button>
          <button type="button" class="btn-outline" data-co-edit="${esc(root.id)}">Edit</button>
          <button type="button" class="btn-outline" data-co-toggle="${esc(root.id)}">${root.active ? "Hide" : "Show"}</button>
          <button type="button" class="btn-outline" data-co-del="${esc(root.id)}">Delete</button>
        </div></td>
      </tr>`);

      subs.forEach((sub, si) => {
        const subCount = productCountForCat(sub);
        rows.push(`<tr class="co-cat-sub-row">
          <td>${sub.image_url ? `<img class="admin-thumb" src="${esc(sub.image_url)}" alt="${esc(sub.name_en)}">` : `<div class="admin-thumb" aria-hidden="true"></div>`}</td>
          <td style="padding-inline-start:1.85rem">&rdsh; <strong>${esc(sub.name_en)}</strong>${sub.name_ar ? `<br><span dir="rtl" lang="ar">${esc(sub.name_ar)}</span>` : ""}<br><code class="emp-code">/${esc(root.slug)}/${esc(sub.slug)}</code></td>
          <td><span class="admin-badge">Subcategory</span></td>
          <td class="admin-nowrap">${subCount} product${subCount === 1 ? "" : "s"}</td>
          <td><span class="admin-badge ${sub.active ? "is-shown" : "is-sold-out"}">${sub.active ? "Visible" : "Hidden"}</span></td>
          <td><div class="admin-row-actions admin-row-actions--compact">
            <button type="button" class="btn-outline" data-co-move="up" data-co-id="${esc(sub.id)}" ${si === 0 ? "disabled" : ""} aria-label="Move up">&uarr;</button>
            <button type="button" class="btn-outline" data-co-move="down" data-co-id="${esc(sub.id)}" ${si === subs.length - 1 ? "disabled" : ""} aria-label="Move down">&darr;</button>
            <button type="button" class="btn-outline" data-co-edit="${esc(sub.id)}">Edit</button>
            <button type="button" class="btn-outline" data-co-toggle="${esc(sub.id)}">${sub.active ? "Hide" : "Show"}</button>
            <button type="button" class="btn-outline" data-co-del="${esc(sub.id)}">Delete</button>
          </div></td>
        </tr>`);
      });
    });

    tbl.innerHTML =
      `<thead><tr><th>Image</th><th>Name / Slug</th><th>Level</th><th>Usage</th><th>Visibility</th><th>Actions</th></tr></thead><tbody>${rows.join("")}</tbody>`;
  }

  function offerScopeLabel(o) {
    if (o.scope_type === "products") {
      const n = (o.product_ids || []).length;
      return `${n} product${n === 1 ? "" : "s"}`;
    }
    const c = categories.find((x) => x.id === o.scope_category_id);
    if (!c) return o.scope_type;
    if (o.scope_type === "subcategory") {
      const parent = categories.find((x) => x.id === c.parent_id);
      return `Sub: ${parent ? parent.name_en + " / " : ""}${c.name_en}`;
    }
    return `Category: ${c.name_en}`;
  }

  function renderOffers() {
    const tbl = $("#co-offers-table");
    if (!tbl || !isOwner()) return;

    const counts = { active: 0, scheduled: 0, draft: 0, ended: 0 };
    offers.forEach((o) => {
      counts[o.effective_status] = (counts[o.effective_status] || 0) + 1;
    });
    if ($("#co-off-stat-active")) $("#co-off-stat-active").textContent = String(counts.active);
    if ($("#co-off-stat-sched")) $("#co-off-stat-sched").textContent = String(counts.scheduled);
    if ($("#co-off-stat-draft")) $("#co-off-stat-draft").textContent = String(counts.draft);
    if ($("#co-off-stat-ended")) $("#co-off-stat-ended").textContent = String(counts.ended);

    if (!offers.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No offers created yet. Click "+ New offer" to create one.</td></tr></tbody>`;
      return;
    }

    tbl.innerHTML =
      `<thead><tr><th>Offer</th><th>Discount</th><th>Scope</th><th>Qatar Time Window</th><th>MOCI Licence</th><th>Live Status</th><th>Actions</th></tr></thead><tbody>` +
      offers
        .map((o) => {
          const st = STATUS_BADGE[o.effective_status] || STATUS_BADGE.draft;
          const disc = o.discount_type === "percent" ? `${Number(o.discount_value)}% off` : `QAR ${Number(o.discount_value).toFixed(2)} off`;
          return `<tr>
            <td><strong>${esc(o.name_en)}</strong>${o.name_ar ? `<br><span dir="rtl" lang="ar">${esc(o.name_ar)}</span>` : ""}</td>
            <td class="admin-nowrap" dir="ltr"><strong>${esc(disc)}</strong></td>
            <td>${esc(offerScopeLabel(o))}</td>
            <td class="admin-nowrap" dir="ltr"><small>${esc(ST().formatQatar(o.starts_at))}<br>&rarr; ${esc(ST().formatQatar(o.ends_at))}</small></td>
            <td class="admin-nowrap">${o.moci_licence_no ? `<code class="emp-code">${esc(o.moci_licence_no)}</code>` : `<span style="color:#9e2a2b">Missing</span>`}</td>
            <td><span class="admin-badge ${st.cls}">${esc(st.label)}</span></td>
            <td><div class="admin-row-actions admin-row-actions--compact">
              <button type="button" class="btn-outline" data-co-off-edit="${esc(o.id)}">Edit</button>
              <button type="button" class="btn-outline" data-co-off-del="${esc(o.id)}">Delete</button>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function syncOfferScopeUI(scopeType, scopeCatId = "", selectedProdIds = []) {
    const prodBox = $("#co-off-products-box");
    const catBox = $("#co-off-cat-box");
    const catSel = $("#co-off-scope-cat");
    if (prodBox) prodBox.hidden = scopeType !== "products";
    if (catBox) catBox.hidden = scopeType === "products";

    if (catSel && scopeType !== "products") {
      const list = scopeType === "subcategory"
        ? categories.filter((c) => Boolean(c.parent_id))
        : rootCats();
      catSel.innerHTML =
        `<option value="">Select ${scopeType}…</option>` +
        list.map((c) => {
          const parent = c.parent_id ? categories.find((p) => p.id === c.parent_id) : null;
          const label = parent ? `${parent.name_en} / ${c.name_en}` : c.name_en;
          return `<option value="${esc(c.id)}">${esc(label)}</option>`;
        }).join("");
      catSel.value = scopeCatId || "";
    }

    if (prodBox) {
      const chosenSet = new Set(selectedProdIds || []);
      const prods = productsList();
      prodBox.innerHTML = prods.length
        ? prods.map((p) => `<label class="admin-check co-off-prod-check"><input type="checkbox" name="offer_product_id" value="${esc(p.id)}" ${chosenSet.has(p.id) ? "checked" : ""}><span>${esc(p.name)} (${p.price !== null && p.price !== undefined ? `QAR ${Number(p.price).toFixed(2)}` : "No price"})</span></label>`).join("")
        : `<p style="margin:0;font-size:0.78rem;color:var(--ink-muted)">No products added yet.</p>`;
    }
  }

  let offerPreviewObjUrl = "";
  function renderOfferBannerPreview(urlOverride = null) {
    const f = $("#co-off-form");
    const wrap = $("#co-bf-preview-wrap");
    const img = $("#co-bf-preview");
    if (!f || !wrap || !img) return;
    if (offerPreviewObjUrl && urlOverride === null) {
      URL.revokeObjectURL(offerPreviewObjUrl);
      offerPreviewObjUrl = "";
    }
    const url = urlOverride !== null ? urlOverride : (f.elements.banner_image_url?.value || "").trim();
    if (!url) {
      wrap.hidden = true;
      img.removeAttribute("src");
      return;
    }
    img.src = url;
    wrap.hidden = false;
  }

  function openOfferModal(offer = null) {
    const f = $("#co-off-form");
    if (!f) return;
    f.reset();
    $("#co-off-dlg-title").textContent = offer ? `Edit ${offer.name_en}` : "New offer";
    f.elements.id.value = offer?.id || "";
    f.elements.name_en.value = offer?.name_en || "";
    f.elements.name_ar.value = offer?.name_ar || "";
    f.elements.discount_type.value = offer?.discount_type || "percent";
    f.elements.discount_value.value = offer ? offer.discount_value : "";
    const nowIso = new Date().toISOString();
    const weekIso = new Date(Date.now() + 7 * 86400000).toISOString();
    f.elements.starts_at.value = ST().toQatarInput(offer?.starts_at || nowIso);
    f.elements.ends_at.value = ST().toQatarInput(offer?.ends_at || weekIso);
    f.elements.moci_licence_no.value = offer?.moci_licence_no || "";
    f.elements.status.value = offer?.status || "draft";
    f.elements.scope_type.value = offer?.scope_type || "products";
    f.elements.banner_title_en.value = offer?.banner_title_en || "";
    f.elements.banner_title_ar.value = offer?.banner_title_ar || "";
    f.elements.banner_sub_en.value = offer?.banner_sub_en || "";
    f.elements.banner_sub_ar.value = offer?.banner_sub_ar || "";
    f.elements.banner_image_url.value = offer?.banner_image_url || "";
    renderOfferBannerPreview();
    syncOfferScopeUI(f.elements.scope_type.value, offer?.scope_category_id || "", offer?.product_ids || []);
    $("#co-off-dlg")?.showModal();
  }

  async function refresh() {
    if (!store || !isOwner()) return;
    try {
      const res = await store.loadAll();
      categories = res.categories;
      offers = res.offers;
      pricing = res.pricing;
      renderCategoriesTree();
      renderOffers();
      syncProductFormCategories();
    } catch (err) {
      showErr(err);
    }
  }

  function bindEvents() {
    // Cascading Category -> Subcategory in Add/Edit Dress form
    $("#pf-cat-id")?.addEventListener("change", () => syncProductFormCategories());

    // Category form submit
    $("#co-cat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = $("#co-cat-save-btn");
      if (btn) btn.disabled = true;
      try {
        let imageUrl = f.elements.image_url.value.trim();
        const file = f.elements.image_file?.files?.[0];
        if (file) {
          imageUrl = await store.uploadImage(file, "categories");
          f.elements.image_url.value = imageUrl;
          f.elements.image_file.value = "";
        }
        const id = f.elements.id.value || null;
        await store.saveCategory(
          {
            id,
            parent_id: f.elements.parent_id.value || null,
            name_en: f.elements.name_en.value,
            name_ar: f.elements.name_ar.value,
            slug: f.elements.slug.value,
            image_url: imageUrl,
            active: f.elements.active.checked,
          },
          categories
        );
        f.reset();
        f.elements.id.value = "";
        $("#co-cat-form-heading").textContent = "Add Category or Subcategory";
        if (btn) btn.textContent = "+ Save category";
        ctx?.say(id ? "Category updated." : "Category saved.");
        await refresh();
        if (ctx?.reloadStore) await ctx.reloadStore();
      } catch (err) {
        showErr(err);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#co-cat-form")?.addEventListener("reset", () => {
      $("#co-cat-form").elements.id.value = "";
      $("#co-cat-form-heading").textContent = "Add Category or Subcategory";
      if ($("#co-cat-save-btn")) $("#co-cat-save-btn").textContent = "+ Save category";
      syncCategoryParentSelect("");
    });

    // Category table actions (reorder, edit, hide/show, delete)
    $("#co-cats-table")?.addEventListener("click", async (e) => {
      const addSubBtn = e.target.closest("[data-co-add-sub]");
      const moveBtn = e.target.closest("[data-co-move]");
      const editBtn = e.target.closest("[data-co-edit]");
      const togBtn = e.target.closest("[data-co-toggle]");
      const delBtn = e.target.closest("[data-co-del]");

      try {
        if (addSubBtn) {
          const parent = categories.find((c) => c.id === addSubBtn.dataset.coAddSub);
          if (!parent) return;
          const f = $("#co-cat-form");
          if (!f) return;
          f.reset();
          f.elements.id.value = "";
          syncCategoryParentSelect("");
          f.elements.parent_id.value = parent.id;
          $("#co-cat-form-heading").textContent = `Add subcategory under ${parent.name_en}`;
          if ($("#co-cat-save-btn")) $("#co-cat-save-btn").textContent = "+ Save subcategory";
          f.scrollIntoView({ behavior: "smooth", block: "start" });
          f.elements.name_en.focus();
          return;
        }
        if (moveBtn) {
          const cat = categories.find((c) => c.id === moveBtn.dataset.coId);
          if (!cat) return;
          const siblings = cat.parent_id ? childCats(cat.parent_id) : rootCats();
          const idx = siblings.findIndex((c) => c.id === cat.id);
          const swapIdx = moveBtn.dataset.coMove === "up" ? idx - 1 : idx + 1;
          if (swapIdx < 0 || swapIdx >= siblings.length) return;
          const ordered = siblings.map((c) => c.id);
          [ordered[idx], ordered[swapIdx]] = [ordered[swapIdx], ordered[idx]];
          await store.reorderCategories(ordered);
          ctx?.say("Category order updated.");
          await refresh();
          return;
        }
        if (editBtn) {
          const cat = categories.find((c) => c.id === editBtn.dataset.coEdit);
          if (!cat) return;
          const f = $("#co-cat-form");
          f.elements.id.value = cat.id;
          syncCategoryParentSelect(cat.id);
          f.elements.parent_id.value = cat.parent_id || "";
          f.elements.name_en.value = cat.name_en;
          f.elements.name_ar.value = cat.name_ar || "";
          f.elements.slug.value = cat.slug;
          f.elements.image_url.value = cat.image_url || "";
          f.elements.active.checked = cat.active !== false;
          $("#co-cat-form-heading").textContent = `Edit ${cat.name_en}`;
          $("#co-cat-save-btn").textContent = "Update category";
          f.elements.name_en.focus();
          return;
        }
        if (togBtn) {
          const cat = categories.find((c) => c.id === togBtn.dataset.coToggle);
          if (!cat) return;
          await store.setCategoryActive(cat.id, !cat.active);
          ctx?.say(cat.active ? "Category hidden from storefront." : "Category visible on storefront.");
          await refresh();
          return;
        }
        if (delBtn) {
          if (delBtn.textContent === "Delete") {
            delBtn.textContent = "Confirm delete";
            return;
          }
          await store.deleteCategory(delBtn.dataset.coDel);
          ctx?.say("Category deleted.");
          await refresh();
          return;
        }
      } catch (err) {
        if (delBtn) delBtn.textContent = "Delete";
        showErr(err);
      }
    });

    // Offers actions
    $("#co-add-offer-btn")?.addEventListener("click", () => openOfferModal(null));
    $("#co-off-close")?.addEventListener("click", () => $("#co-off-dlg")?.close());
    $("#co-off-form")?.elements?.scope_type?.addEventListener("change", (e) => {
      syncOfferScopeUI(e.target.value, "", []);
    });
    $("#co-bf-url")?.addEventListener("input", () => renderOfferBannerPreview());
    $("#co-bf-file")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return renderOfferBannerPreview();
      if (offerPreviewObjUrl) URL.revokeObjectURL(offerPreviewObjUrl);
      offerPreviewObjUrl = URL.createObjectURL(file);
      renderOfferBannerPreview(offerPreviewObjUrl);
    });
    $("#co-bf-clear")?.addEventListener("click", () => {
      const f = $("#co-off-form");
      if (!f) return;
      f.elements.banner_image_url.value = "";
      if (f.elements.banner_image_file) f.elements.banner_image_file.value = "";
      renderOfferBannerPreview("");
    });
    $("#co-off-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = $("#co-off-save-btn");
      if (btn) btn.disabled = true;
      try {
        let bannerUrl = f.elements.banner_image_url.value.trim();
        const file = f.elements.banner_image_file?.files?.[0];
        if (file) {
          bannerUrl = await store.uploadImage(file, "offers");
          f.elements.banner_image_url.value = bannerUrl;
          f.elements.banner_image_file.value = "";
        }
        const selectedProds = [...f.querySelectorAll('input[name="offer_product_id"]:checked')].map((i) => i.value);
        await store.saveOffer({
          id: f.elements.id.value || null,
          name_en: f.elements.name_en.value,
          name_ar: f.elements.name_ar.value,
          discount_type: f.elements.discount_type.value,
          discount_value: f.elements.discount_value.value,
          starts_at: ST().fromQatarInput(f.elements.starts_at.value),
          ends_at: ST().fromQatarInput(f.elements.ends_at.value),
          moci_licence_no: f.elements.moci_licence_no.value,
          status: f.elements.status.value,
          scope_type: f.elements.scope_type.value,
          scope_category_id: f.elements.scope_category_id?.value || null,
          product_ids: selectedProds,
          banner_title_en: f.elements.banner_title_en.value,
          banner_title_ar: f.elements.banner_title_ar.value,
          banner_sub_en: f.elements.banner_sub_en.value,
          banner_sub_ar: f.elements.banner_sub_ar.value,
          banner_image_url: bannerUrl,
        });
        $("#co-off-dlg")?.close();
        ctx?.say("Offer saved. Prices update automatically on website and POS in Qatar time.");
        await refresh();
      } catch (err) {
        showErr(err);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#co-offers-table")?.addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-co-off-edit]");
      const delBtn = e.target.closest("[data-co-off-del]");
      try {
        if (editBtn) {
          openOfferModal(offers.find((o) => o.id === editBtn.dataset.coOffEdit));
        } else if (delBtn) {
          if (delBtn.textContent === "Delete") {
            delBtn.textContent = "Confirm delete";
            return;
          }
          await store.deleteOffer(delBtn.dataset.coOffDel);
          ctx?.say("Offer deleted.");
          await refresh();
        }
      } catch (err) {
        showErr(err);
      }
    });
  }

  window.CAT_OFFERS_UI = {
    init(adminCtx) {
      ctx = adminCtx;
      store = ST()?.create(ctx) || null;
      if (!store) return null;
      bindEvents();
      return {
        refresh,
        syncProductFormCategories,
        getPricing: () => pricing,
      };
    },
  };
})();
