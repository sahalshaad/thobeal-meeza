# Thobe Al-Meeza — Physical Shop Management Design Spec

**Date:** 2026-12-26
**Status:** Approved by user

## Intent
Extend the existing Thobe Al-Meeza Store Console (`admin.html`) into a unified Physical Shop + Online Store operations console using the existing Supabase Postgres database, with shared per-size inventory, atomic counter billing, thermal/A4 receipts, Code 128 barcode labels, returns/exchanges/cancellations, expenses with private receipt storage, daily cash closing with day lock, Owner-only profit reporting, and strict database-enforced Owner/Cashier roles.

## Hard Rules
- **Currency & Tax:** `QAR` formatted to **2 decimals** (`numeric(12,2)`). **No tax** line or calculation unless explicitly requested later.
- **No Leaks:** Public storefront (`index.html`, `/ar/`) shows `"Sold out"` (and per-size in-stock/sold-out) automatically, **never** quantities or cost prices. Cashiers **never** read costs, profit, expenses, or daily closing reports (enforced in Postgres RLS via separate Owner-only tables `variant_costs` and `sale_item_costs`).
- **Integrity:** Atomic single-transaction DB RPCs with sorted `FOR UPDATE` row locking (no overselling last item, deadlock-free) and `idempotency_key` deduplication (double-tap / retry-safe). Gapless sequential receipt numbers via locked `receipt_counters` row.
- **Immutable History:** Never delete bills (`sales`), returns, or stock movements. Cancel or return with a mandatory reason.
- **Offline Safety:** Prominent offline banner disables billing/return/close actions when disconnected. Mid-flight errors keep the same `idempotency_key` and prompt `Retry / Check status` rather than allowing duplicate re-entry.
- **Web Orders:** Shared stock deducts when the Owner sets a web order to `confirmed` (and restores if a `confirmed`/`ready` order is `cancelled`).
- **Cashier Permissions:** Billing, returns, and exchanges only (within DB-enforced `max_discount_pct` and `max_discount_qar`). Owner only handles cancellations, discount overrides, stock adjustments, costs, expenses, daily cash lock, profit reports, and staff roles.
- **Business Timezone:** `Asia/Qatar` (`UTC+03:00`).

## Screens Added (`#pos`, `#receipts`, `#inventory`, `#labels`, `#expenses`, `#daily-cash`, `#profit`, `#staff`)
See `admin.html`, `pos-ui.js`, `pos-print.js`, and `barcode.js`.

## Backup Note
Local pre-POS backup stored outside deploy root at `/Users/sahal/Downloads/thobe-al-meeza-backup-2026-12-26`.
Because `config.js` has empty `url`/`key`, take a live Supabase backup (Dashboard → Database → Backups or `pg_dump`) before running `migration_physical_shop.sql` on an existing project.
