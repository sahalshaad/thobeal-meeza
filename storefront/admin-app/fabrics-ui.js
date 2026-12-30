/* Public Fabric Showcase CMS UI Controller (#fabrics) */
(() => {
  const CAT_OPTIONS = [
    ["silk", "Silk"],
    ["crepe", "Crepe"],
    ["linen", "Linen"],
    ["chiffon", "Chiffon"],
    ["cotton", "Cotton"],
    ["lace", "Lace"],
    ["embroidered", "Embroidered"],
    ["other", "Other"],
  ];

  let ctx = null;
  let store = null;
  let fabrics = [];
  let materials = [];
  let bound = false;

  const fmtQar = (v) => (v === null || v === undefined || v === "" ? "—" : `QAR ${Number(v).toFixed(2)} / m`);

  function renderMaterialsSelect(selectedId = "") {
    const sel = $("#fab-material-id");
    if (!sel) return;
    sel.innerHTML =
      `<option value="">None — standalone showcase fabric</option>` +
      materials
        .map((m) => `<option value="${esc(m.id)}">${esc(m.name)}${m.category ? ` (${esc(m.category)})` : ""}</option>`)
        .join("");
    sel.value = selectedId || "";
  }

  function renderTable() {
    const table = $("#fab-table");
    if (!table) return;
    if (!fabrics.length) {
      table.innerHTML = `<tbody><tr><td class="admin-empty">No fabrics added to the website showcase yet. Use the form above to add fabrics (costs &amp; supplier details are never shown publicly).</td></tr></tbody>`;
      return;
    }
    table.innerHTML =
      `<thead><tr><th>Fabric</th><th>Category</th><th>Color</th><th>Price / m</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      fabrics
        .map((f, idx) => {
          const thumb = f.image_url
            ? `<img src="${esc(f.image_url)}" alt="" style="width:44px;height:36px;object-fit:cover;border-radius:6px;flex-shrink:0">`
            : "";
          const badge = !f.active
            ? `<span class="admin-pill-btn">Hidden</span>`
            : f.available
            ? `<span class="admin-pill-btn" style="background:var(--ink);color:#fff">Available</span>`
            : `<span class="admin-pill-btn">Out of stock</span>`;
          return `<tr>
            <td><div style="display:flex;align-items:center;gap:0.65rem">${thumb}<div><strong>${esc(f.name_en)}</strong>${f.name_ar ? `<div dir="rtl" style="font-size:0.76rem;color:var(--ink-muted)">${esc(f.name_ar)}</div>` : ""}</div></div></td>
            <td>${esc(f.category)}</td>
            <td>${esc(f.color_en || f.color_ar || "—")}</td>
            <td dir="ltr">${esc(fmtQar(f.price_per_meter_qar))}</td>
            <td>${badge}</td>
            <td><div class="admin-row-actions">
              <button type="button" class="btn-outline" data-fab-edit="${idx}">Edit</button>
              <button type="button" class="btn-outline" data-fab-del="${esc(f.id)}">Delete</button>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function resetForm() {
    const form = $("#fab-form");
    if (!form) return;
    form.reset();
    field(form, "id").value = "";
    field(form, "available").checked = true;
    field(form, "active").checked = true;
    field(form, "sort_order").value = "10";
    renderMaterialsSelect("");
    const h = $("#fab-form-heading");
    if (h) h.textContent = "Add Fabric Option";
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    const catSel = $("#fab-category");
    if (catSel && !catSel.options.length) {
      catSel.innerHTML = CAT_OPTIONS.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
    }

    $("#fab-form")?.addEventListener("reset", () => {
      const idEl = field($("#fab-form"), "id");
      if (idEl) idEl.value = "";
      const h = $("#fab-form-heading");
      if (h) h.textContent = "Add Fabric Option";
    });

    $("#fab-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!store) return;
      const form = e.target;
      const btn = $("#fab-save-btn");
      if (btn) btn.disabled = true;
      try {
        let imageUrl = field(form, "image_url").value.trim();
        const file = field(form, "image_file")?.files?.[0];
        if (file) {
          imageUrl = await store.uploadImage(file);
          field(form, "image_url").value = imageUrl;
          field(form, "image_file").value = "";
        }
        await store.save({
          id: field(form, "id").value || null,
          material_id: field(form, "material_id")?.value || null,
          name_en: field(form, "name_en").value,
          name_ar: field(form, "name_ar").value,
          category: field(form, "category").value,
          color_en: field(form, "color_en").value,
          color_ar: field(form, "color_ar").value,
          description_en: field(form, "description_en").value,
          description_ar: field(form, "description_ar").value,
          price_per_meter_qar: field(form, "price_per_meter_qar").value,
          image_url: imageUrl,
          sort_order: field(form, "sort_order").value,
          available: field(form, "available").checked,
          active: field(form, "active").checked,
        });
        ctx?.say?.("Fabric option saved.");
        resetForm();
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not save fabric option.", true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#fab-table")?.addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-fab-edit]");
      const delBtn = e.target.closest("[data-fab-del]");

      if (editBtn) {
        const f = fabrics[Number(editBtn.dataset.fabEdit)];
        const form = $("#fab-form");
        if (!f || !form) return;
        field(form, "id").value = f.id;
        field(form, "name_en").value = f.name_en || "";
        field(form, "name_ar").value = f.name_ar || "";
        field(form, "category").value = f.category || "silk";
        field(form, "color_en").value = f.color_en || "";
        field(form, "color_ar").value = f.color_ar || "";
        field(form, "description_en").value = f.description_en || "";
        field(form, "description_ar").value = f.description_ar || "";
        field(form, "price_per_meter_qar").value = f.price_per_meter_qar ?? "";
        field(form, "image_url").value = f.image_url || "";
        field(form, "sort_order").value = f.sort_order ?? 10;
        field(form, "available").checked = f.available !== false;
        field(form, "active").checked = f.active !== false;
        renderMaterialsSelect(f.material_id || "");
        const h = $("#fab-form-heading");
        if (h) h.textContent = "Edit Fabric Option";
        field(form, "name_en").focus();
        return;
      }

      if (delBtn) {
        if (delBtn.textContent === "Delete") {
          delBtn.textContent = "Confirm delete";
          return;
        }
        try {
          await store.remove(delBtn.dataset.fabDel);
          ctx?.say?.("Fabric option deleted.");
          await refresh();
        } catch (err) {
          ctx?.say?.(err?.message || "Could not delete fabric option.", true);
        }
      }
    });
  }

  async function refresh() {
    if (!store) return;
    const role = ctx?.getRole?.();
    if (!["owner", "manager"].includes(role)) return;
    try {
      const data = await store.loadAll();
      fabrics = data.fabrics || [];
      materials = data.materials || [];
      renderMaterialsSelect(field($("#fab-form"), "material_id")?.value || "");
      renderTable();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load fabrics.", true);
    }
  }

  window.FABRICS_UI = {
    init(nextCtx) {
      ctx = nextCtx;
      store = window.FABRICS_STORE?.create?.() || null;
      bindOnce();
      return { refresh };
    },
  };
})();
