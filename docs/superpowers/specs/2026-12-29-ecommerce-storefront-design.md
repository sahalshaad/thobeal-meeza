# Thobe Al-Meeza — Full E-Commerce Storefront, Premium UI & Auto-Captured WhatsApp Orders Design

Date: 2026-12-29
Project: `/Users/sahal/Downloads/thobe-al-meeza` (Next.js storefront at `storefront/`, gated admin console at `storefront/admin-app/`)
Live URL: `https://thobe-al-meeza.vercel.app` (single Vercel project)

## 1. Intent & Why

Turn the existing bilingual (English / Arabic RTL) Thobe Al-Meeza catalog into a complete, mobile-first guest-checkout e-commerce store supporting **Free Store Pickup (Al Aziziya)** and **Cash on Delivery (Qatar)**, with:

- Modern, premium button styling and cohesive luxury UX across the whole shopping journey.
- Automatic capture of website-initiated **WhatsApp orders** into the same structured Admin order list (without requiring Meta's paid WhatsApp Business API).
- Admin-editable delivery fee, free-delivery threshold, pickup/COD toggles, and pickup details.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Complete guest-checkout shopping flow: **Bag Drawer → `/cart` → `/checkout` → Confirmation (`TM-YYYYMMDD-XXXX`) → `/orders` Tracker**.
- Server-verified pricing and stock via Postgres RPC (`create_online_order`) reusing `public.get_product_price(...)` and `public.public_variant_availability`.
- Automatic capture of website-initiated WhatsApp orders into `online_orders` with `channel = 'whatsapp'` before opening `wa.me` with the generated order number pre-filled.
- Admin-editable fulfillment settings (`store_settings`) plus a dedicated **Online Orders** management panel inside `storefront/admin-app/` (including **+ Add manual order** for direct DMs/calls/walk-in WhatsApp messages).
- Upgraded visual system: refined warm porcelain/sand/espresso-charcoal/champagne palette, modern tailored buttons (`10px` radius, subtle sheen, tactile hover/press states, inline loading & confirmation feedback), promo bar, quick-add cards, size guide drawer, delivery/pickup trust strip, and mobile sticky Add to Bag bar.
- Full EN/AR RTL parity, WCAG AA contrast, visible focus rings, and `prefers-reduced-motion` support.

### Non-Goals (Phase 1)
- Online card / Apple Pay gateways (SkipCash, Tap, MyFatoorah, Stripe) — deferred until merchant keys are ready.
- Forced customer accounts or login walls (guest checkout converts far better on mobile).
- Meta WhatsApp Business Cloud API webhooks (direct off-site WhatsApp messages cannot be read by any browser/website without Meta's API; handled via the quick `+ Add manual order` form in Admin for now).
- Automatic decrement of POS `product_variants.stock_qty` on `new` online orders (stock is *checked* on checkout; actual deduction happens at POS/fulfillment when confirmed in store, avoiding phantom holds from abandoned WhatsApp clicks).

### Anti-Goals
- Never trust client-submitted prices, discounts, or delivery fees.
- Never allow public `SELECT` on `online_orders` or `online_order_items` (only `track_online_order(order_number, phone)` returns a single matching order's summary).
- Never duplicate or break the existing `orders` table (kept intact for backward compatibility).
- Never expose `ADMIN_ROUTE_SLUG` or `/admin` paths in `robots.txt` or public bundles.

## 3. Approaches Considered

1. **Approach 1 (Selected): Real multi-item Supabase schema (`online_orders`, `online_order_items`, `store_settings`) + atomic RPCs (`create_online_order`, `track_online_order`) + Admin Online Orders panel.**
   - *Pros:* Tamper-proof pricing using existing `public.get_product_price(...)`, structured multi-item orders, live order numbers (`TM-YYYYMMDD-XXXX`), auto-capture of website WhatsApp orders, safe guest order tracking, admin-editable delivery settings.
   - *Trade-off:* Adds one idempotent, non-destructive SQL migration (`supabase/migrations/20261229000001_online_orders.sql`).
2. **Approach 2 (Rejected): Serialize cart text into existing `orders` table.**
   - *Pros:* Zero migration.
   - *Trade-off:* No structured line items, client prices can be spoofed, no clean order number, no real order tracking, no admin-editable delivery fee/settings.

## 4. Database Design (Supabase / Postgres Best Practices)

Migration file: `supabase/migrations/20261229000001_online_orders.sql` (idempotent, non-destructive, wrapped in `begin; ... commit;`).

### 4.1 `public.store_settings` (singleton row `id = 1`)
Admin-editable storefront fulfillment & checkout settings:
- `id smallint primary key default 1 check (id = 1)`
- `cod_enabled boolean not null default true`
- `pickup_enabled boolean not null default true`
- `cod_fee_qar numeric(10,2) not null default 25.00 check (cod_fee_qar >= 0)`
- `free_delivery_min_qar numeric(10,2) check (free_delivery_min_qar is null or free_delivery_min_qar >= 0)` *(null = never free)*
- `pickup_hours_en text not null default 'Sat–Thu, 10:00 AM – 10:00 PM · Fri, 4:00 PM – 10:00 PM'`
- `pickup_hours_ar text not null default 'السبت–الخميس، 10:00 ص – 10:00 م · الجمعة، 4:00 م – 10:00 م'`
- `promo_bar_enabled boolean not null default true`
- `promo_bar_en text not null default 'Free pickup in Al Aziziya · Cash on Delivery across Qatar'`
- `promo_bar_ar text not null default 'استلام مجاني من العزيزية · الدفع عند الاستلام داخل قطر'`
- `updated_at timestamptz not null default now()`
- RLS: `anon`/`authenticated` `SELECT` allowed (non-sensitive public settings only); `INSERT`/`UPDATE` restricted to `public.is_admin()`.

### 4.2 `public.online_order_counters`
Daily sequence counter keyed by Qatar calendar date (`(now() at time zone 'Asia/Qatar')::date`) generating sequential human-friendly order numbers `TM-YYYYMMDD-0001`, `TM-YYYYMMDD-0002`, etc. Locked strictly via RPC (no `anon`/`authenticated` privileges).

### 4.3 `public.online_orders`
- `id uuid primary key default gen_random_uuid()`
- `order_number text not null unique`
- `channel text not null default 'web' check (channel in ('web', 'whatsapp', 'manual'))`
- `fulfillment_type text not null check (fulfillment_type in ('pickup', 'cod'))`
- `payment_method text not null check (payment_method in ('pay_on_pickup', 'cod'))`
- `status text not null default 'new' check (status in ('new', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'))`
- `customer_name text not null check (char_length(btrim(customer_name)) between 1 and 100)`
- `customer_phone text not null check (char_length(btrim(customer_phone)) between 6 and 24)`
- `customer_phone_norm text not null` *(digits-only normalized for safe lookup)*
- `area text not null default ''` *(required for `cod`; Qatar areas dropdown/chips)*
- `zone_no text not null default ''` *(optional Qatar blue-plate zone number)*
- `street_no text not null default ''` *(required for `cod`)*
- `building_no text not null default ''` *(required for `cod`)*
- `flat_no text not null default ''` *(optional flat / floor)*
- `zone_street_building text not null default ''` *(pre-formatted Qatar address string, e.g. `Zone 55 · St 230 · Bldg 14 · Apt 2`)*
- `map_url text not null default '' check (char_length(map_url) <= 300)` *(optional Google Maps pin link — validated to `https://` Google Maps hosts or built from browser geolocation `https://maps.google.com/?q=lat,lng`)*
- `notes text not null default '' check (char_length(notes) <= 500)`
- `subtotal_qar numeric(10,2) not null default 0 check (subtotal_qar >= 0)`
- `discount_qar numeric(10,2) not null default 0 check (discount_qar >= 0)`
- `delivery_fee_qar numeric(10,2) not null default 0 check (delivery_fee_qar >= 0)`
- `total_qar numeric(10,2) not null default 0 check (total_qar >= 0)`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`
- Indexes: `(created_at desc)`, `(status, created_at desc)`, `(order_number, customer_phone_norm)`.
- RLS: **No** `anon`/`authenticated` public `SELECT`/`INSERT`/`UPDATE`/`DELETE`. Staff (`public.is_staff()` or `public.is_admin()`) can `SELECT` / `UPDATE` / `INSERT` (for manual orders); writes from customers go strictly through `create_online_order`.

### 4.4 `public.online_order_items`
- `id uuid primary key default gen_random_uuid()`
- `order_id uuid not null references public.online_orders(id) on delete cascade`
- `product_id uuid references public.products(id) on delete set null`
- `product_name text not null`
- `product_name_ar text not null default ''`
- `product_slug text not null default ''`
- `image_url text not null default ''`
- `size text not null`
- `quantity integer not null check (quantity between 1 and 20)`
- `base_unit_price_qar numeric(10,2)` *(null allowed for ask-for-price items)*
- `final_unit_price_qar numeric(10,2)`
- `discount_unit_qar numeric(10,2) not null default 0`
- `line_total_qar numeric(10,2) not null default 0`
- `moci_licence_no text not null default ''`
- `price_pending boolean not null default false` *(true if item has null price — confirm on WhatsApp/call)*
- Index on `(order_id)`.
- RLS: Staff/admin `SELECT`/`INSERT`; no public access.

### 4.5 Postgres RPCs (`SECURITY DEFINER`, `set search_path = public`)
1. **`public.create_online_order(p_payload jsonb)`** — granted `EXECUTE` to `anon, authenticated`.
   - Validates `channel in ('web','whatsapp')`, `fulfillment_type in ('pickup','cod')`, `store_settings` enables that fulfillment method, customer name/phone length, address presence when `cod`, items array non-empty and max 30 lines, each quantity 1–20.
   - For each item: fetches active `products` row, verifies `sold_out = false` and (when variant row exists in `public_variant_availability`) `in_stock = true`, fetches authoritative pricing from `public.get_product_price(p.id)` (computing `subtotal_qar`, `discount_qar`, `price_pending`).
   - Computes `delivery_fee_qar` from `store_settings` (0 for `pickup`, 0 when `free_delivery_min_qar` is set and net subtotal meets threshold, else `cod_fee_qar`).
   - Atomically increments `online_order_counters` for Qatar date, generates `TM-YYYYMMDD-XXXX`, inserts order + items, and returns `{ order_id, order_number, subtotal_qar, discount_qar, delivery_fee_qar, total_qar, has_pending_price, items }`.
2. **`public.track_online_order(p_order_number text, p_phone text)`** — granted `EXECUTE` to `anon, authenticated`.
   - Normalizes phone to last 8 digits (handles `+974` vs local `3xxxxxxx` seamlessly) and requires exact match on both `upper(order_number)` and normalized phone.
   - Returns order status, fulfillment type, totals, timestamps, masked area, and items (never leaks other customers' orders).
3. **Trigger `set_updated_at`** on `online_orders` and `store_settings`.

## 5. How WhatsApp Orders Auto-Capture

- **Website-initiated WhatsApp orders (Product page, Cart drawer, Checkout):**
  1. Clicking **Order via WhatsApp** first calls `create_online_order` with `channel: 'whatsapp'` (requires name + phone; if on PDP or Cart without contact details yet, opens a crisp 2-field mini-modal or navigates to `/checkout?mode=whatsapp` pre-focused).
  2. Server saves the real order (`TM-YYYYMMDD-XXXX`, `channel = 'whatsapp'`, `status = 'new'`).
  3. Immediately opens `https://wa.me/97431346654?text=...` containing the order number, itemized list with sizes & QAR totals, fulfillment option, and tracking link.
  - Note: Popup blockers can block `window.open` after an `await`, so after creating the order we also show a prominent instant **"Open WhatsApp now"** button on the confirmation card if the browser didn't auto-open.
- **Off-site direct WhatsApp / Instagram / walk-in messages:**
  - Cannot be read automatically without Meta WhatsApp Business Cloud API. Admin gets a clean **+ Add manual order** modal in Online Orders (`channel = 'manual'`) to log those in seconds.

## 6. Storefront UI, Buttons & UX Design Plan

### Visual Tokens (`storefront/src/app/globals.css`)
- **Canvas:** `#FCFBF9` (warm porcelain)
- **Soft surface:** `#F3EFE8` (sand cards, trust bar, drawer wells)
- **Ink / Primary CTA:** `#181614` (rich espresso charcoal)
- **Champagne accent:** `#B89B65` (focus rings, delicate borders, active highlights)
- **Bronze text accent:** `#7A5E2E` (high-contrast accessible gold text on light surfaces)
- **Olive status:** `#4F6354` (in-stock / confirmed / free-delivery progress)
- **Font wiring:** `--font-sans: var(--font-alexandria), "Alexandria", system-ui, sans-serif;` and `--font-wordmark: var(--font-aref-ruqaa), "Aref Ruqaa", serif;` + `font-variant-numeric: tabular-nums` on all prices, totals, badges, and counters.

### Modern Premium Buttons
- Replace sharp `0px` uppercase buttons with **tailored `10px` radius** primary/secondary buttons and **`9999px` pill** filter chips/badges/icon buttons.
- **Primary (`.btn-solid`):** Rich `#181614` fill, subtle inner top highlight (`inset 0 1px 0 rgba(255,255,255,.12)`), soft ambient shadow, smooth `transform: translateY(-1px)` hover lift, tactile `scale(0.985)` active press, sentence-case `font-weight: 500`.
- **Secondary (`.btn-outline`):** Clean porcelain/translucent fill with `1px` warm border, smooth shift to `#F3EFE8` + deeper border on hover.
- **Accent / WhatsApp (`.btn-accent` & `.btn-whatsapp`):** Warm bronze-champagne gradient/solid for Checkout confirm and refined deep forest `#1F4A37` (not garish neon green!) for WhatsApp buttons so everything feels luxury.
- **Inline states:** Loading spinner, instant checkmark confirmation (`Added to bag`), crisp `disabled` styling, visible champagne focus-visible ring.

### Storefront Pages & Components
- **Cart Context (`CartProvider.tsx`):** `localStorage` key `tam_cart_v1`, stores `{ key, productId, slug, name, name_ar, size, qty, price, basePrice, imageUrl, soldOut }`, live subtotal/savings/count, open/close drawer controls, toast notification.
- **Slim Promo Bar (`PromoBar.tsx`):** Renders active Qatar-time offer countdown summary OR editable `store_settings` promo bar text above the header.
- **Upgraded Header (`SiteHeader.tsx`):** Desktop nav (`Shop`, `Offers`, `New Arrivals`, `Track Order`, `Contact`), live **Bag icon + animated pill count**, search, wishlist, EN/AR switcher.
- **Cart Drawer (`CartDrawer.tsx`):** Slide-out drawer (RTL-aware: slides from start/end correctly!), free-delivery progress bar (when `free_delivery_min_qar` is configured), item quantity steppers (`−` / `+`), remove button, live savings summary, **Proceed to checkout**, **View full bag**, and **Order via WhatsApp**.
- **Product Card (`ProductCard.tsx`):** Crisp `3:4` portrait image, refined pill badges (`-20%`, `New`, `Sold out`), top-end wishlist heart button, hover **Quick Add** size strip on desktop (tapping an available size adds straight to bag and opens drawer).
- **Product Detail (`ProductDetailClient.tsx`):** Live per-size availability chips, **Size Guide** slide-over drawer (S–XL measurements in cm/in + modest fit note), quantity stepper, **Add to Bag**, **Order via WhatsApp**, delivery/pickup trust cards, and **mobile sticky Add to Bag bar**.
- **`/[lang]/cart`:** Dedicated full bag page (fallback/bookmarkable view with order summary + upsell back to shop).
- **`/[lang]/checkout`:** Two-column clean checkout:
  - Toggle cards: **Free Store Pickup (Al Aziziya)** vs **Cash on Delivery (Qatar)** (driven by live `store_settings`).
  - Dynamic Qatar blue-plate address fields (Area, Zone #, Street #, Building/Villa #, Flat/Floor, Landmark/note, and optional **Pin my location** button generating a free Google Maps link via browser geolocation — no Maps API key needed!) shown only for COD.
  - Device-local address autofill (`localStorage` key `tam_checkout_address_v1`) so repeat customers don't retype their address.
  - Submit options: **Place Order** (`channel = 'web'`) and **Place & Send on WhatsApp** (`channel = 'whatsapp'`, auto-captures order first and includes the formatted address + Maps pin link!).
  - Rich confirmation state with Order Number, copy button, fulfillment details, **Track Order** link, and **Open WhatsApp** button.
- **`/[lang]/orders`:** Guest order tracker (Order Number + Phone) showing clean progress timeline (`Placed → Confirmed → Preparing → Ready / Out for delivery → Delivered`), items, and totals.
- **Home Page (`/[lang]/page.tsx`):** Hero with upgraded modern buttons + subtle trust strip (`Free Al Aziziya Pickup · Cash on Delivery in Qatar · Crafted In-House`) directly below hero, curated collections, active licensed offer banner, and new arrivals with Quick Add.
- **Admin Console (`storefront/admin-app/`):**
  - New **Online Orders** nav item (`#online-orders`) with channel badge (`Web`, `WhatsApp`, `Manual`), fulfillment badge (`Pickup`, `COD`), status filter, status dropdown (`new → confirmed → preparing → ready_for_pickup → out_for_delivery → delivered → cancelled`), **Delivery & Storefront Settings** card (editing `store_settings`), **+ Add manual order** modal, one-tap **Copy address**, **Open in Maps** (when `map_url` present), and click-to-open **WhatsApp customer** button.
  - Kept strictly isolated inside `storefront/admin-app/` (served behind `ADMIN_ROUTE_SLUG` secret gate — never in `public/`).

## 7. Security & Verification

- Check live `online_orders` RLS: anonymous client cannot `SELECT` any rows directly, cannot bypass `create_online_order` pricing, and `track_online_order` fails cleanly if phone doesn't match.
- Verify `tsc --noEmit`, Next.js build (`next build` via Vercel deployment), EN/AR RTL layout, promo bar, bag drawer, checkout (both Pickup & COD + WhatsApp auto-capture), `/orders` tracker, and admin Online Orders panel + editable `store_settings`.
