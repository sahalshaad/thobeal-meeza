# Thobe Al-Meeza — Custom Tailoring Shop Pivot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert Thobe Al-Meeza's storefront copy/sections and extend its Supabase + Admin ERP/CRM from a ready-made shop into a full custom women's tailoring shop, preserving the existing luxury website UI design and executing one independently testable phase at a time.

**Architecture:** Reuse ~75–80% of the existing Next.js 15 storefront (`storefront/src/`), static vanilla-JS Admin console (`storefront/admin-app/`), and Supabase Postgres backend (`supabase/migrations/`). Keep all existing tables (`products`, `categories`, `offers`, `customers`, `customer_enquiries`, `materials`, `suppliers`, `purchases`, `sales`, `expenses`, `daily_closings`, `employees`, `attendance_logs`, `leave_requests`, `salary_records`, `online_orders`) intact and add only non-destructive columns, tailoring tables, private photo storage, and tightly scoped RPCs.

**Tech Stack:** Next.js 15.5 (App Router, TypeScript, EN/AR RTL), Vanilla JS/HTML/CSS Admin Console (`storefront/admin-app/`), Supabase Postgres + Auth + RLS + Storage (Asia/Qatar timezone, QAR currency, zero tax).

**Spec:** User requirements checklist (Website: 10 items, Admin ERP/CRM: 16 items) captured in conversation `d5af7cca-5f7d-4209-8f4e-0f60206acc2e` (2026-12-30) and continuation context `a5b130d4-a89b-41c2-a653-515b2647de20` (2026-12-29).

## Global Constraints

- **Preserve Website UI Design:** Do NOT redesign `globals.css`, colors, typography, card geometry, pill buttons, header, footer, or hero layout. Only update EN/AR content, swap ready-made labels to tailoring labels, and add new sections/pages strictly reusing existing tokens and component classes (`.lux-section`, `.lux-card`, `.ecom-card`, `.lux-pill-btn`, `.field-grid`).
- **One Phase at a Time:** Complete, verify, and get user sign-off on each phase before starting the next. Never implement multiple phases in one shot.
- **No Unrequested Git Push:** Only commit/push/deploy when explicitly requested by the user.
- **Non-Destructive Database Changes:** Back up schema + data into `backups/` before the first migration. Never drop or rename live columns/tables used by existing screens. Create new migrations via `supabase migration new <name>` so timestamps match CLI history.
- **Currency & Timezone:** `QAR` (`numeric(12,2)` totals, `numeric(12,4)` unit costs), no tax, `Asia/Qatar` business dates.
- **Strict Security & RLS:**
  - Enable RLS on every table in `public`. Use `TO authenticated` / `TO anon` clauses (never deprecated `auth.role()`).
  - Never expose `materials` cost/supplier data, `customer_measurements`, `tailoring_orders`, `tailoring_alterations`, `tailoring_payments`, or `tailoring-photos` to `anon` or unauthorized staff.
  - All `UPDATE` policies include both `USING` and `WITH CHECK`. Views use `WITH (security_invoker = true)`.
  - `SECURITY DEFINER` RPCs set fixed `search_path = public`, validate auth/roles inside the body (except narrow public submission/tracker RPCs), and are verified via `supabase db advisors`.
  - Never store QID, passport, IBAN, or bank account numbers in employee/customer tables.
  - Reference photos live in a **private** Supabase Storage bucket (`tailoring-photos`) served only via short-lived signed URLs to authorized staff.
- **Bilingual EN/AR + RTL:** Every user-facing page, label, error message, WhatsApp template, and metadata field works cleanly in both `/en/...` (`dir="ltr"`) and `/ar/...` (`dir="rtl"`).
- **No Fabricated Business Claims:** Never invent reviews, star ratings, licence numbers, map coordinates, or delivery guarantees.

## Checklist Audit (Current State → Target Phase)

### Website (10 Items)

| # | Requirement | Current State | Action | Phase |
|---|---|---|---|---|
| W1 | Home page | Built (luxury UI, uncommitted local changes) | Keep UI; change EN/AR copy to tailoring + add matching 3-step "How Custom Tailoring Works" section | Phase 1 |
| W2 | Design gallery by category | Built (`/shop`, `/shop/[category]`, tabs, filters) | Reframe copy to Designs / Gallery; keep URLs & optional ready-piece tag | Phase 2 |
| W3 | Design details (photos, starting price, stitching time) | Partial (1 photo, fixed price, sizes, stock) | Add multi-photo gallery, starting price label, stitching time fields on `products` & PDP | Phase 2 |
| W4 | Fabric options | Missing on storefront (`materials` is staff-only) | Add safe `public_fabric_options` table + `/[lang]/fabrics` page + home/PDP fabric selector | Phase 2 |
| W5 | Offers | Built (`/[lang]/offers`, MOCI licence, Qatar time) | Update EN/AR copy to tailoring/design offers | Phase 1 |
| W6 | WhatsApp enquiry on each design | Built on PDP (`waEnquiryHref`) | Make primary CTA; prefill design, fabric choice, starting price, stitching time, link | Phase 2 |
| W7 | Appointment booking for measurements | Missing | Add `/[lang]/book-appointment` + `book_measurement_appointment()` RPC + WhatsApp handoff | Phase 3 |
| W8 | Order status tracking by order number | Built for `online_orders` (`/[lang]/orders`) | Keep online tracking + add `track_tailoring_order()` for `TM-JOB-XXXX` stages | Phase 4 |
| W9 | About, contact and map | Partial (`about` & `contact` exist; map missing) | Update EN/AR copy + add Al Aziziya Google Maps embed & directions button on `/contact` | Phase 1 |
| W10 | Arabic and English switch | Built (`/[lang]` RTL/LTR switcher) | Maintain & translate every new section/page in `i18n.ts` | Phases 1–4 |

### Admin ERP/CRM (16 Items)

| # | Requirement | Current State | Action | Phase |
|---|---|---|---|---|
| A1 | Login and staff roles | Built (`owner`, `manager`, `cashier`, `production_staff`, `can_view_costs`) | Keep & add tailor job visibility + verify RLS for all new tables | Phase 4 |
| A2 | Dashboard with due and late orders | Built (sales, stock, prod, suppliers) | Add Due Today, Overdue, Trials Today, Ready for Pickup, Pending Balance cards | Phase 4 |
| A3 | Customer records | Built (`#crm`, `customers`, `customer_enquiries`) | Extend customer detail drawer with measurements, tailoring jobs, alterations, dues | Phase 3 |
| A4 | Saved measurements for each customer | Missing | Add `customer_measurements` (named profiles, cm/in, history/versioning, print card) | Phase 3 |
| A5 | Tailoring orders (design, fabric, notes, ref photo, delivery date) | Missing | Add `tailoring_orders`, private `tailoring-photos` bucket, frozen measurement snapshot, `#tailoring` + `#appointments` conversion | Phase 4 |
| A6 | Stitching stages (cutting, stitching, finishing, trial, ready, delivered) | Missing | Add stage enum + `tailoring_stage_logs` + board/filter + WhatsApp stage buttons | Phase 4 |
| A7 | Assigning work to tailors | Missing | Add `employees.is_tailor` + `assigned_tailor_id` + tailor workload filter/view | Phase 4 |
| A8 | Alterations | Missing | Add `tailoring_alterations` (linked to job or walk-in, chargeable option, tailor, due date) | Phase 4 |
| A9 | Billing with advance and balance payments | Ready-made POS only (`sales`) | Add `tailoring_payments` + atomic `record_tailoring_payment()` + printable pickup slip | Phase 5 |
| A10 | Expenses and daily cash report | Built (`#expenses`, `#daily-cash`) | Keep; extend Daily Cash to include tailoring advances/balances/refunds | Phase 5 |
| A11 | Fabric and accessory stock | Built (`#materials`, movements, low-stock alerts) | Keep; add optional shop-fabric deduction + cancel reversal RPCs for tailoring jobs | Phase 4 |
| A12 | Suppliers and purchases | Built (`#suppliers`, `#purchases`, `can_view_costs()`) | Keep as-is; smoke-test with tailoring material categories | Phase 5 |
| A13 | Website content (designs, categories, offers) | Built (`#products`, `#tabs`, `#offers`, CMS) | Relabel Products → Designs; add multi-photo, starting price, stitching time, Fabric Showcase CMS | Phase 2 |
| A14 | Employee profiles and attendance | Built (`#employees`, `#attendance`, `#my-attendance`) | Keep; add `is_tailor` & `specialty` fields on `employees` | Phase 4 |
| A15 | Leave and salary | Built (`#leave`, `#my-leave`, `#salaries`, `#hr-audit`) | Keep as-is; regression-test end-to-end | Phase 5 |
| A16 | Reports (sales, pending orders, dues, profit) | Partial (`#profit`, overview trend) | Add `#reports` tabs: Sales, Pending Orders, Customer Dues, Profit + CSV export | Phase 6 |

## Review Focus

Five subtle failure modes most likely to bite users during real tailoring shop operations — pinned as explicit verification tests in their owning phases:

1. **Silent mutation of active cut sheets:** Editing a customer's saved measurement profile after a job has moved to `cutting` must NOT alter the measurements printed on that existing job ticket (test frozen `measurement_snapshot` in Phase 4).
2. **Overpayment & double-counted cash:** Recording an advance/balance greater than remaining balance must be rejected server-side; canceling or refunding a payment must adjust both `balance_due_qar` and Daily Cash accurately without double-counting in `sales` (test in Phase 5).
3. **Privacy leaks on public routes/tracker:** Querying `track_tailoring_order` with a wrong phone suffix must return empty; a valid match must omit measurements, internal notes, reference photo paths, and street address. Anon requests to `customer_measurements`, `tailoring_orders`, `tailoring-photos`, and `materials` must be denied (test in Phases 2, 3, 4).
4. **Role privilege creep:** A `production_staff` (tailor) account must see only assigned tailoring jobs and measurement specs needed to sew — never `salaries`, `purchases`, `suppliers`, `material_costs`, `daily_closings`, or `customer_enquiries` (test in Phases 4 & 6).
5. **Shop-fabric double deduction / leak on cancel:** Moving a `shop_fabric` job through stages twice must deduct fabric meters only once; canceling an uncut job must restore meters cleanly via `material_stock_movements` (test in Phase 4).

## File Structure Overview

- **Storefront (`storefront/src/`):**
  - Modify: `lib/i18n.ts`, `lib/catalog.ts`, `lib/seo.ts`, `lib/orders.ts`, `app/[lang]/page.tsx`, `app/[lang]/about/page.tsx`, `app/[lang]/contact/page.tsx`, `app/[lang]/offers/page.tsx`, `app/[lang]/orders/page.tsx`, `components/SiteHeader.tsx`, `components/SiteFooter.tsx`, `components/ProductCard.tsx`, `components/ProductDetailClient.tsx`, `components/SpotlightProduct.tsx`, `components/SignaturePieces.tsx`, `components/OrderTrackerClient.tsx`, `app/sitemap.ts`
  - Create: `components/TailoringSteps.tsx`, `app/[lang]/fabrics/page.tsx`, `app/[lang]/book-appointment/page.tsx`, `components/AppointmentForm.tsx`, `lib/tailoring.ts`
- **Admin Console (`storefront/admin-app/`):**
  - Modify: `index.html`, `admin.js`, `crm-store.js`, `crm-ui.js`, `dashboard-store.js`, `dashboard-ui.js`, `emp-store.js`, `emp-ui.js`, `pos-store.js`, `pos-ui.js`, `pos-print.js`
  - Create: `fabrics-store.js`, `fabrics-ui.js`, `tailoring-store.js`, `tailoring-ui.js`, `tailoring-print.js`, `reports-store.js`, `reports-ui.js`
- **Database (`supabase/migrations/`):**
  - 4 additive migrations generated with `supabase migration new`:
    1. Phase 2: `tailoring_designs_and_fabrics`
    2. Phase 3: `tailoring_appointments_and_measurements`
    3. Phase 4: `tailoring_orders_stages_alterations`
    4. Phase 5: `tailoring_payments_and_cash_sync`

---

## Phase 0 — Baseline, Backup & Open Decisions

**Goal:** Lock in a safe backup and clean checkpoint before changing code or database schema.

- [ ] **Step 1: Confirm open business choices with user**
  - Exact model: Hybrid (custom tailoring + occasional ready-made rack pieces) vs 100% custom-only?
  - Fabrics: Customer brings own cloth + Shop sells/provides fabrics (default assumed below), or own-cloth only?
  - Al Aziziya shop map pin: Share exact Google Maps embed URL / coordinates (otherwise Phase 1 uses address query link only).
  - Working hours & appointment time slots for Qatar (e.g. Sat–Thu 10:00–22:00, Fri 16:00–22:00, 30-min or 1-hour slots).
  - Luxury UI uncommitted changes: Keep as current local base (do NOT commit/push unless asked).
- [ ] **Step 2: Verify git status and baseline build**
  - Run: `git -C /Users/sahal/Downloads/thobe-al-meeza status -s`
  - Expected: Shows only the known luxury redesign files (6 modified, 4 untracked).
- [ ] **Step 3: Snapshot production Supabase schema + data**
  - Save schema and row dumps to `/Users/sahal/Downloads/thobe-al-meeza/backups/2026-12-30-pre-tailoring/` (`BACKUP_INFO.txt`, `schema_snapshot.json`, `data_snapshot.json`).
  - Run baseline advisors: `supabase --workdir /Users/sahal/Downloads/thobe-al-meeza db advisors --remote` and record existing warning counts (e.g., 2 remaining `security_definer_view` errors).

---

## Phase 1 — Website Content Pivot, Map & Tailoring Steps (Zero DB Changes)

**Covers:** W1, W5, W9, W10. Zero schema changes, zero CSS redesign.

**Files:**
- Modify: `storefront/src/lib/i18n.ts`
- Modify: `storefront/src/lib/seo.ts`
- Modify: `storefront/src/app/[lang]/page.tsx`
- Modify: `storefront/src/app/[lang]/about/page.tsx`
- Modify: `storefront/src/app/[lang]/contact/page.tsx`
- Modify: `storefront/src/app/[lang]/offers/page.tsx`
- Modify: `storefront/src/components/SiteHeader.tsx`
- Modify: `storefront/src/components/SiteFooter.tsx`
- Modify: `storefront/src/components/SignaturePieces.tsx`
- Create: `storefront/src/components/TailoringSteps.tsx`

- [ ] **Step 1: Replace ready-made strings with custom tailoring EN/AR copy in `storefront/src/lib/i18n.ts`**
  - Update hero, shop/gallery, offer, trust, about, footer, and metadata copy from `"Ready-Made"` / `"In stock"` / `"Sold out"` to `"Custom Women's Tailoring"` / `"Made to Order"` / `"Designs"` / `"تصاميم وخياطة نسائية حسب الطلب"`.
  - Add keys for the 3-step tailoring process (`stepsLabel`, `stepsHeading`, `step1Title/Body`, `step2Title/Body`, `step3Title/Body`), map heading/button (`mapHeading`, `openMapBtn`), and future nav labels (`navDesigns`, `navFabrics`, `navBookAppointment`).
  - Keep existing keys used by cart/checkout/online-orders intact so nothing breaks during transition.
- [ ] **Step 2: Create `storefront/src/components/TailoringSteps.tsx`**
  - Export `TailoringSteps({ lang }: { lang: Lang })` rendering 3 numbered steps using existing `.lux-section`, `.lux-center-head`, `.lux-commit-grid`, and `.lux-commit-card` classes (zero new visual theme):
    1. Bring your fabric or pick from our fabrics & choose a design
    2. Visit for measurements & fitting
    3. Tailored in-house & ready for pickup
  - Include a centered `.lux-pill-btn` linking to `/${lang}/contact` (upgraded to `/${lang}/book-appointment` in Phase 3).
- [ ] **Step 3: Update `storefront/src/app/[lang]/page.tsx`, `about/page.tsx`, `offers/page.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, and `lib/seo.ts`**
  - Insert `<TailoringSteps lang={lang} />` on Home between `Shop by Category` and `SpotlightProduct` (wrapped in `<LuxuryReveal>`).
  - Switch `storeJsonLd()` description & `@type` (`["LocalBusiness", "ClothingStore"]` with `hasOfferCatalog` / tailoring service description, keeping CR `139529` and address verbatim).
  - Keep `/shop` URLs unchanged (no broken routes) while showing nav label `Designs` / `التصاميم`.
  - Hide or de-emphasize ready-made `MY BAG` label only if user confirms 100% custom-only in Phase 0; otherwise keep hybrid access intact.
- [ ] **Step 4: Add embedded Al Aziziya Map to `storefront/src/app/[lang]/contact/page.tsx`**
  - Add a responsive map card (lazy-loaded Google Maps iframe using the exact address query `Building 07, Othman Bin Affan Street, Al Aziziya, Qatar` — or exact owner-verified embed URL from Phase 0) plus an `"Open in Google Maps"` outline button.
  - Keep WhatsApp, Phone, Email, Instagram, and Address cards untouched visually.
- [ ] **Step 5: Verify Phase 1**
  - Run: `npm --prefix /Users/sahal/Downloads/thobe-al-meeza/storefront run build`
  - Expected: `0` TypeScript/ESLint errors; all routes compile.
  - Check `http://127.0.0.1:3000/en`, `/ar`, `/en/about`, `/ar/about`, `/en/contact`, `/ar/contact`, `/en/offers`, `/ar/offers` return `200`, render zero stale `"ready-made"` copy on editorial pages, preserve luxury CSS unchanged, and render the map card cleanly on mobile + desktop RTL/LTR.
  - Pause for user review before Phase 2.

---

## Phase 2 — Design Gallery, Multi-Photo Details, Fabric Options & WhatsApp Enquiry

**Covers:** W2, W3, W4, W6, A13 (plus Admin Fabric Showcase manager).

**Files:**
- Create: `supabase/migrations/<ts>_tailoring_designs_and_fabrics.sql`
- Modify: `storefront/src/lib/catalog.ts`
- Modify: `storefront/src/lib/i18n.ts`
- Modify: `storefront/src/components/ProductCard.tsx`
- Modify: `storefront/src/components/ProductDetailClient.tsx`
- Modify: `storefront/src/components/SpotlightProduct.tsx`
- Create: `storefront/src/app/[lang]/fabrics/page.tsx`
- Modify: `storefront/src/app/sitemap.ts`
- Modify: `storefront/src/components/SiteHeader.tsx`
- Modify: `storefront/src/components/SiteFooter.tsx`
- Modify: `storefront/admin-app/index.html`
- Modify: `storefront/admin-app/admin.js`
- Create: `storefront/admin-app/fabrics-store.js`
- Create: `storefront/admin-app/fabrics-ui.js`

- [ ] **Step 1: Create additive migration `tailoring_designs_and_fabrics`**
  - Generate file via `supabase --workdir /Users/sahal/Downloads/thobe-al-meeza migration new tailoring_designs_and_fabrics`.
  - Add nullable/defaulted columns on `public.products`:
    - `gallery_urls text[] not null default array[]::text[]`
    - `is_starting_price boolean not null default true`
    - `stitching_days_min integer check (stitching_days_min is null or stitching_days_min >= 1)`
    - `stitching_days_max integer check (stitching_days_max is null or stitching_days_max >= coalesce(stitching_days_min, 1))`
    - `stitching_note_en text not null default ''`
    - `stitching_note_ar text not null default ''`
    - `is_ready_piece boolean not null default false`
  - Create `public.public_fabric_options` (strictly NO cost, NO supplier, NO internal stock qty):
    - `id uuid pk`, `material_id uuid references public.materials(id) on delete set null`, `name_en text`, `name_ar text`, `category text` (`silk | crepe | linen | chiffon | cotton | lace | embroidered | other`), `color_en text`, `color_ar text`, `description_en text`, `description_ar text`, `price_per_meter_qar numeric(10,2)`, `image_url text`, `available boolean default true`, `sort_order integer default 0`, `active boolean default true`, `created_at timestamptz`, `updated_at timestamptz`.
    - Explicit `GRANT SELECT` to `anon, authenticated`; `GRANT INSERT, UPDATE, DELETE` to `authenticated`.
    - RLS: `anon`/`authenticated` `SELECT` only `active = true`; `owner`/`manager` (`public.can_manage_production()`) `FOR ALL` with `USING` + `WITH CHECK`.
  - Verify `public.materials` remains completely locked from `anon`.
- [ ] **Step 2: Apply migration & verify RLS/advisors**
  - Apply via `supabase db push` (or `db query` on local test first + remote after confirmation).
  - Verify `anon` GET `public_fabric_options` returns only `active = true` rows with zero cost fields; `anon` POST returns `401`/`403`; `anon` GET `materials` returns `[]` or `401`.
  - Run `supabase db advisors --remote` — confirm zero new errors/warnings.
- [ ] **Step 3: Update `storefront/src/lib/catalog.ts`**
  - Extend `ProductRecord` with `gallery_urls`, `is_starting_price`, `stitching_days_min`, `stitching_days_max`, `stitching_note_en`, `stitching_note_ar`, `is_ready_piece`.
  - Add `FabricOption` interface + `loadFabricOptions(): Promise<FabricOption[]>` (graceful fallback if table empty).
  - Add helper `formatStitchingTime(p: ProductRecord, lang: Lang): string` (e.g., `"5–7 days"` / `"5–7 أيام"`, or single-day / empty).
- [ ] **Step 4: Upgrade Design Cards, Design Details PDP & WhatsApp Enquiry**
  - `ProductCard.tsx`: show `"From QAR X"` when `is_starting_price && price !== null`, subtle `"Made to order"` / `"Ready piece"` label, and stitching time pill if set.
  - `ProductDetailClient.tsx`:
    - Multi-photo gallery thumbnail strip inside `.pdp-media` (using `image_url` + `gallery_urls`, keyboard/tap switchable).
    - Starting price display (`From QAR X` + offer support if active) + Stitching time row (`5–7 days` / note).
    - Fabric selector chips: `"Bring my own fabric"` (default) / `"Choose shop fabric"` (dropdown or link to `/fabrics`).
    - **Primary CTA:** `Enquire on WhatsApp` prefilled with Design Name, Fabric Choice, Starting Price, Stitching Time, Size/Custom note, and page URL. Keep `Add to Bag` visible only when `is_ready_piece === true` (hybrid mode).
  - Update `SpotlightProduct.tsx` to display real `gallery_urls`, starting price, stitching time, and WhatsApp enquiry option.
- [ ] **Step 5: Build `/[lang]/fabrics` page & nav links**
  - Create `storefront/src/app/[lang]/fabrics/page.tsx` using existing `.lux-section`, `.lux-cat-card`, and filter pills:
    - Top banner card explaining both options (**Bring Your Own Cloth** vs **Shop Fabrics**).
    - Grid of active `public_fabric_options` (photo, name, category, color, optional QAR/meter, availability badge, WhatsApp enquiry button).
  - Add `Fabrics` / `الأقمشة` to `SiteHeader`, `SiteFooter`, and `sitemap.ts`.
- [ ] **Step 6: Update Admin Content Management (A13)**
  - Relabel sidebar/headings: `Products` → `Designs`, `Add Dress` → `Add Design`.
  - Add fields to `#add-product` form: multi-photo uploader/list (`gallery_urls`), `Starting price ("From QAR...")` checkbox, `Stitching days min / max`, `Stitching note (EN/AR)`, `Ready piece (rack item)` checkbox.
  - Add `#fabrics` screen (`fabrics-store.js`, `fabrics-ui.js`) inside Storefront group for managing `public_fabric_options` (optional link to `materials` row with cost hidden from public table).
- [ ] **Step 7: Verify Phase 2**
  - `npm --prefix /Users/sahal/Downloads/thobe-al-meeza/storefront run build` passes.
  - `node --check` passes on modified/new Admin JS files.
  - Test EN/AR `/en/shop`, `/en/product/<slug>`, `/en/fabrics`, `/ar/fabrics` with sample multi-photo design + fabric option. Verify `anon` cannot read `materials`.
  - Pause for user review before Phase 3.

---

## Phase 3 — Measurement Appointments & CRM Saved Measurements

**Covers:** W7, A3, A4.

**Files:**
- Create: `supabase/migrations/<ts>_tailoring_appointments_and_measurements.sql`
- Create: `storefront/src/lib/tailoring.ts`
- Create: `storefront/src/components/AppointmentForm.tsx`
- Create: `storefront/src/app/[lang]/book-appointment/page.tsx`
- Modify: `storefront/src/components/TailoringSteps.tsx`, `ProductDetailClient.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, `app/sitemap.ts`
- Modify: `storefront/admin-app/index.html`, `admin.js`, `crm-store.js`, `crm-ui.js`

- [ ] **Step 1: Create additive migration `tailoring_appointments_and_measurements`**
  - Generate via `supabase migration new tailoring_appointments_and_measurements`.
  - Add `public.tailoring_appointments`:
    - `id uuid pk`, `appointment_code text unique` (`APT-YYYYMMDD-XXXX` via `online_order_counters` or dedicated `appointment_counters`), `customer_id uuid references public.customers(id) on delete set null`, `customer_name text`, `customer_phone text`, `customer_phone_norm text`, `appointment_type text` (`new_measurement | fabric_consultation | reuse_measurement | fitting`), `fabric_source text` (`customer_own | shop_fabric | undecided`), `product_id uuid references public.products(id) on delete set null`, `preferred_date date`, `preferred_slot text`, `notes text`, `status text` (`pending | confirmed | completed | cancelled | no_show`), `created_at`, `updated_at`.
    - RLS: NO public SELECT/INSERT/UPDATE/DELETE. Staff (`is_staff() OR can_manage_production()`) SELECT/UPDATE/INSERT with `USING` + `WITH CHECK`.
  - Add narrow `SECURITY DEFINER` RPC `public.book_measurement_appointment(p_payload jsonb)` (`search_path = public`): validates lengths, date >= `qatar_today()`, phone >= 8 digits, checks `product_id` active if passed, generates `APT-YYYYMMDD-XXXX`, auto-upserts CRM customer via `upsert_customer_from_tx`, returns `{ appointment_code, preferred_date, preferred_slot, status }`. Never returns other rows.
  - Add `public.customer_measurements`:
    - `id uuid pk`, `customer_id uuid not null references public.customers(id) on delete cascade`, `profile_name text not null default 'Default'`, `unit text not null default 'cm' check (unit in ('cm','in'))`, numeric fields (`neck`, `shoulder`, `bust`, `underbust`, `waist`, `hip`, `armhole`, `sleeve_length`, `bicep`, `wrist`, `front_length`, `back_length`, `full_length`, `skirt_length`, `notes text`), `measured_by uuid references auth.users`, `measured_at timestamptz not null default now()`, `is_current boolean not null default true`, `created_at`, `updated_at`.
    - RLS: ZERO `anon` access. `owner`/`manager`/`cashier` full read/write (`is_staff() OR is_manager()`); `production_staff` `SELECT` only when linked to an active tailoring job assigned to them (finalized in Phase 4 policy).
  - Add `public.customer_measurement_history` (immutable snapshot table written by trigger on every update/new version so old measurements are never lost).
- [ ] **Step 2: Apply migration & test privacy/RLS**
  - Verify `anon` RPC `book_measurement_appointment` creates one row and returns only confirmation code.
  - Verify `anon` SELECT on `tailoring_appointments` and `customer_measurements` returns `[]` or `401/403`.
  - Verify invalid date (past date) and short phone fail cleanly with clear error code.
  - Run `supabase db advisors`.
- [ ] **Step 3: Build website `/[lang]/book-appointment`**
  - Reuse `.ecom-card`, `.field-grid`, `.lux-pill-btn`, and `QATAR_AREAS`/phone formatting patterns.
  - Support `?design=<slug>` prefill when clicked from Design Details PDP.
  - Confirmation card shows `APT-YYYYMMDD-XXXX`, date/slot (Qatar time), address, and `"Confirm on WhatsApp"` button (since customers often want to share design reference photos directly over WhatsApp).
  - Update links in `TailoringSteps.tsx`, `ProductDetailClient.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, and `sitemap.ts` (`noindex: false` for booking page).
- [ ] **Step 4: Build Admin CRM Measurements panel & Appointments tab**
  - Extend `crm-store.js` & `crm-ui.js`: inside each Customer profile, show **Saved Measurements** (multiple named profiles, `cm`/`in` toggle, Edit creates a history snapshot, Print measurement card), **Appointments**, and placeholders ready for Phase 4 Tailoring Orders/Alterations.
  - Add `#appointments` list inside Tailoring/CRM with status pills (`Pending`, `Confirmed`, `Completed`, `Cancelled`, `No-show`), WhatsApp confirm shortcut, and quick date filter (`Today`, `Upcoming`, `All`).
- [ ] **Step 5: Verify Phase 3**
  - `npm run build` + `node --check` pass.
  - Submit an EN and AR appointment end-to-end → confirm it appears in Admin `#appointments` and links/creates the CRM customer record.
  - Edit a customer measurement profile twice → confirm old version appears in `customer_measurement_history`.
  - Pause for user review before Phase 4.

---

## Phase 4 — Tailoring Orders, Stitching Stages, Tailor Assignment, Alterations & Tracker

**Covers:** W8, A1, A2, A5, A6, A7, A8, A11, A14.

**Files:**
- Create: `supabase/migrations/<ts>_tailoring_orders_stages_alterations.sql`
- Create: `storefront/admin-app/tailoring-store.js`
- Create: `storefront/admin-app/tailoring-ui.js`
- Create: `storefront/admin-app/tailoring-print.js`
- Modify: `storefront/admin-app/index.html`, `admin.js`, `dashboard-store.js`, `dashboard-ui.js`, `emp-store.js`, `emp-ui.js`, `crm-ui.js`
- Modify: `storefront/src/lib/orders.ts`, `storefront/src/components/OrderTrackerClient.tsx`, `storefront/src/lib/i18n.ts`

- [ ] **Step 1: Create additive migration `tailoring_orders_stages_alterations`**
  - Generate via `supabase migration new tailoring_orders_stages_alterations`.
  - Add `is_tailor boolean not null default false`, `specialty text not null default ''` on `public.employees`.
  - Seed counter `('tailoring_job', 'TMJ', 0)` in `public.receipt_counters` (formats as `TM-JOB-0001`).
  - Create **private** Storage bucket `tailoring-photos` (`public = false`) with RLS allowing only authorized staff (`is_staff() OR can_manage_production()`) to `SELECT`/`INSERT`/`UPDATE` (remember upsert needs all three). Zero `anon` access.
  - Create `public.tailoring_orders`:
    - `id uuid pk`, `job_number text unique`, `customer_id uuid not null references public.customers(id)`, `appointment_id uuid references public.tailoring_appointments(id) on delete set null`, `product_id uuid references public.products(id) on delete set null`, `design_title text not null`, `fabric_source text not null check (fabric_source in ('customer_own','shop_fabric','mixed'))`, `fabric_material_id uuid references public.materials(id) on delete set null`, `fabric_meters numeric(10,2) check (fabric_meters is null or fabric_meters > 0)`, `fabric_deducted boolean not null default false`, `fabric_notes text`, `measurement_id uuid references public.customer_measurements(id) on delete set null`, `measurement_snapshot jsonb not null default '{}'::jsonb` (frozen at job creation/update via explicit button!), `stitching_notes text`, `reference_photo_paths text[] not null default array[]::text[]`, `assigned_tailor_id uuid references public.employees(id) on delete set null`, `stage text not null default 'received' check (stage in ('received','cutting','stitching','finishing','trial','alteration','ready','delivered','cancelled'))`, `priority text not null default 'normal' check (priority in ('normal','urgent'))`, `trial_date date`, `delivery_date date not null`, `total_price_qar numeric(12,2) not null default 0 check (total_price_qar >= 0)`, `advance_paid_qar numeric(12,2) not null default 0`, `balance_due_qar numeric(12,2) generated always as (greatest(total_price_qar - advance_paid_qar, 0)) stored`, `delivered_at timestamptz`, `cancelled_at timestamptz`, `created_by uuid references auth.users`, `created_at`, `updated_at`.
  - Create `public.tailoring_stage_logs` (`id`, `tailoring_order_id`, `from_stage`, `to_stage`, `note`, `changed_by`, `changed_at`).
  - Create `public.tailoring_alterations` (`id`, `tailoring_order_id uuid references tailoring_orders(id) on delete set null`, `customer_id uuid not null references customers(id)`, `description text`, `reason text check (reason in ('post_trial_fit','customer_request','repair','walk_in'))`, `is_chargeable boolean default false`, `fee_qar numeric(12,2) default 0`, `assigned_tailor_id uuid references employees(id) on delete set null`, `due_date date`, `status text check (status in ('pending','in_progress','ready','delivered','cancelled'))`, `notes text`, `photo_paths text[]`, `created_at`, `updated_at`).
  - Create atomic RPCs:
    - `deduct_tailoring_fabric(p_job_id uuid)` (checks `fabric_source in ('shop_fabric','mixed')`, `not fabric_deducted`, locks `materials` row, writes `material_stock_movements`, sets `fabric_deducted = true` — idempotent!).
    - `restore_tailoring_fabric(p_job_id uuid)` (only when `fabric_deducted = true` and cancelling before cut; writes reversal movement, sets `fabric_deducted = false`).
    - `track_tailoring_order(p_job_number text, p_phone text)` (`SECURITY DEFINER`, `search_path = public`): requires exact `upper(job_number)` AND matching last 8 digits of customer phone. Returns ONLY `{ job_number, design_title, stage, trial_date, delivery_date, updated_at, total_price_qar, advance_paid_qar, balance_due_qar, has_alterations }` — **never** measurements, stitching notes, photo paths, customer full address, or tailor personal data.
  - RLS scoping:
    - `owner`/`manager`/`cashier`: full operational read/write on `tailoring_orders`, `tailoring_stage_logs`, `tailoring_alterations` (costs/material unit costs stay guarded by `can_view_costs()`).
    - `production_staff` (tailor): `SELECT` & stage `UPDATE` ONLY on rows where `assigned_tailor_id` matches their own linked `employees.id` (no cancel, no price/payment edits, no access to HR/salaries/suppliers/purchases).
- [ ] **Step 2: Apply migration & test Review Focus cases #1, #3, #4, #5**
  - Edit a customer's `customer_measurements` after creating a job at `cutting` → assert `tailoring_orders.measurement_snapshot` is unchanged.
  - Call `track_tailoring_order` with wrong phone → returns `null`; valid phone → returns strictly allowed fields (zero measurements/photos/address).
  - Call `deduct_tailoring_fabric` twice → material quantity deducted **once**; call `restore_tailoring_fabric` on cancel → restored exactly once.
  - Test `production_staff` JWT against `tailoring_orders` (sees only assigned rows), `salaries`, `purchases`, `suppliers`, `material_costs` (denied).
  - Run `supabase db advisors`.
- [ ] **Step 3: Build Admin `#tailoring` Workspace & Printables**
  - Add Tailor flag + specialty fields inside `#employees` (`emp-store.js`, `emp-ui.js`).
  - Create `tailoring-store.js`, `tailoring-ui.js`, `tailoring-print.js`:
    - **Jobs view:** Status filter pills + Kanban/List toggle (`Received`, `Cutting`, `Stitching`, `Finishing`, `Trial`, `Alteration`, `Ready`, `Delivered`, `Cancelled`), search by job # / customer / phone, priority & due-date badges (`Due Today`, `Overdue`).
    - **Create/Edit Job:** Customer picker (shows saved measurements + "Snapshot measurements" button), 1-click **"Convert from Appointment"**, Design picker or custom title, Fabric source (`Customer's own cloth` vs `Shop fabric` + meter deduction button), Reference photo uploader to private `tailoring-photos` bucket (signed URL preview), Tailor assignment dropdown (tailors only), Trial date & Delivery date, Total price.
    - **Alterations tab:** Log post-trial/walk-in alterations linked to a job or standalone customer, chargeable fee flag, tailor assignment, due date, stage progression.
    - **Tailor workload view:** Active jobs / Due today / Overdue / Completed per tailor.
    - **Printable Workshop Job Card:** Barcode/QR (`barcode.js`), job #, frozen measurement snapshot, fabric notes, reference photo thumbnail, trial & delivery dates, assigned tailor (NO customer personal info/full phone unless desired).
    - **Quick WhatsApp buttons:** One-tap *"Ready for trial"*, *"Ready for pickup"*, *"Delivery update"*.
  - Link `#tailoring` jobs & alterations inside CRM Customer detail drawer (`crm-ui.js`).
- [ ] **Step 4: Update Admin Dashboard (`#overview`) with Due & Late Orders (A2)**
  - Add KPI/alert strip on `#overview`: **Due Today**, **Overdue / Late**, **Trials Today**, **Ready for Pickup**, and **Open Balances** (clicking any jumps straight to filtered `#tailoring`).
- [ ] **Step 5: Extend website Order Tracker (`/[lang]/orders`) for Tailoring Job Numbers (W8)**
  - Update `storefront/src/lib/orders.ts` + `OrderTrackerClient.tsx`: if input starts with `TM-JOB-` (or `TMJ-`), call `track_tailoring_order()`; otherwise call existing `track_online_order()`.
  - Render tailoring progress bar (`Received → Cutting → Stitching → Finishing → Trial → Alteration → Ready → Delivered`), trial date, promised delivery date, total / advance paid / balance due, and zero private info.
- [ ] **Step 6: Verify Phase 4**
  - `npm run build` + `node --check` pass.
  - End-to-end test: Convert appointment → create job → upload reference photo (private signed URL loads for staff, 403 for anon) → snapshot measurements → edit CRM measurement (confirm job snapshot unchanged) → assign tailor → move stages → log alteration → check `/en/orders` & `/ar/orders` tracker with job # + phone.
  - Pause for user review before Phase 5.

---

## Phase 5 — Advance & Balance Billing, Daily Cash Sync & Operations Smoke Test

**Covers:** A9, A10, A12, A15.

**Files:**
- Create: `supabase/migrations/<ts>_tailoring_payments_and_cash_sync.sql`
- Modify: `storefront/admin-app/tailoring-store.js`, `tailoring-ui.js`, `tailoring-print.js`
- Modify: `storefront/admin-app/pos-store.js`, `pos-ui.js`, `pos-print.js`, `index.html`

- [ ] **Step 1: Create additive migration `tailoring_payments_and_cash_sync`**
  - Generate via `supabase migration new tailoring_payments_and_cash_sync`.
  - Seed counter `('tailoring_receipt', 'TMR', 0)` in `public.receipt_counters`.
  - Create `public.tailoring_payments`:
    - `id uuid pk`, `receipt_code text unique`, `tailoring_order_id uuid references public.tailoring_orders(id) on delete restrict`, `alteration_id uuid references public.tailoring_alterations(id) on delete restrict`, `payment_type text not null check (payment_type in ('advance','partial','balance','refund'))`, `method text not null check (method in ('cash','card','bank_transfer'))`, `amount_qar numeric(12,2) not null check (amount_qar > 0)`, `notes text not null default ''`, `received_by uuid references auth.users`, `paid_at timestamptz not null default now()`, `business_date date not null default public.qatar_today()`.
    - Ensure check: `tailoring_order_id is not null or alteration_id is not null`.
    - RLS: `is_staff() OR is_manager()` `SELECT`; writes ONLY via atomic RPC (revoke direct `INSERT/UPDATE/DELETE` from `anon`/`authenticated` so paid totals can never drift!).
  - Create atomic `SECURITY DEFINER` RPC `public.record_tailoring_payment(p_payload jsonb)` (`search_path = public`):
    - Checks `public.is_staff() OR public.is_owner()` (cashier/owner can collect; `production_staff` rejected!).
    - Locks target `tailoring_orders` row `FOR UPDATE`.
    - Validates `amount_qar <= remaining_balance` (or `<= advance_paid_qar` for `refund`) — rejects overpayment with explicit error `OVERPAYMENT_NOT_ALLOWED`.
    - Inserts `tailoring_payments` row with gapless `receipt_code` (`TMR-YYYY-0001`), updates `tailoring_orders.advance_paid_qar`, returns updated totals & receipt payload.
    - Supports `client_tx_id` idempotency key so retrying after a network drop never double-charges.
  - Extend Daily Cash summary RPC / query helper so `#daily-cash` displays:
    - POS Counter Cash / Card (unchanged)
    - **+ Tailoring Cash / Card / Bank Transfer** (net of tailoring refunds, by Qatar `business_date`)
    - **Expected Drawer Cash** = Opening + POS Cash − POS Cash Refunds + Tailoring Cash − Tailoring Cash Refunds − Cash Expenses.
- [ ] **Step 2: Apply migration & test Review Focus #2 (Overpayment & Cash Sync)**
  - Test paying `300` on a `500` job → `advance_paid_qar = 300`, `balance_due_qar = 200`.
  - Test paying `250` more → rejected with `OVERPAYMENT_NOT_ALLOWED`.
  - Test duplicate `client_tx_id` retry → returns original receipt, zero duplicate row.
  - Test refund of `50` cash → balance updates to `250`, Daily Cash reduces by `50` exactly.
  - Verify `production_staff` cannot call `record_tailoring_payment`.
  - Run `supabase db advisors`.
- [ ] **Step 3: Build Admin Payment Drawer & Printable Pickup Slip**
  - Add **"Payments / Bill"** modal inside `#tailoring` job detail & alterations list (shows Total, Paid, Balance Due, full payment history, Collect Advance / Balance / Refund form with Cash/Card/Transfer).
  - Add printable **Tailoring Receipt / Customer Pickup Slip** in `tailoring-print.js` (`QAR`, no tax, CR `139529`, Al Aziziya address, Job #, Receipt #, Paid Today, Total Paid, Remaining Balance Due, Trial & Delivery Dates, QR/tracking link).
  - Update `#daily-cash` UI to display Tailoring collections breakdown cleanly (reusing existing card/table layout).
  - Add one-tap WhatsApp *"Ready for pickup — remaining balance QAR X"* button.
- [ ] **Step 4: Regression-Test Existing Money, Stock & HR Modules (A10, A12, A15)**
  - Verify `#expenses`, `#suppliers`, `#purchases`, `#leave`, `#my-leave`, `#salaries`, `#hr-audit` load cleanly with zero console errors and accurate totals.
- [ ] **Step 5: Verify Phase 5**
  - `node --check` passes on all modified/new JS files.
  - End-to-end test: Create QAR 600 job → record QAR 250 cash advance → check Daily Cash → record QAR 350 card balance → mark Delivered → print slip. Confirm zero double-counting with POS `sales`.
  - Pause for user review before Phase 6.

---

## Phase 6 — Unified Reports, Security Audit & Final QA

**Covers:** A16 + end-to-end verification across all 10 Website & 16 Admin items.

**Files:**
- Create: `storefront/admin-app/reports-store.js`
- Create: `storefront/admin-app/reports-ui.js`
- Modify: `storefront/admin-app/index.html`, `admin.js`

- [ ] **Step 1: Build `#reports` workspace (4 tabs + date range + CSV export)**
  - Reuses existing `.dash-kpis`, `.dash-date-bar`, `.admin-table`, `.admin-filter-pills`, and strictly guarded by `can_view_costs()` / `is_owner()` where profit/cost appears:
    1. **Sales & Collections:** Date-filtered POS sales + Tailoring advances/balances/refunds + Alteration fees, broken down by Cash / Card / Bank Transfer, plus CSV export.
    2. **Pending Orders:** All active (non-delivered/non-cancelled) tailoring jobs grouped by stage, by assigned tailor, due today, and overdue.
    3. **Customer Dues:** Every active or delivered job/alteration with `balance_due_qar > 0`, aged days, phone, and 1-tap WhatsApp balance reminder.
    4. **Profit Report (Owner / `can_view_costs` only):** Net revenue (POS + tailoring collected + alterations − refunds) minus material costs consumed + expenses + recorded salaries, with margin summary and CSV export.
- [ ] **Step 2: Full Security & Role Matrix Audit**
  - Run `supabase db advisors --remote` — zero new errors or warnings beyond pre-existing baseline.
  - Verify RLS matrix across all roles (`anon`, `cashier`, `production_staff`, `manager` without costs, `manager` with costs, `owner`) against `products`, `public_fabric_options`, `materials`, `tailoring_appointments`, `customer_measurements`, `tailoring_orders`, `tailoring_alterations`, `tailoring_payments`, `tailoring-photos`, `salaries`, `purchases`, `suppliers`.
- [ ] **Step 3: Full Storefront + Admin Build & Live QA**
  - `npm --prefix /Users/sahal/Downloads/thobe-al-meeza/storefront run build` passes (`0` errors).
  - Verify every Website route returns `200` in BOTH `/en` and `/ar` on mobile (`390px`) and desktop (`1440px`) with zero layout regressions against the luxury design.
  - Walk through all 10 Website + 16 Admin items with user and mark done.
  - Only commit, push, and deploy when user explicitly says `"push and deploy"`.
