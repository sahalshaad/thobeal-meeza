/* Customer Reviews Moderation UI Controller (#reviews) */
(() => {
  let ctx = null;
  let store = null;
  let reviews = [];
  let statusFilter = "";
  let bound = false;

  const stars = (n) => "★".repeat(Math.max(1, Math.min(5, Number(n || 0)))) + "☆".repeat(Math.max(0, 5 - Number(n || 0)));

  function syncBadge() {
    const el = $("#nav-reviews-pending-count");
    if (!el) return;
    const n = reviews.filter((r) => r.status === "pending").length;
    el.textContent = String(n);
    el.hidden = n === 0;
  }

  function renderProductOptions() {
    const sel = $("#rev-product-id");
    if (!sel) return;
    const list = ctx?.getProducts?.() || [];
    const cur = sel.value;
    sel.innerHTML =
      `<option value="">General atelier / service review</option>` +
      list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    sel.value = cur || "";
  }

  function renderTable() {
    const tbl = $("#rev-table");
    if (!tbl) return;
    const list = statusFilter ? reviews.filter((r) => r.status === statusFilter) : reviews;
    if (!list.length) {
      tbl.innerHTML = `<tbody><tr><td class="admin-empty">No reviews in this view yet. Real client submissions from the website appear here as <strong>Pending</strong> for approval.</td></tr></tbody>`;
      return;
    }
    const prodsById = Object.fromEntries((ctx?.getProducts?.() || []).map((p) => [p.id, p.name]));
    tbl.innerHTML =
      `<thead><tr><th>Client</th><th>Design / Service</th><th>Rating</th><th>Review</th><th>Status</th><th>Actions</th></tr></thead><tbody>` +
      list
        .map((r) => {
          const target = r.product_id ? prodsById[r.product_id] || "Linked design" : "Overall service";
          const stBadge =
            r.status === "approved"
              ? `<span class="admin-pill-btn" style="background:var(--ink);color:#fff">Approved</span>`
              : r.status === "rejected"
              ? `<span class="admin-pill-btn">Hidden</span>`
              : `<span class="admin-pill-btn" style="background:#f5f5f3;border:1px solid var(--line-strong)">Pending</span>`;
          return `<tr>
            <td><strong>${esc(r.reviewer_name)}</strong>${r.verified_visit ? `<div style="font-size:0.7rem;color:var(--ink-muted)">Verified client</div>` : ""}</td>
            <td><div>${esc(target)}</div><small style="color:var(--ink-muted)">${esc(r.service_tag)}</small></td>
            <td style="white-space:nowrap">${stars(r.rating)} <small>(${Number(r.rating)})</small></td>
            <td style="max-width:300px">${r.title ? `<div><strong>${esc(r.title)}</strong></div>` : ""}<div style="font-size:0.8rem;color:var(--ink-muted)">${esc(r.comment)}</div></td>
            <td>${stBadge}</td>
            <td><div class="admin-row-actions">
              ${r.status !== "approved" ? `<button type="button" class="btn-solid" data-rev-status="approved" data-rev-id="${esc(r.id)}" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.7rem">Approve</button>` : ""}
              ${r.status !== "rejected" ? `<button type="button" class="btn-outline" data-rev-status="rejected" data-rev-id="${esc(r.id)}" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.7rem">Hide</button>` : ""}
              <button type="button" class="btn-outline" data-rev-verify="${esc(r.id)}" data-rev-v="${r.verified_visit ? "0" : "1"}" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.7rem">${r.verified_visit ? "Unverify" : "Verify"}</button>
              <button type="button" class="btn-outline" data-rev-del="${esc(r.id)}" style="min-height:30px;padding:0.2rem 0.65rem;font-size:0.7rem">Delete</button>
            </div></td>
          </tr>`;
        })
        .join("") +
      `</tbody>`;
  }

  function bindOnce() {
    if (bound) return;
    bound = true;

    $("#rev-filters")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rev-fstatus]");
      if (!btn) return;
      statusFilter = btn.dataset.revFstatus || "";
      document.querySelectorAll("[data-rev-fstatus]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      renderTable();
    });

    $("#rev-manual-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!store) return;
      const form = e.target;
      const btn = $("#rev-save-btn");
      if (btn) btn.disabled = true;
      try {
        await store.createManual({
          product_id: field(form, "product_id")?.value || null,
          reviewer_name: field(form, "reviewer_name").value,
          rating: field(form, "rating").value,
          service_tag: field(form, "service_tag").value,
          title: field(form, "title").value,
          comment: field(form, "comment").value,
          verified_visit: field(form, "verified_visit").checked,
          status: "approved",
        });
        form.reset();
        field(form, "rating").value = "5";
        field(form, "verified_visit").checked = true;
        ctx?.say?.("Verified review published.");
        await refresh();
      } catch (err) {
        ctx?.say?.(err?.message || "Could not save review.", true);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $("#rev-table")?.addEventListener("click", async (e) => {
      const stBtn = e.target.closest("[data-rev-status]");
      const vfBtn = e.target.closest("[data-rev-verify]");
      const delBtn = e.target.closest("[data-rev-del]");

      if (stBtn) {
        try {
          await store.setStatus(stBtn.dataset.revId, stBtn.dataset.revStatus);
          ctx?.say?.(stBtn.dataset.revStatus === "approved" ? "Review approved." : "Review hidden.");
          await refresh();
        } catch (err) {
          ctx?.say?.(err?.message || "Could not update review.", true);
        }
        return;
      }

      if (vfBtn) {
        const id = vfBtn.dataset.revVerify;
        const r = reviews.find((x) => x.id === id);
        if (!r) return;
        try {
          await store.setStatus(id, r.status, vfBtn.dataset.revV === "1");
          ctx?.say?.("Verification badge updated.");
          await refresh();
        } catch (err) {
          ctx?.say?.(err?.message || "Could not update badge.", true);
        }
        return;
      }

      if (delBtn) {
        if (delBtn.textContent === "Delete") {
          delBtn.textContent = "Confirm delete";
          return;
        }
        try {
          await store.remove(delBtn.dataset.revDel);
          ctx?.say?.("Review deleted.");
          await refresh();
        } catch (err) {
          ctx?.say?.(err?.message || "Could not delete review.", true);
        }
      }
    });
  }

  async function refresh() {
    if (!store) return;
    const role = ctx?.getRole?.();
    if (!["owner", "manager"].includes(role)) return;
    try {
      reviews = await store.loadAll();
      renderProductOptions();
      syncBadge();
      renderTable();
    } catch (err) {
      ctx?.say?.(err?.message || "Could not load reviews.", true);
    }
  }

  window.REVIEWS_UI = {
    init(nextCtx) {
      ctx = nextCtx;
      store = window.REVIEWS_STORE?.create?.() || null;
      bindOnce();
      return { refresh };
    },
  };
})();
