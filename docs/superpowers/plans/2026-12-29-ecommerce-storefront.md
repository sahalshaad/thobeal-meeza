# Thobe Al-Meeza Full E-Commerce Storefront Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform Thobe Al-Meeza's bilingual Next.js storefront into a complete guest-checkout e-commerce store supporting Free Store Pickup (Al Aziziya) and Cash on Delivery (Qatar), auto-captured website WhatsApp orders, Qatar blue-plate address entry with optional GPS pin, admin-editable fulfillment settings, and modern premium button/UX styling.

**Architecture:** One idempotent Postgres migration adds `store_settings`, `online_order_counters`, `online_orders`, `online_order_items`, and two `SECURITY DEFINER` RPCs (`create_online_order` reusing `public.get_product_price(...)`, and `track_online_order` scoped by order number + normalized phone). Next.js storefront gains a `CartProvider`, slide-out `CartDrawer`, `PromoBar`, `SizeGuideModal`, modern button/token refresh in `globals.css`, quick-add `ProductCard`, mobile sticky add-to-bag bar, and `/[lang]/cart`, `/[lang]/checkout`, and `/[lang]/orders` pages. The gated admin console (`storefront/admin-app/`) adds modular `online-orders-store.js` and `online-orders-ui.js` (plus allowlist entries in `src/app/gate/[slug]/[[...asset]]/route.ts`).

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Supabase Postgres + RLS + PL/pgSQL RPCs, vanilla JS/CSS in gated admin console (`storefront/admin-app/`), Vercel CLI.

**Spec:** `docs/superpowers/specs/2026-12-29-ecommerce-storefront-design.md`

## Global Constraints
- Bilingual EN + AR (`dir="rtl"` for `/ar`), full copy parity in `storefront/src/lib/i18n.ts`.
- Palette: Porcelain `#FCFBF9`, Soft Sand `#F3EFE8`, Espresso Charcoal `#181614`, Champagne `#B89B65`, Bronze `#7A5E2E`, Olive `#4F6354`.
- Typography: `var(--font-alexandria)` + `var(--font-aref-ruqaa)` for Arabic wordmark only; sentence case everywhere; `font-variant-numeric: tabular-nums` on prices/totals/quantities.
- No online payment gateway in Phase 1; fulfillment is strictly `pickup` (`pay_on_pickup`) and `cod` (`cod`).
- Never allow public `SELECT` on `online_orders` or `online_order_items`; never trust client-submitted prices, discounts, or delivery fees.
- Never leak `ADMIN_ROUTE_SLUG` or `/admin` in `robots.txt` or public bundles; admin assets stay in `storefront/admin-app/`.
- Do not commit/push to GitHub without explicit user request.

## Review Focus
1. Client sends tampered unit prices or delivery fee in `create_online_order` payload -> RPC ignores them and computes totals purely from `public.get_product_price(product_id)` and `public.store_settings`.
2. Customer submits `cod` order without `area`/`street_no`/`building_no`, or with an unsafe `map_url` (e.g., `javascript:...`) -> RPC and UI reject missing required COD address fields and only accept `https://` Google Maps URLs.
3. Popup blocker prevents `window.open("https://wa.me/...")` after `await` on WhatsApp checkout -> confirmation screen renders a clear primary **"Open WhatsApp now"** button containing the pre-filled message + order number.
4. Product has `price = null` ("Ask for price") -> checkout marks `price_pending = true` on the item and order summary clearly notes staff will confirm price on WhatsApp/call instead of showing `QAR 0`.
5. Guest tries tracking another person's order with mismatched phone number or wrong format (`+974 5512 3456` vs `55123456`) -> `track_online_order` normalizes to last 8 digits, returns empty on mismatch, and hides full street/building/flat on success (shows only `area`).

---

### Task 1: Supabase Migration (`store_settings`, `online_orders`, `online_order_items`, RPCs)
**Files:**
- Create: `supabase/migrations/20261229000001_online_orders.sql`
- Verify: apply migration via Supabase CLI if authenticated/linked, else report exact SQL file ready to run in SQL Editor (never silently skip verification).

**Interfaces:**
- Produces:
  - `public.store_settings` (singleton `id = 1`, public `SELECT`, admin `INSERT`/`UPDATE`)
  - `public.online_order_counters` (private daily sequence in `Asia/Qatar`)
  - `public.online_orders` (structured Qatar address: `area`, `zone_no`, `street_no`, `building_no`, `flat_no`, `zone_street_building`, `map_url`, `notes`, `channel`, `fulfillment_type`, `payment_method`, `status`, totals)
  - `public.online_order_items` (line items with `price_pending`, `moci_licence_no`)
  - `public.create_online_order(p_payload jsonb) returns jsonb` (`anon, authenticated` execute)
  - `public.track_online_order(p_order_number text, p_phone text) returns jsonb` (`anon, authenticated` execute)

### Task 2: Storefront Domain Helpers & Bilingual Dictionary
**Files:**
- Create: `storefront/src/lib/orders.ts` (types, Qatar areas list, `safeGoogleMapsUrl`, `formatQatarAddress`, `buildOrderWhatsAppUrl`, `loadStoreSettings`, `createOnlineOrder`, `trackOnlineOrder`)
- Modify: `storefront/src/lib/i18n.ts` (full EN/AR copy for promo bar, bag drawer, quick-add, size guide, cart, checkout, Qatar address fields, GPS pin, WhatsApp auto-capture, order confirmation, order tracker, status labels)

### Task 3: Design System, Premium Modern Buttons & Shared E-Commerce Styles
**Files:**
- Modify: `storefront/src/app/globals.css` (updated tokens, `var(--font-alexandria)` wiring, tabular numerals, tailored `10px` radius modern buttons with subtle sheen/lift/press/loading/success states, pill chips, refined promo bar, trust strip, cart drawer, size guide modal, mobile sticky bar, checkout cards, order timeline, RTL parity, reduced-motion support)

### Task 4: Cart State, Promo Bar, Header Bag Badge, Slide-Out Cart Drawer & Layout Wiring
**Files:**
- Create: `storefront/src/components/CartProvider.tsx` (`localStorage` key `tam_cart_v1`, live count/subtotal/savings, drawer open/close, toast)
- Create: `storefront/src/components/CartDrawer.tsx` (RTL-aware slide-out drawer, free-delivery progress bar, qty steppers, remove, Proceed to checkout, View full bag, Order via WhatsApp)
- Create: `storefront/src/components/PromoBar.tsx` (live offer OR `store_settings` promo bar)
- Modify: `storefront/src/app/layout.tsx` (wrap app in `CartProvider` + render `CartDrawer`)
- Modify: `storefront/src/components/PageShell.tsx` (pass `store_settings` + active offer to `PromoBar`)
- Modify: `storefront/src/components/SiteHeader.tsx` (add Track Order link, live Bag button with animated pill count, upgraded mobile drawer links)
- Modify: `storefront/src/components/SiteFooter.tsx` (add Bag + Track Order links)

### Task 5: Elevated Home, Product Cards (Quick Add), Product Detail (Size Guide + Mobile Sticky Bar)
**Files:**
- Modify: `storefront/src/components/ProductCard.tsx` (modern pill badges, hover Quick Add size strip, inline added feedback, wishlist heart styling)
- Create: `storefront/src/components/SizeGuideModal.tsx` (S–XL modest fit chart in cm/in, Escape + focus close)
- Modify: `storefront/src/components/ProductDetailClient.tsx` (live per-size stock chips, Size Guide trigger, qty stepper, Add to Bag + Order via WhatsApp quick modal/auto-capture, delivery/pickup trust cards, mobile sticky Add to Bag bar)
- Modify: `storefront/src/app/[lang]/page.tsx` (trust strip below hero, polished CTAs)

### Task 6: Cart, Checkout (Pickup + COD + Qatar Address + Auto-Captured WhatsApp), & Track Order Pages
**Files:**
- Create: `storefront/src/app/[lang]/cart/page.tsx` and `storefront/src/components/CartView.tsx`
- Create: `storefront/src/app/[lang]/checkout/page.tsx` and `storefront/src/components/CheckoutClient.tsx` (Pickup vs COD cards, Qatar blue-plate fields, free browser GPS pin button, `localStorage` address autofill, Place Order + Place & Send on WhatsApp with confirmation card + fallback "Open WhatsApp now" button + Copy order number)
- Create: `storefront/src/app/[lang]/orders/page.tsx` and `storefront/src/components/OrderTrackerClient.tsx` (order number + phone lookup, live status timeline, area-only privacy)

### Task 7: Admin Console — Online Orders, Manual Order Entry & Editable Delivery Settings
**Files:**
- Create: `storefront/admin-app/online-orders-store.js`
- Create: `storefront/admin-app/online-orders-ui.js`
- Modify: `storefront/admin-app/index.html` (add `Online Orders` nav link + `<section id="view-online-orders">` + script tags)
- Modify: `storefront/admin-app/admin.js` (register view & load badge count if needed)
- Modify: `storefront/src/app/gate/[slug]/[[...asset]]/route.ts` (allowlist `online-orders-store.js` and `online-orders-ui.js`)

### Task 8: Verification
- Run `npm --prefix /Users/sahal/Downloads/thobe-al-meeza/storefront run typecheck`
- Run `npm --prefix /Users/sahal/Downloads/thobe-al-meeza/storefront run build`
- Smoke-test helper logic (`safeGoogleMapsUrl`, `formatQatarAddress`, `buildOrderWhatsAppUrl`, phone normalization) via node/tsx script.
- Check `git status` and report clearly (wait for explicit request before committing/pushing to GitHub and deploying!).
