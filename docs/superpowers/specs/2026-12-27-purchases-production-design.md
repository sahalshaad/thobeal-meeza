# Thobe Al-Meeza — Purchases & Production Design Spec

**Date:** 2026-12-27
**Status:** Approved by user

## Intent
Extend the Thobe Al-Meeza Store Console (`admin.html`) and existing Supabase Postgres schema with a **Purchases & Production** module covering suppliers, raw materials (cloth, crystals, accessories), purchases with private invoice uploads, production orders with size breakdowns, partial completion, cancellation with unused-material return, immutable stock ledgers, frozen cost-per-dress & margin snapshots, and strict role-based cost privacy (`owner` and permitted `manager`).

## Approved Defaults
1. **Supplier payments & Daily Cash:** Kept separate from shop `expenses` / `daily_closings` to avoid double-counting.
2. **Material deduction timing:** Deducted when actual `used` and `wasted` quantities are logged during cutting/stitching (unused stays accurately in stock; shortages abort atomically).

## Hard Rules
- **Currency & Tax:** `QAR` (`numeric(12,2)` for totals/margins/prices/payments, `numeric(12,4)` internally for material unit costs so small-unit crystals/grams stay accurate). **No tax.**
- **Role & Cost Privacy (Postgres RLS, row-level split):**
  - `owner`: full access to everything including costs, suppliers, purchases, production, profit, expenses, daily cash, and staff.
  - `manager` (`can_view_costs = false`): can operate `materials` (metadata + quantities), `material_stock_movements`, and `production_orders` / `production_order_lines` / `production_material_plan` / `production_material_logs` / `production_completions`. **Denied** all cost, supplier, purchase, invoice, and margin tables (`COSTS_RESTRICTED` / RLS block).
  - `manager` (`can_view_costs = true`): additionally sees `suppliers`, `material_costs`, `purchases`, `purchase_items`, `supplier_payments`, `production_material_log_costs`, `production_cost_snapshots`, `purchase-invoices` bucket, and `#production-costs`. Still cannot access Owner-only shop `expenses`, `daily_closings`, `sale_item_costs`, `profit` report, or `staff_profiles` management.
  - `cashier`: completely denied all Purchases, Materials, Production, and Cost tables.
- **Frozen Historical Costs:** Weighted moving average cost stored in `material_costs.avg_unit_cost` (`numeric(12,4)`). Each `log_production_materials` row immediately snapshots `unit_cost_snapshot` & `total_cost_snapshot` into `production_material_log_costs`. Each `complete_production_batch` allocates unallocated frozen material cost pro-rata and writes an immutable `production_cost_snapshots` row (`materials + labour + other`, `unit_cost`, `selling_price_snapshot`, `margin_qar`, `margin_pct`). Later material price changes never mutate historical batches or `sale_item_costs`.
- **Single-Stock Guarantee & Idempotency:** Every `complete_production_batch` uses an `idempotency_key` (double-tap / retry safe), locks rows in sorted order (`FOR UPDATE`), checks `completed_qty + batch_qty + cancelled_qty <= planned_qty`, adds `batch_qty` to shared `product_variants.stock_qty` **once only**, and logs `'production_in'` in `stock_movements`.
- **Cancellation:** Mandatory reason; never deletes orders or purchases. For partially completed production orders, already-completed dresses and their frozen cost snapshots remain untouched; only remaining uncompleted quantities are cancelled, and optional **unused** material returns (`prod_return`) restore stock while keeping `wasted` untouched. Purchase cancellation reverses stock only if current stock covers received quantity.
- **Private Storage:** `purchase-invoices` bucket (`public = false`, max 5 MB, `image/jpeg,image/png,image/webp,application/pdf`), RLS `can_view_costs()`, signed URLs only.
- **Units:** `metre`, `piece`, `gram` with `numeric(12,3)` stock quantities (`>= 0`). Low-stock alert when `stock_qty <= reorder_level`.
- **Auditability:** Every material stock change writes to immutable `material_stock_movements` with user, timestamp, ref, `qty_delta`, `stock_after`, and reason.

## Screens (`admin.html`, group `Purchases & Production`)
- `#suppliers`: KPI strip, search, add/edit modal, purchase/payment history modal, Record Payment.
- `#materials`: category/low-stock filters, add/edit modal, opening/adjust stock modal, cost columns gated by `can_view_costs`, immutable Material Stock Movement Log.
- `#purchases`: New Purchase multi-line form, initial payment & invoice upload, history table, signed-URL invoice viewer, Record Payment, Cancel with reason.
- `#production`: status filters, New Production Order (dress design, qty/size, planned materials with shortage preview, worker, due date, planned labour/other costs if permitted), Detail modal (stage update, Log Materials Used/Wasted, Complete Batch partial/full, Cancel Order).
- `#production-costs`: frozen cost-per-dress & margin per batch and rolled-up per dress design (`can_view_costs` only).
- `#staff`: `manager` role + `can_view_costs` checkbox.
- Login screen Test Mode: temporary **Enter as Test Manager** preview button (auto-hidden when Supabase keys exist in `config.js`) with restricted vs permitted toggle support.

## Backup Note
Local pre-module backup saved at `/Users/sahal/Downloads/thobe-al-meeza-backup-2026-12-27` (`4.0M`).
Because `config.js` has empty `url`/`key`, take a live Supabase backup (`Database → Backups` or `pg_dump`) before running `migration_purchases_production.sql` on an existing project.
