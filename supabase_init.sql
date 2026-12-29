-- ==========================================================================
-- Thobe Al-Meeza — Combined Fresh Database Initialization Script
-- Run ONCE on a brand-new, empty Supabase project in SQL Editor.
-- Includes:
--   1. schema.sql
--   2. migration_physical_shop.sql
--   3. migration_crm.sql
--   4. migration_purchases_production.sql
--   5. migration_employees.sql
--   6. migration_employee_records.sql
--   7. migration_storefront_multipage.sql
--   8. migration_dashboard.sql
--
-- After running:
--   1. Authentication -> Users -> Add user (Owner email/password, Auto Confirm)
--   2. Run the Owner grant inserts (admins + staff_profiles) with your email
--   3. Enable TOTP MFA under Authentication -> Sign In / Providers -> MFA
-- ==========================================================================

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [1/8] schema.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- Fresh schema for Thobe Al-Meeza for Women's Sewing (ready-made dress shop)
-- After running this file on a brand-new Supabase database, run migration_physical_shop.sql
-- to enable Physical Shop management (shared per-size stock, POS billing, receipts, barcodes,
-- returns, expenses, daily cash closing, profit reporting & Owner/Cashier RLS).
-- For existing databases, run migration_ready_made.sql, migration_storefront_cms.sql,
-- and migration_physical_shop.sql (after taking a database backup).

create table admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  price numeric check (price >= 0),
  image_url text,
  sizes text[] not null default array['S','M','L','XL'],
  sold_out boolean not null default false,
  active boolean not null default true,
  created_at timestamptz default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  product text not null check (length(product) <= 120),
  size text not null default '' check (length(size) <= 40),
  quantity integer not null default 1 check (quantity >= 1 and quantity <= 50),
  name text not null check (length(name) <= 80),
  phone text not null check (length(phone) <= 20),
  notes text check (length(notes) <= 500),
  status text not null default 'new'
    check (status in ('new','confirmed','ready','delivered','cancelled')),
  created_at timestamptz default now()
);

-- Editable storefront banners, category tabs, editorial tiles, collection tiles & real discount offer
create table site_content (
  key text primary key check (key in ('hero','tabs','editorial','collections','offer')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

create function is_admin() returns boolean
  language sql security definer set search_path = public
  as $$ select exists(select 1 from admins where user_id = auth.uid()) $$;

alter table admins enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table site_content enable row level security;

create policy "public reads shown" on products for select using (active);
create policy "admin products" on products for all using (is_admin()) with check (is_admin());
create policy "public places order" on orders for insert
  with check (status = 'new' and quantity >= 1 and quantity <= 50);
create policy "admin orders" on orders for all using (is_admin()) with check (is_admin());
create policy "public reads site content" on site_content for select using (true);
create policy "admin site content" on site_content for all using (is_admin()) with check (is_admin());

insert into storage.buckets (id, name, public) values ('products', 'products', true);
create policy "admin uploads" on storage.objects for insert
  with check (bucket_id = 'products' and is_admin());

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [2/8] migration_physical_shop.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Physical Shop Management Migration (Non-Destructive)
-- Safe to run on an existing Supabase DB AFTER taking a backup.
-- Idempotent where possible. Keeps existing products, orders, admins & CMS.
-- Currency: QAR (numeric(12,2)). NO TAX. Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Staff Roles (extends existing admins table; migrates existing admins as 'owner')
create table if not exists public.staff_profiles (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  role text not null check (role in ('owner', 'cashier')),
  max_discount_pct numeric(5,2) not null default 0 check (max_discount_pct >= 0 and max_discount_pct <= 100),
  max_discount_qar numeric(12,2) not null default 0 check (max_discount_qar >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Seed existing admins as owners (non-destructive)
insert into public.staff_profiles (user_id, display_name, role, max_discount_pct, max_discount_qar, active)
select a.user_id, 'Owner', 'owner', 100, 999999.99, true
from public.admins a
on conflict (user_id) do nothing;

-- Role helper functions (SECURITY DEFINER, fixed search_path)
create or replace function public.get_staff_role()
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role from public.staff_profiles
  where user_id = auth.uid() and active = true
  limit 1;
$$;

create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(public.get_staff_role() = 'owner', false)
      or exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.is_cashier()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(public.get_staff_role() = 'cashier', false);
$$;

create or replace function public.is_staff()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or public.is_cashier();
$$;

-- Keep legacy is_admin() aligned with Owner role
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner();
$$;

-- Business date helper in Asia/Qatar
create or replace function public.qatar_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Qatar')::date;
$$;

-- 2. Sequential Counters (gapless inside locked transaction)
create table if not exists public.receipt_counters (
  key text primary key,
  prefix text not null,
  last_no bigint not null default 0
);

insert into public.receipt_counters (key, prefix, last_no) values
  ('pos_receipt', 'TAM', 0),
  ('pos_return', 'RET', 0),
  ('variant_barcode', 'TM', 1000)
on conflict (key) do nothing;

create or replace function public.next_seq_code(p_key text, p_with_year boolean default true)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text;
  v_no bigint;
begin
  update public.receipt_counters
  set last_no = last_no + 1
  where key = p_key
  returning prefix, last_no into v_prefix, v_no;

  if not found then
    raise exception 'COUNTER_NOT_FOUND:%', p_key;
  end if;

  if p_with_year then
    return format('%s-%s-%s', v_prefix, to_char(public.qatar_today(), 'YYYY'), lpad(v_no::text, 6, '0'));
  end if;
  return format('%s%s', v_prefix, lpad(v_no::text, 6, '0'));
end;
$$;

-- 3. Per-dress + per-size variants (NO cost column here so Cashiers cannot read costs)
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null check (length(trim(size)) > 0 and length(size) <= 40),
  sku text not null default '',
  barcode text not null unique check (length(trim(barcode)) > 0 and length(barcode) <= 64),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  damaged_qty integer not null default 0 check (damaged_qty >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, size)
);

create index if not exists idx_product_variants_product on public.product_variants(product_id);
create index if not exists idx_product_variants_barcode on public.product_variants(barcode);

-- Separate Owner-only cost table (RLS is row-level, not column-level)
create table if not exists public.variant_costs (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  updated_by uuid references auth.users,
  updated_at timestamptz not null default now()
);

-- Public-safe view: exposes ONLY in_stock boolean per size, NEVER quantities or cost
create or replace view public.public_variant_status as
select
  pv.product_id,
  pv.size,
  (pv.active and pv.stock_qty > 0) as in_stock
from public.product_variants pv
join public.products p on p.id = pv.product_id
where p.active = true and pv.active = true;

grant select on public.public_variant_status to anon, authenticated;

-- Auto-sync products.sold_out whenever variants change
create or replace function public.sync_product_sold_out()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pid uuid;
  v_has_variants boolean;
  v_any_in_stock boolean;
begin
  v_pid := coalesce(new.product_id, old.product_id);

  select exists(
    select 1 from public.product_variants where product_id = v_pid and active = true
  ) into v_has_variants;

  -- Only auto-flip sold_out once variants exist for this product
  if v_has_variants then
    select exists(
      select 1 from public.product_variants
      where product_id = v_pid and active = true and stock_qty > 0
    ) into v_any_in_stock;

    update public.products
    set sold_out = not v_any_in_stock
    where id = v_pid;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_product_sold_out on public.product_variants;
create trigger trg_sync_product_sold_out
after insert or update of stock_qty, active or delete on public.product_variants
for each row execute function public.sync_product_sold_out();

-- Backfill variants for existing products (starts at stock_qty = 0 until Owner enters opening stock)
do $$
declare
  r record;
  v_size text;
begin
  for r in select id, name, sizes from public.products loop
    if array_length(r.sizes, 1) is null then
      continue;
    end if;
    foreach v_size in array r.sizes loop
      v_size := trim(v_size);
      if v_size = '' then
        continue;
      end if;
      if not exists (
        select 1 from public.product_variants where product_id = r.id and size = v_size
      ) then
        insert into public.product_variants (product_id, size, sku, barcode, stock_qty, damaged_qty, active)
        values (
          r.id,
          v_size,
          upper(left(regexp_replace(r.name, '[^a-zA-Z0-9]+', '', 'g'), 6)) || '-' || upper(v_size),
          public.next_seq_code('variant_barcode', false),
          0,
          0,
          true
        );
      end if;
    end loop;
  end loop;
end $$;

-- 4. Immutable Stock Movement Ledger
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  movement_type text not null check (movement_type in (
    'opening_stock','new_stock','sale','return','return_damaged',
    'cancel_sale','exchange_in','exchange_out','adjustment','web_order','web_order_cancel'
  )),
  qty_delta integer not null,
  stock_after integer not null check (stock_after >= 0),
  ref_type text not null default '',
  ref_id uuid,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 300),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_movements_variant on public.stock_movements(variant_id, created_at desc);

-- 5. Daily Cash Closing (Owner-only; locks business_date in Asia/Qatar)
create table if not exists public.daily_closings (
  business_date date primary key,
  opening_cash numeric(12,2) not null default 0 check (opening_cash >= 0),
  cash_sales numeric(12,2) not null default 0,
  card_sales numeric(12,2) not null default 0,
  cash_refunds numeric(12,2) not null default 0,
  card_refunds numeric(12,2) not null default 0,
  cash_expenses numeric(12,2) not null default 0,
  card_expenses numeric(12,2) not null default 0,
  expected_cash numeric(12,2) not null default 0,
  counted_cash numeric(12,2),
  difference numeric(12,2),
  status text not null default 'open' check (status in ('open','locked')),
  notes text not null default '',
  locked_by uuid references auth.users,
  locked_at timestamptz,
  updated_at timestamptz not null default now()
);

create or replace function public.assert_day_open(p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.daily_closings
    where business_date = p_date and status = 'locked'
  ) then
    raise exception 'DAY_LOCKED:%', p_date;
  end if;
end;
$$;

-- 6. Sales & Sale Items (never deleted — cancel or return with reason)
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  idempotency_key uuid not null unique,
  business_date date not null default public.qatar_today(),
  cashier_id uuid references auth.users,
  cashier_name text not null default '',
  customer_name text not null default '' check (length(customer_name) <= 100),
  customer_phone text not null default '' check (length(customer_phone) <= 25),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total numeric(12,2) not null check (total >= 0),
  payment_method text not null check (payment_method in ('cash','card')),
  payment_note text not null default '' check (length(payment_note) <= 100),
  status text not null default 'completed'
    check (status in ('completed','partially_returned','returned','cancelled')),
  cancel_reason text not null default '',
  cancelled_by uuid references auth.users,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_date on public.sales(business_date, created_at desc);
create index if not exists idx_sales_phone on public.sales(customer_phone);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_name_snapshot text not null,
  size_snapshot text not null,
  barcode_snapshot text not null,
  unit_price numeric(12,2) not null check (unit_price >= 0),
  qty integer not null check (qty > 0),
  returned_qty integer not null default 0 check (returned_qty >= 0 and returned_qty <= qty),
  line_total numeric(12,2) not null check (line_total >= 0)
);

create index if not exists idx_sale_items_sale on public.sale_items(sale_id);

-- Separate Owner-only cost snapshot table (for accurate profit report)
create table if not exists public.sale_item_costs (
  sale_item_id uuid primary key references public.sale_items(id) on delete restrict,
  unit_cost_snapshot numeric(12,2) not null default 0 check (unit_cost_snapshot >= 0)
);

-- 7. Returns & Exchanges
create table if not exists public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  return_no text not null unique,
  sale_id uuid not null references public.sales(id) on delete restrict,
  idempotency_key uuid not null unique,
  business_date date not null default public.qatar_today(),
  refund_amount numeric(12,2) not null check (refund_amount >= 0),
  refund_method text not null check (refund_method in ('cash','card')),
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 300),
  exchange_sale_id uuid references public.sales(id),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_sale_returns_sale on public.sale_returns(sale_id);
create index if not exists idx_sale_returns_date on public.sale_returns(business_date);

create table if not exists public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sale_returns(id) on delete restrict,
  sale_item_id uuid not null references public.sale_items(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  qty integer not null check (qty > 0),
  condition text not null check (condition in ('resellable','damaged')),
  refund_amount numeric(12,2) not null check (refund_amount >= 0)
);

-- 8. Expenses (Owner-only) + private receipt storage bucket
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_date date not null default public.qatar_today(),
  category text not null check (length(trim(category)) > 0 and length(category) <= 60),
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','card')),
  notes text not null default '' check (length(notes) <= 300),
  receipt_path text not null default '',
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_expenses_date on public.expenses(business_date);

-- Track whether web order has reserved stock (so confirm deducts once and cancel restores once)
alter table public.orders
  add column if not exists stock_deducted boolean not null default false;

alter table public.orders
  add column if not exists variant_id uuid references public.product_variants(id);

-- Private storage bucket for expense receipts (Owner only, max 5MB, MIME allowlist)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

-- 9. Enable RLS & Strict Policies
alter table public.staff_profiles enable row level security;
alter table public.receipt_counters enable row level security;
alter table public.product_variants enable row level security;
alter table public.variant_costs enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_item_costs enable row level security;
alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.expenses enable row level security;
alter table public.daily_closings enable row level security;

-- staff_profiles: Owner full; Cashier read own row only
drop policy if exists "staff reads self" on public.staff_profiles;
create policy "staff reads self" on public.staff_profiles for select using (user_id = auth.uid());
drop policy if exists "owner manages staff" on public.staff_profiles;
create policy "owner manages staff" on public.staff_profiles for all using (public.is_owner()) with check (public.is_owner());

-- product_variants: Staff read; Owner write; Public DENIED (uses public_variant_status view instead)
drop policy if exists "staff reads variants" on public.product_variants;
create policy "staff reads variants" on public.product_variants for select using (public.is_staff());
drop policy if exists "owner manages variants" on public.product_variants;
create policy "owner manages variants" on public.product_variants for all using (public.is_owner()) with check (public.is_owner());

-- Owner-only cost tables (Cashier & Public DENIED)
drop policy if exists "owner variant costs" on public.variant_costs;
create policy "owner variant costs" on public.variant_costs for all using (public.is_owner()) with check (public.is_owner());

drop policy if exists "owner sale item costs" on public.sale_item_costs;
create policy "owner sale item costs" on public.sale_item_costs for all using (public.is_owner()) with check (public.is_owner());

-- Immutable stock movements: Owner read only (all writes via SECURITY DEFINER RPCs)
drop policy if exists "owner reads stock movements" on public.stock_movements;
create policy "owner reads stock movements" on public.stock_movements for select using (public.is_owner());

-- sales & sale_items & returns: Staff read only (all writes via atomic RPCs; NO delete!)
drop policy if exists "staff reads sales" on public.sales;
create policy "staff reads sales" on public.sales for select using (public.is_staff());
drop policy if exists "staff reads sale items" on public.sale_items;
create policy "staff reads sale items" on public.sale_items for select using (public.is_staff());
drop policy if exists "staff reads sale returns" on public.sale_returns;
create policy "staff reads sale returns" on public.sale_returns for select using (public.is_staff());
drop policy if exists "staff reads sale return items" on public.sale_return_items;
create policy "staff reads sale return items" on public.sale_return_items for select using (public.is_staff());

-- expenses & daily_closings: Owner ONLY
drop policy if exists "owner manages expenses" on public.expenses;
create policy "owner manages expenses" on public.expenses for all using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owner manages closings" on public.daily_closings;
create policy "owner manages closings" on public.daily_closings for all using (public.is_owner()) with check (public.is_owner());

-- expense-receipts private storage policies: Owner ONLY
drop policy if exists "owner reads expense receipts" on storage.objects;
create policy "owner reads expense receipts" on storage.objects for select
  using (bucket_id = 'expense-receipts' and public.is_owner());
drop policy if exists "owner uploads expense receipts" on storage.objects;
create policy "owner uploads expense receipts" on storage.objects for insert
  with check (bucket_id = 'expense-receipts' and public.is_owner());
drop policy if exists "owner deletes expense receipts" on storage.objects;
create policy "owner deletes expense receipts" on storage.objects for delete
  using (bucket_id = 'expense-receipts' and public.is_owner());

-- ==========================================================================
-- 10. Atomic Transaction RPCs (SECURITY DEFINER, sorted row locks)
-- ==========================================================================

-- Helper: sync/create variants for a product whenever saved in admin
create or replace function public.ensure_product_variants(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod record;
  v_size text;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  select id, name, sizes into v_prod from public.products where id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;

  foreach v_size in array coalesce(v_prod.sizes, array[]::text[]) loop
    v_size := trim(v_size);
    if v_size = '' then continue; end if;
    insert into public.product_variants (product_id, size, sku, barcode, stock_qty, damaged_qty, active)
    values (
      v_prod.id,
      v_size,
      upper(left(regexp_replace(v_prod.name, '[^a-zA-Z0-9]+', '', 'g'), 6)) || '-' || upper(v_size),
      public.next_seq_code('variant_barcode', false),
      0, 0, true
    )
    on conflict (product_id, size) do update set active = true, updated_at = now();
  end loop;
end;
$$;

-- A. Atomic POS Sale (single transaction, idempotent, deadlock-free sorted FOR UPDATE)
create or replace function public.complete_pos_sale(
  p_idempotency_key uuid,
  p_items jsonb,               -- [{ variant_id, qty }]
  p_discount_amount numeric,   -- QAR, 2 decimals
  p_payment_method text,       -- 'cash' | 'card'
  p_payment_note text default '',
  p_customer_name text default '',
  p_customer_phone text default '',
  p_exchange_from_sale_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.sales%rowtype;
  v_today date := public.qatar_today();
  v_staff public.staff_profiles%rowtype;
  v_is_owner boolean := public.is_owner();
  v_subtotal numeric(12,2) := 0;
  v_discount numeric(12,2) := round(coalesce(p_discount_amount, 0), 2);
  v_total numeric(12,2);
  v_receipt_no text;
  v_sale_id uuid;
  v_item record;
  v_var record;
  v_cost numeric(12,2);
  v_line_total numeric(12,2);
  v_sale_item_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_cashier_name text;
  v_move_type text := case when p_exchange_from_sale_id is not null then 'exchange_out' else 'sale' end;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_idempotency_key is null then
    raise exception 'MISSING_IDEMPOTENCY_KEY';
  end if;

  -- Idempotency check: return existing receipt if double-tapped or retried
  select * into v_existing from public.sales where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'duplicate', true,
      'sale_id', v_existing.id,
      'receipt_no', v_existing.receipt_no,
      'subtotal', v_existing.subtotal,
      'discount_amount', v_existing.discount_amount,
      'total', v_existing.total,
      'payment_method', v_existing.payment_method,
      'business_date', v_existing.business_date,
      'created_at', v_existing.created_at
    );
  end if;

  if p_payment_method not in ('cash','card') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART';
  end if;

  if v_discount < 0 then
    raise exception 'INVALID_DISCOUNT';
  end if;

  perform public.assert_day_open(v_today);

  select * into v_staff from public.staff_profiles where user_id = auth.uid();
  v_cashier_name := coalesce(nullif(v_staff.display_name, ''), case when v_is_owner then 'Owner' else 'Cashier' end);

  -- Lock all requested variants in sorted variant_id order (prevents deadlocks!)
  for v_item in
    select (elem->>'variant_id')::uuid as variant_id,
           sum((elem->>'qty')::integer) as qty
    from jsonb_array_elements(p_items) elem
    group by (elem->>'variant_id')::uuid
    order by (elem->>'variant_id')::uuid
  loop
    if v_item.qty is null or v_item.qty <= 0 then
      raise exception 'INVALID_QTY';
    end if;

    select pv.*, p.name as product_name, p.price as unit_price
    into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id and pv.active = true
    for update of pv;

    if not found then
      raise exception 'VARIANT_NOT_FOUND:%', v_item.variant_id;
    end if;

    if v_var.unit_price is null then
      raise exception 'PRICE_NOT_SET:%', v_var.product_name;
    end if;

    if v_var.stock_qty < v_item.qty then
      raise exception 'INSUFFICIENT_STOCK:% (%) has only % left', v_var.product_name, v_var.size, v_var.stock_qty;
    end if;

    v_subtotal := v_subtotal + round(v_var.unit_price * v_item.qty, 2);
  end loop;

  if v_discount > v_subtotal then
    raise exception 'DISCOUNT_EXCEEDS_SUBTOTAL';
  end if;

  -- Enforce Cashier discount cap server-side
  if not v_is_owner then
    if v_staff.max_discount_qar is not null and v_discount > v_staff.max_discount_qar then
      raise exception 'DISCOUNT_LIMIT_EXCEEDED:Max QAR %', v_staff.max_discount_qar;
    end if;
    if v_subtotal > 0 and (v_discount / v_subtotal * 100) > coalesce(v_staff.max_discount_pct, 0) then
      raise exception 'DISCOUNT_LIMIT_EXCEEDED:Max % %%', coalesce(v_staff.max_discount_pct, 0);
    end if;
  end if;

  v_total := round(v_subtotal - v_discount, 2);
  v_receipt_no := public.next_seq_code('pos_receipt', true);

  insert into public.sales (
    receipt_no, idempotency_key, business_date, cashier_id, cashier_name,
    customer_name, customer_phone, subtotal, discount_amount, total,
    payment_method, payment_note, status
  ) values (
    v_receipt_no, p_idempotency_key, v_today, auth.uid(), v_cashier_name,
    left(coalesce(trim(p_customer_name), ''), 100),
    left(coalesce(trim(p_customer_phone), ''), 25),
    v_subtotal, v_discount, v_total,
    p_payment_method, left(coalesce(trim(p_payment_note), ''), 100), 'completed'
  ) returning id into v_sale_id;

  -- Decrement stock, write sale_items, owner cost snapshot, and stock movement ledger
  for v_item in
    select (elem->>'variant_id')::uuid as variant_id,
           sum((elem->>'qty')::integer) as qty
    from jsonb_array_elements(p_items) elem
    group by (elem->>'variant_id')::uuid
    order by (elem->>'variant_id')::uuid
  loop
    select pv.*, p.name as product_name, p.price as unit_price
    into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id;

    update public.product_variants
    set stock_qty = stock_qty - v_item.qty, updated_at = now()
    where id = v_item.variant_id
    returning stock_qty into v_var.stock_qty;

    v_line_total := round(v_var.unit_price * v_item.qty, 2);

    insert into public.sale_items (
      sale_id, variant_id, product_name_snapshot, size_snapshot, barcode_snapshot,
      unit_price, qty, returned_qty, line_total
    ) values (
      v_sale_id, v_var.id, v_var.product_name, v_var.size, v_var.barcode,
      round(v_var.unit_price, 2), v_item.qty, 0, v_line_total
    ) returning id into v_sale_item_id;

    select coalesce(cost_price, 0) into v_cost
    from public.variant_costs where variant_id = v_var.id;

    insert into public.sale_item_costs (sale_item_id, unit_cost_snapshot)
    values (v_sale_item_id, coalesce(v_cost, 0));

    insert into public.stock_movements (
      variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_var.id, v_move_type, -v_item.qty, v_var.stock_qty, 'sale', v_sale_id,
      'Receipt ' || v_receipt_no, auth.uid()
    );

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'sale_item_id', v_sale_item_id,
      'variant_id', v_var.id,
      'name', v_var.product_name,
      'size', v_var.size,
      'barcode', v_var.barcode,
      'unit_price', round(v_var.unit_price, 2),
      'qty', v_item.qty,
      'line_total', v_line_total
    ));
  end loop;

  return jsonb_build_object(
    'duplicate', false,
    'sale_id', v_sale_id,
    'receipt_no', v_receipt_no,
    'business_date', v_today,
    'cashier_name', v_cashier_name,
    'subtotal', v_subtotal,
    'discount_amount', v_discount,
    'total', v_total,
    'payment_method', p_payment_method,
    'payment_note', left(coalesce(trim(p_payment_note), ''), 100),
    'customer_name', left(coalesce(trim(p_customer_name), ''), 100),
    'customer_phone', left(coalesce(trim(p_customer_phone), ''), 25),
    'items', v_lines,
    'created_at', now()
  );
end;
$$;

-- B. Atomic Return (prevents returning more than sold; resellable vs damaged)
create or replace function public.process_pos_return(
  p_idempotency_key uuid,
  p_sale_id uuid,
  p_items jsonb,         -- [{ sale_item_id, qty, condition: 'resellable'|'damaged' }]
  p_refund_method text,  -- 'cash' | 'card'
  p_reason text,
  p_exchange_sale_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.sale_returns%rowtype;
  v_sale public.sales%rowtype;
  v_today date := public.qatar_today();
  v_return_no text;
  v_return_id uuid;
  v_item record;
  v_si public.sale_items%rowtype;
  v_new_stock integer;
  v_refund_total numeric(12,2) := 0;
  v_line_refund numeric(12,2);
  v_all_returned boolean;
  v_ratio numeric;
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_idempotency_key is null then
    raise exception 'MISSING_IDEMPOTENCY_KEY';
  end if;

  select * into v_existing from public.sale_returns where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'duplicate', true,
      'return_id', v_existing.id,
      'return_no', v_existing.return_no,
      'refund_amount', v_existing.refund_amount,
      'refund_method', v_existing.refund_method
    );
  end if;

  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  if p_refund_method not in ('cash','card') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  perform public.assert_day_open(v_today);

  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'SALE_NOT_FOUND';
  end if;
  if v_sale.status = 'cancelled' then
    raise exception 'SALE_CANCELLED';
  end if;

  -- Proportional discount ratio so refunds never exceed net amount paid
  v_ratio := case when v_sale.subtotal > 0 then v_sale.total / v_sale.subtotal else 1 end;

  v_return_no := public.next_seq_code('pos_return', true);

  insert into public.sale_returns (
    return_no, sale_id, idempotency_key, business_date, refund_amount,
    refund_method, reason, exchange_sale_id, created_by
  ) values (
    v_return_no, p_sale_id, p_idempotency_key, v_today, 0,
    p_refund_method, left(trim(p_reason), 300), p_exchange_sale_id, auth.uid()
  ) returning id into v_return_id;

  for v_item in
    select (elem->>'sale_item_id')::uuid as sale_item_id,
           (elem->>'qty')::integer as qty,
           coalesce(elem->>'condition', 'resellable') as condition
    from jsonb_array_elements(p_items) elem
    order by (elem->>'sale_item_id')::uuid
  loop
    if v_item.qty is null or v_item.qty <= 0 then
      raise exception 'INVALID_QTY';
    end if;
    if v_item.condition not in ('resellable','damaged') then
      raise exception 'INVALID_CONDITION';
    end if;

    select * into v_si from public.sale_items
    where id = v_item.sale_item_id and sale_id = p_sale_id
    for update;

    if not found then
      raise exception 'SALE_ITEM_NOT_FOUND';
    end if;

    if v_si.returned_qty + v_item.qty > v_si.qty then
      raise exception 'RETURN_EXCEEDS_SOLD:% (%) max returnable %',
        v_si.product_name_snapshot, v_si.size_snapshot, (v_si.qty - v_si.returned_qty);
    end if;

    v_line_refund := round(v_si.unit_price * v_item.qty * v_ratio, 2);
    v_refund_total := v_refund_total + v_line_refund;

    update public.sale_items
    set returned_qty = returned_qty + v_item.qty
    where id = v_si.id;

    insert into public.sale_return_items (
      return_id, sale_item_id, variant_id, qty, condition, refund_amount
    ) values (
      v_return_id, v_si.id, v_si.variant_id, v_item.qty, v_item.condition, v_line_refund
    );

    if v_item.condition = 'resellable' then
      update public.product_variants
      set stock_qty = stock_qty + v_item.qty, updated_at = now()
      where id = v_si.variant_id
      returning stock_qty into v_new_stock;

      insert into public.stock_movements (
        variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_si.variant_id,
        case when p_exchange_sale_id is not null then 'exchange_in' else 'return' end,
        v_item.qty, v_new_stock, 'return', v_return_id,
        v_return_no || ': ' || left(trim(p_reason), 220), auth.uid()
      );
    else
      update public.product_variants
      set damaged_qty = damaged_qty + v_item.qty, updated_at = now()
      where id = v_si.variant_id
      returning stock_qty into v_new_stock;

      insert into public.stock_movements (
        variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_si.variant_id, 'return_damaged', 0, v_new_stock, 'return', v_return_id,
        v_return_no || ' (damaged - not for resale): ' || left(trim(p_reason), 200), auth.uid()
      );
    end if;
  end loop;

  update public.sale_returns set refund_amount = v_refund_total where id = v_return_id;

  select bool_and(returned_qty = qty) into v_all_returned
  from public.sale_items where sale_id = p_sale_id;

  update public.sales
  set status = case when v_all_returned then 'returned' else 'partially_returned' end
  where id = p_sale_id;

  return jsonb_build_object(
    'duplicate', false,
    'return_id', v_return_id,
    'return_no', v_return_no,
    'sale_id', p_sale_id,
    'refund_amount', v_refund_total,
    'refund_method', p_refund_method
  );
end;
$$;

-- B2. Atomic Exchange (return original item(s) + ring up replacement(s) in one transaction)
create or replace function public.process_pos_exchange(
  p_return_idempotency_key uuid,
  p_sale_idempotency_key uuid,
  p_original_sale_id uuid,
  p_return_items jsonb,     -- [{ sale_item_id, qty, condition }]
  p_new_items jsonb,        -- [{ variant_id, qty }]
  p_discount_amount numeric,
  p_payment_method text,    -- 'cash' | 'card' (method for net difference)
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale_res jsonb;
  v_ret_res jsonb;
  v_net numeric(12,2);
begin
  if not public.is_staff() then
    raise exception 'UNAUTHORIZED';
  end if;

  v_sale_res := public.complete_pos_sale(
    p_sale_idempotency_key,
    p_new_items,
    p_discount_amount,
    p_payment_method,
    'Exchange for original receipt',
    '',
    '',
    p_original_sale_id
  );

  v_ret_res := public.process_pos_return(
    p_return_idempotency_key,
    p_original_sale_id,
    p_return_items,
    p_payment_method,
    p_reason,
    (v_sale_res->>'sale_id')::uuid
  );

  v_net := round((v_sale_res->>'total')::numeric - (v_ret_res->>'refund_amount')::numeric, 2);

  return jsonb_build_object(
    'sale', v_sale_res,
    'return', v_ret_res,
    'net_difference', v_net
  );
end;
$$;

-- C. Owner-only Cancel Bill (never deletes; restores unreturned stock)
create or replace function public.cancel_pos_sale(
  p_sale_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_si record;
  v_restore_qty integer;
  v_new_stock integer;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'SALE_NOT_FOUND'; end if;
  if v_sale.status = 'cancelled' then raise exception 'ALREADY_CANCELLED'; end if;
  if v_sale.status in ('partially_returned','returned') then
    raise exception 'HAS_RETURNS_USE_RETURN';
  end if;

  perform public.assert_day_open(v_sale.business_date);

  for v_si in
    select * from public.sale_items where sale_id = p_sale_id order by variant_id
  loop
    v_restore_qty := v_si.qty - v_si.returned_qty;
    if v_restore_qty > 0 then
      update public.product_variants
      set stock_qty = stock_qty + v_restore_qty, updated_at = now()
      where id = v_si.variant_id
      returning stock_qty into v_new_stock;

      insert into public.stock_movements (
        variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_si.variant_id, 'cancel_sale', v_restore_qty, v_new_stock, 'sale', p_sale_id,
        'Cancelled ' || v_sale.receipt_no || ': ' || left(trim(p_reason), 220), auth.uid()
      );
    end if;
  end loop;

  update public.sales
  set status = 'cancelled',
      cancel_reason = left(trim(p_reason), 300),
      cancelled_by = auth.uid(),
      cancelled_at = now()
  where id = p_sale_id;

  return jsonb_build_object('sale_id', p_sale_id, 'receipt_no', v_sale.receipt_no, 'status', 'cancelled');
end;
$$;

-- D. Owner-only Stock Adjustment (opening stock, new stock, manual adjustment)
create or replace function public.adjust_stock(
  p_variant_id uuid,
  p_movement_type text,   -- 'opening_stock' | 'new_stock' | 'adjustment'
  p_qty_delta integer,
  p_reason text,
  p_cost_price numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_var public.product_variants%rowtype;
  v_new_qty integer;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;
  if p_movement_type not in ('opening_stock','new_stock','adjustment') then
    raise exception 'INVALID_MOVEMENT_TYPE';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_var from public.product_variants where id = p_variant_id for update;
  if not found then raise exception 'VARIANT_NOT_FOUND'; end if;

  v_new_qty := case
    when p_movement_type = 'opening_stock' then p_qty_delta
    else v_var.stock_qty + p_qty_delta
  end;

  if v_new_qty < 0 then
    raise exception 'NEGATIVE_STOCK_NOT_ALLOWED';
  end if;

  update public.product_variants
  set stock_qty = v_new_qty, updated_at = now()
  where id = p_variant_id;

  if p_cost_price is not null and p_cost_price >= 0 then
    insert into public.variant_costs (variant_id, cost_price, updated_by, updated_at)
    values (p_variant_id, round(p_cost_price, 2), auth.uid(), now())
    on conflict (variant_id) do update
      set cost_price = round(p_cost_price, 2), updated_by = auth.uid(), updated_at = now();
  end if;

  insert into public.stock_movements (
    variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
  ) values (
    p_variant_id, p_movement_type, v_new_qty - v_var.stock_qty, v_new_qty,
    'manual', p_variant_id, left(trim(p_reason), 300), auth.uid()
  );

  return jsonb_build_object('variant_id', p_variant_id, 'stock_qty', v_new_qty);
end;
$$;

-- E. Owner-only Web Order Status Transition (shared stock deducts on 'confirmed', restores on 'cancelled')
create or replace function public.transition_web_order_status(
  p_order_id uuid,
  p_new_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.orders%rowtype;
  v_var public.product_variants%rowtype;
  v_new_stock integer;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;
  if p_new_status not in ('new','confirmed','ready','delivered','cancelled') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into v_ord from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  -- Try matching variant by variant_id or product name + size
  if v_ord.variant_id is not null then
    select * into v_var from public.product_variants where id = v_ord.variant_id for update;
  else
    select pv.* into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where lower(p.name) = lower(v_ord.product) and lower(pv.size) = lower(v_ord.size)
    for update of pv
    limit 1;
  end if;

  if p_new_status in ('confirmed','ready','delivered') and not v_ord.stock_deducted and v_var.id is not null then
    if v_var.stock_qty < v_ord.quantity then
      raise exception 'INSUFFICIENT_STOCK:Only % left for % (%)', v_var.stock_qty, v_ord.product, v_ord.size;
    end if;
    update public.product_variants
    set stock_qty = stock_qty - v_ord.quantity, updated_at = now()
    where id = v_var.id
    returning stock_qty into v_new_stock;

    insert into public.stock_movements (
      variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_var.id, 'web_order', -v_ord.quantity, v_new_stock, 'web_order', p_order_id,
      'Website order confirmed (' || v_ord.name || ')', auth.uid()
    );

    update public.orders set status = p_new_status, stock_deducted = true, variant_id = v_var.id where id = p_order_id;
  elsif p_new_status = 'cancelled' and v_ord.stock_deducted and v_var.id is not null then
    update public.product_variants
    set stock_qty = stock_qty + v_ord.quantity, updated_at = now()
    where id = v_var.id
    returning stock_qty into v_new_stock;

    insert into public.stock_movements (
      variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_var.id, 'web_order_cancel', v_ord.quantity, v_new_stock, 'web_order', p_order_id,
      'Website order cancelled (' || v_ord.name || ')', auth.uid()
    );

    update public.orders set status = p_new_status, stock_deducted = false where id = p_order_id;
  else
    update public.orders set status = p_new_status where id = p_order_id;
  end if;

  return jsonb_build_object('order_id', p_order_id, 'status', p_new_status);
end;
$$;

-- F. Owner-only Daily Cash Closing & Lock
create or replace function public.close_business_day(
  p_business_date date,
  p_opening_cash numeric,
  p_counted_cash numeric,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cash_sales numeric(12,2);
  v_card_sales numeric(12,2);
  v_cash_refunds numeric(12,2);
  v_card_refunds numeric(12,2);
  v_cash_expenses numeric(12,2);
  v_card_expenses numeric(12,2);
  v_expected numeric(12,2);
  v_diff numeric(12,2);
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  perform public.assert_day_open(p_business_date);

  select
    coalesce(sum(total) filter (where payment_method = 'cash' and status <> 'cancelled'), 0),
    coalesce(sum(total) filter (where payment_method = 'card' and status <> 'cancelled'), 0)
  into v_cash_sales, v_card_sales
  from public.sales where business_date = p_business_date;

  select
    coalesce(sum(refund_amount) filter (where refund_method = 'cash'), 0),
    coalesce(sum(refund_amount) filter (where refund_method = 'card'), 0)
  into v_cash_refunds, v_card_refunds
  from public.sale_returns where business_date = p_business_date;

  select
    coalesce(sum(amount) filter (where payment_method = 'cash'), 0),
    coalesce(sum(amount) filter (where payment_method = 'card'), 0)
  into v_cash_expenses, v_card_expenses
  from public.expenses where business_date = p_business_date;

  v_expected := round(coalesce(p_opening_cash, 0) + v_cash_sales - v_cash_refunds - v_cash_expenses, 2);
  v_diff := round(coalesce(p_counted_cash, 0) - v_expected, 2);

  insert into public.daily_closings (
    business_date, opening_cash, cash_sales, card_sales, cash_refunds, card_refunds,
    cash_expenses, card_expenses, expected_cash, counted_cash, difference,
    status, notes, locked_by, locked_at, updated_at
  ) values (
    p_business_date, round(coalesce(p_opening_cash, 0), 2), v_cash_sales, v_card_sales,
    v_cash_refunds, v_card_refunds, v_cash_expenses, v_card_expenses,
    v_expected, round(coalesce(p_counted_cash, 0), 2), v_diff,
    'locked', left(coalesce(trim(p_notes), ''), 300), auth.uid(), now(), now()
  )
  on conflict (business_date) do update set
    opening_cash = excluded.opening_cash,
    cash_sales = excluded.cash_sales,
    card_sales = excluded.card_sales,
    cash_refunds = excluded.cash_refunds,
    card_refunds = excluded.card_refunds,
    cash_expenses = excluded.cash_expenses,
    card_expenses = excluded.card_expenses,
    expected_cash = excluded.expected_cash,
    counted_cash = excluded.counted_cash,
    difference = excluded.difference,
    status = 'locked',
    notes = excluded.notes,
    locked_by = auth.uid(),
    locked_at = now(),
    updated_at = now();

  return jsonb_build_object(
    'business_date', p_business_date,
    'expected_cash', v_expected,
    'counted_cash', round(coalesce(p_counted_cash, 0), 2),
    'difference', v_diff,
    'status', 'locked'
  );
end;
$$;

-- Lock expenses against inserting/updating on a locked business_date
create or replace function public.guard_expense_locked_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_day_open(coalesce(new.business_date, old.business_date));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_guard_expense_day on public.expenses;
create trigger trg_guard_expense_day
before insert or update or delete on public.expenses
for each row execute function public.guard_expense_locked_day();

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [3/8] migration_crm.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — CRM Migration (Customers, Purchase History, Enquiries & Follow-ups)
-- Non-destructive & idempotent. Safe to re-run after backing up Supabase.
-- Strictly Owner-only RLS (Cashier & public anon denied).
-- ==========================================================================

begin;

-- Normalize phone numbers so +974 3134 6654, 0097431346654, and 31346654 merge cleanly
create or replace function public.normalize_phone_qa(p_raw text)
returns text
language sql
immutable
as $$
  select case
    when d = '' then ''
    when d like '00%' then substr(d, 3)
    when length(d) = 8 then '974' || d
    else d
  end
  from (select regexp_replace(coalesce(p_raw, ''), '[^0-9]+', '', 'g') as d) t;
$$;

-- 1. Customers directory (Owner-only)
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0 and length(name) <= 100),
  phone_key text not null unique check (length(phone_key) >= 6 and length(phone_key) <= 20),
  phone_display text not null check (length(phone_display) <= 30),
  preferred_size text not null default '' check (length(preferred_size) <= 20),
  tags text[] not null default array[]::text[],
  notes text not null default '' check (length(notes) <= 600),
  whatsapp_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customers_name on public.customers(lower(name));

-- 2. WhatsApp Enquiries & Follow-ups (Owner-only)
create table if not exists public.customer_enquiries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  contact_name text not null check (length(trim(contact_name)) > 0 and length(contact_name) <= 100),
  phone_key text not null default '' check (length(phone_key) <= 20),
  phone_display text not null default '' check (length(phone_display) <= 30),
  channel text not null default 'whatsapp' check (channel in ('whatsapp','instagram','phone','walk_in')),
  subject text not null check (length(trim(subject)) > 0 and length(subject) <= 160),
  notes text not null default '' check (length(notes) <= 600),
  status text not null default 'new' check (status in ('new','replied','converted','closed')),
  follow_up_date date,
  completed_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_enquiries_status on public.customer_enquiries(status);
create index if not exists idx_enquiries_followup on public.customer_enquiries(follow_up_date) where follow_up_date is not null;
create index if not exists idx_enquiries_customer on public.customer_enquiries(customer_id);

-- 3. Auto-link helper (upserts customer when a POS sale or website order includes a phone)
create or replace function public.upsert_customer_from_tx(p_name text, p_phone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := public.normalize_phone_qa(p_phone);
  v_name text := left(coalesce(nullif(trim(p_name), ''), 'Walk-in Customer'), 100);
begin
  if length(v_key) < 6 then
    return;
  end if;

  insert into public.customers (name, phone_key, phone_display)
  values (v_name, v_key, left(trim(p_phone), 30))
  on conflict (phone_key) do update set
    name = case
      when public.customers.name in ('', 'Walk-in Customer') and v_name <> 'Walk-in Customer' then v_name
      else public.customers.name
    end,
    updated_at = now();
end;
$$;

create or replace function public.trg_sync_customer_from_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.upsert_customer_from_tx(new.customer_name, new.customer_phone);
  return new;
end;
$$;

drop trigger if exists trg_sale_customer on public.sales;
create trigger trg_sale_customer
after insert on public.sales
for each row execute function public.trg_sync_customer_from_sale();

create or replace function public.trg_sync_customer_from_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.upsert_customer_from_tx(new.name, new.phone);
  return new;
end;
$$;

drop trigger if exists trg_order_customer on public.orders;
create trigger trg_order_customer
after insert on public.orders
for each row execute function public.trg_sync_customer_from_order();

-- Non-destructive backfill from existing orders and sales
do $$
declare
  r record;
begin
  for r in select name, phone from public.orders where coalesce(trim(phone), '') <> '' loop
    perform public.upsert_customer_from_tx(r.name, r.phone);
  end loop;
  for r in select customer_name as name, customer_phone as phone from public.sales where coalesce(trim(customer_phone), '') <> '' loop
    perform public.upsert_customer_from_tx(r.name, r.phone);
  end loop;
end $$;

-- 4. Strict Owner-only RLS (Cashier & anon denied!)
alter table public.customers enable row level security;
alter table public.customer_enquiries enable row level security;

drop policy if exists "owner manages customers" on public.customers;
create policy "owner manages customers" on public.customers
  for all using (public.is_owner()) with check (public.is_owner());

drop policy if exists "owner manages enquiries" on public.customer_enquiries;
create policy "owner manages enquiries" on public.customer_enquiries
  for all using (public.is_owner()) with check (public.is_owner());

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [4/8] migration_purchases_production.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Purchases & Production Migration (Non-Destructive)
-- Safe to run on an existing Supabase DB AFTER taking a backup.
-- Run AFTER schema.sql, migration_physical_shop.sql, and migration_crm.sql.
-- Currency: QAR (numeric(12,2) totals; numeric(12,4) unit costs). NO TAX.
-- Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Extend Staff Roles: add 'manager' + can_view_costs permission flag
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.staff_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff_profiles drop constraint %I', v_con);
  end loop;
end $$;

alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('owner', 'manager', 'cashier'));

alter table public.staff_profiles
  add column if not exists can_view_costs boolean not null default false;

-- Role & permission helpers (SECURITY DEFINER, fixed search_path)
create or replace function public.is_manager()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'manager' and active = true
  );
$$;

create or replace function public.can_manage_production()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or public.is_manager();
$$;

create or replace function public.can_view_costs()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid()
      and role = 'manager'
      and active = true
      and can_view_costs = true
  );
$$;

-- Allow active managers to read dress variants/sizes (never costs) for production orders
drop policy if exists "staff reads variants" on public.product_variants;
create policy "staff reads variants" on public.product_variants
  for select using (public.is_staff() or public.can_manage_production());

-- Widen stock_movements.movement_type check constraint to allow 'production_in'
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.stock_movements'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%movement_type%'
  loop
    execute format('alter table public.stock_movements drop constraint %I', v_con);
  end loop;
end $$;

alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type in (
    'opening_stock','new_stock','sale','return','return_damaged',
    'cancel_sale','exchange_in','exchange_out','adjustment',
    'web_order','web_order_cancel','production_in'
  ));

-- 2. Sequential Counters for PO & Production Orders
insert into public.receipt_counters (key, prefix, last_no) values
  ('purchase_order', 'PO', 0),
  ('production_order', 'PRD', 0)
on conflict (key) do nothing;

-- 3. Suppliers (cost/spend domain — can_view_costs() only)
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0 and length(name) <= 120),
  contact_name text not null default '' check (length(contact_name) <= 100),
  phone text not null default '' check (length(phone) <= 30),
  email text not null default '' check (length(email) <= 120),
  address text not null default '' check (length(address) <= 240),
  notes text not null default '' check (length(notes) <= 600),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Raw Materials (cloth, crystals, accessories) — NO cost columns on this table
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0 and length(name) <= 120),
  category text not null check (category in ('cloth','crystals','accessories')),
  unit text not null check (unit in ('metre','piece','gram')),
  stock_qty numeric(12,3) not null default 0 check (stock_qty >= 0),
  reorder_level numeric(12,3) not null default 0 check (reorder_level >= 0),
  notes text not null default '' check (length(notes) <= 300),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Separate cost table (RLS is row-level, not column-level)
create table if not exists public.material_costs (
  material_id uuid primary key references public.materials(id) on delete cascade,
  avg_unit_cost numeric(12,4) not null default 0 check (avg_unit_cost >= 0),
  last_unit_cost numeric(12,4) not null default 0 check (last_unit_cost >= 0),
  updated_by uuid references auth.users,
  updated_at timestamptz not null default now()
);

-- Immutable Material Stock Movement Ledger
create table if not exists public.material_stock_movements (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete restrict,
  movement_type text not null check (movement_type in (
    'opening_stock','purchase_in','purchase_cancel',
    'prod_use','prod_waste','prod_return','adjustment'
  )),
  qty_delta numeric(12,3) not null,
  stock_after numeric(12,3) not null check (stock_after >= 0),
  ref_type text not null default '',
  ref_id uuid,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 300),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_mat_movements_mat on public.material_stock_movements(material_id, created_at desc);

-- 5. Purchases & Supplier Payments (can_view_costs() only; separate from shop Expenses / Daily Cash)
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  po_no text not null unique,
  idempotency_key uuid not null unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  business_date date not null default public.qatar_today(),
  total numeric(12,2) not null default 0 check (total >= 0),
  status text not null default 'received' check (status in ('received','cancelled')),
  invoice_path text not null default '',
  notes text not null default '' check (length(notes) <= 400),
  cancel_reason text not null default '',
  cancelled_by uuid references auth.users,
  cancelled_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_purchases_supplier on public.purchases(supplier_id, business_date desc);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete restrict,
  material_id uuid not null references public.materials(id) on delete restrict,
  material_name_snapshot text not null,
  unit_snapshot text not null,
  qty numeric(12,3) not null check (qty > 0),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),
  line_total numeric(12,2) not null check (line_total >= 0)
);

create index if not exists idx_purchase_items_po on public.purchase_items(purchase_id);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_id uuid references public.purchases(id) on delete restrict,
  business_date date not null default public.qatar_today(),
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','card','bank_transfer')),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_supplier_payments_sup on public.supplier_payments(supplier_id, business_date desc);
create index if not exists idx_supplier_payments_po on public.supplier_payments(purchase_id);

-- Private storage bucket for supplier invoice photos / PDFs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchase-invoices', 'purchase-invoices', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

-- 6. Production Orders (operational tables readable by can_manage_production(); costs separated!)
create table if not exists public.production_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  product_id uuid not null references public.products(id) on delete restrict,
  assigned_worker text not null default '' check (length(assigned_worker) <= 100),
  due_date date,
  status text not null default 'planned'
    check (status in ('planned','cutting','stitching','finishing','completed','cancelled')),
  notes text not null default '' check (length(notes) <= 500),
  cancel_reason text not null default '',
  cancelled_by uuid references auth.users,
  cancelled_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_prod_orders_status on public.production_orders(status, due_date);

-- Separate cost metadata table (planned labour/other + allocated frozen material cost)
create table if not exists public.production_order_cost_meta (
  order_id uuid primary key references public.production_orders(id) on delete cascade,
  planned_labour_cost numeric(12,2) not null default 0 check (planned_labour_cost >= 0),
  planned_other_cost numeric(12,2) not null default 0 check (planned_other_cost >= 0),
  material_cost_allocated numeric(12,2) not null default 0 check (material_cost_allocated >= 0),
  labour_cost_allocated numeric(12,2) not null default 0 check (labour_cost_allocated >= 0),
  other_cost_allocated numeric(12,2) not null default 0 check (other_cost_allocated >= 0)
);

create table if not exists public.production_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.production_orders(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  size_snapshot text not null,
  planned_qty integer not null check (planned_qty > 0),
  completed_qty integer not null default 0 check (completed_qty >= 0),
  cancelled_qty integer not null default 0 check (cancelled_qty >= 0),
  unique (order_id, variant_id),
  check (completed_qty + cancelled_qty <= planned_qty)
);

create table if not exists public.production_material_plan (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.production_orders(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  planned_qty numeric(12,3) not null check (planned_qty > 0),
  unique (order_id, material_id)
);

create table if not exists public.production_material_logs (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null,
  order_id uuid not null references public.production_orders(id) on delete restrict,
  material_id uuid not null references public.materials(id) on delete restrict,
  log_type text not null check (log_type in ('use','waste','return')),
  qty numeric(12,3) not null check (qty > 0),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create index if not exists idx_prod_mat_logs_order on public.production_material_logs(order_id, created_at desc);

-- Frozen unit cost snapshot captured immediately when materials are used/wasted/returned
create table if not exists public.production_material_log_costs (
  log_id uuid primary key references public.production_material_logs(id) on delete restrict,
  unit_cost_snapshot numeric(12,4) not null default 0 check (unit_cost_snapshot >= 0),
  total_cost_snapshot numeric(12,2) not null default 0 -- negative for 'return'
);

-- Completion batches (idempotent — adds completed dresses to shared stock ONCE ONLY)
create table if not exists public.production_completions (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  order_id uuid not null references public.production_orders(id) on delete restrict,
  total_qty integer not null check (total_qty > 0),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table if not exists public.production_completion_items (
  id uuid primary key default gen_random_uuid(),
  completion_id uuid not null references public.production_completions(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  size_snapshot text not null,
  qty integer not null check (qty > 0)
);

-- Frozen Cost per Dress & Margin per completed batch (NEVER changes when material prices change)
create table if not exists public.production_cost_snapshots (
  completion_id uuid primary key references public.production_completions(id) on delete restrict,
  order_id uuid not null references public.production_orders(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  batch_qty integer not null check (batch_qty > 0),
  material_cost_total numeric(12,2) not null default 0,
  labour_cost_total numeric(12,2) not null default 0,
  other_cost_total numeric(12,2) not null default 0,
  unit_material_cost numeric(12,2) not null default 0,
  unit_labour_cost numeric(12,2) not null default 0,
  unit_other_cost numeric(12,2) not null default 0,
  total_unit_cost numeric(12,2) not null default 0,
  selling_price_snapshot numeric(12,2) not null default 0,
  margin_qar numeric(12,2) not null default 0,
  margin_pct numeric(7,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 7. Enable RLS & Strict Policies
alter table public.suppliers enable row level security;
alter table public.materials enable row level security;
alter table public.material_costs enable row level security;
alter table public.material_stock_movements enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.supplier_payments enable row level security;
alter table public.production_orders enable row level security;
alter table public.production_order_cost_meta enable row level security;
alter table public.production_order_lines enable row level security;
alter table public.production_material_plan enable row level security;
alter table public.production_material_logs enable row level security;
alter table public.production_material_log_costs enable row level security;
alter table public.production_completions enable row level security;
alter table public.production_completion_items enable row level security;
alter table public.production_cost_snapshots enable row level security;

-- Suppliers, Purchases & Payments: can_view_costs() ONLY
drop policy if exists "costs reads manages suppliers" on public.suppliers;
create policy "costs reads manages suppliers" on public.suppliers
  for all using (public.can_view_costs()) with check (public.can_view_costs());

drop policy if exists "costs reads purchases" on public.purchases;
create policy "costs reads purchases" on public.purchases
  for select using (public.can_view_costs());

drop policy if exists "costs reads purchase items" on public.purchase_items;
create policy "costs reads purchase items" on public.purchase_items
  for select using (public.can_view_costs());

drop policy if exists "costs reads supplier payments" on public.supplier_payments;
create policy "costs reads supplier payments" on public.supplier_payments
  for select using (public.can_view_costs());

-- Materials & movement log: operational read/create for owner & manager; stock updates via RPC
drop policy if exists "prod reads materials" on public.materials;
create policy "prod reads materials" on public.materials
  for select using (public.can_manage_production());
drop policy if exists "prod inserts materials" on public.materials;
create policy "prod inserts materials" on public.materials
  for insert with check (public.can_manage_production());
drop policy if exists "prod updates material meta" on public.materials;
create policy "prod updates material meta" on public.materials
  for update using (public.can_manage_production()) with check (public.can_manage_production());

drop policy if exists "costs reads material costs" on public.material_costs;
create policy "costs reads material costs" on public.material_costs
  for select using (public.can_view_costs());

drop policy if exists "prod reads material movements" on public.material_stock_movements;
create policy "prod reads material movements" on public.material_stock_movements
  for select using (public.can_manage_production());

-- Production orders & operational children: can_manage_production()
drop policy if exists "prod reads orders" on public.production_orders;
create policy "prod reads orders" on public.production_orders
  for select using (public.can_manage_production());
drop policy if exists "prod reads lines" on public.production_order_lines;
create policy "prod reads lines" on public.production_order_lines
  for select using (public.can_manage_production());
drop policy if exists "prod reads plan" on public.production_material_plan;
create policy "prod reads plan" on public.production_material_plan
  for select using (public.can_manage_production());
drop policy if exists "prod reads logs" on public.production_material_logs;
create policy "prod reads logs" on public.production_material_logs
  for select using (public.can_manage_production());
drop policy if exists "prod reads completions" on public.production_completions;
create policy "prod reads completions" on public.production_completions
  for select using (public.can_manage_production());
drop policy if exists "prod reads completion items" on public.production_completion_items;
create policy "prod reads completion items" on public.production_completion_items
  for select using (public.can_manage_production());

-- Production cost tables: can_view_costs() ONLY
drop policy if exists "costs reads order cost meta" on public.production_order_cost_meta;
create policy "costs reads order cost meta" on public.production_order_cost_meta
  for select using (public.can_view_costs());
drop policy if exists "costs reads mat log costs" on public.production_material_log_costs;
create policy "costs reads mat log costs" on public.production_material_log_costs
  for select using (public.can_view_costs());
drop policy if exists "costs reads cost snapshots" on public.production_cost_snapshots;
create policy "costs reads cost snapshots" on public.production_cost_snapshots
  for select using (public.can_view_costs());

-- Storage policies for private 'purchase-invoices' bucket (can_view_costs() only)
drop policy if exists "costs read purchase invoices" on storage.objects;
create policy "costs read purchase invoices" on storage.objects
  for select using (bucket_id = 'purchase-invoices' and public.can_view_costs());
drop policy if exists "costs upload purchase invoices" on storage.objects;
create policy "costs upload purchase invoices" on storage.objects
  for insert with check (bucket_id = 'purchase-invoices' and public.can_view_costs());

-- 8. Atomic RPCs (SECURITY DEFINER, sorted FOR UPDATE locking, idempotency safe)

-- A. Adjust Material Stock (opening_stock or manual adjustment)
create or replace function public.adjust_material_stock(
  p_material_id uuid,
  p_movement_type text,   -- 'opening_stock' | 'adjustment'
  p_qty_delta numeric,
  p_reason text,
  p_unit_cost numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mat public.materials%rowtype;
  v_new_qty numeric(12,3);
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;
  if p_movement_type not in ('opening_stock','adjustment') then
    raise exception 'INVALID_MOVEMENT_TYPE';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_mat from public.materials where id = p_material_id for update;
  if not found then raise exception 'MATERIAL_NOT_FOUND'; end if;

  v_new_qty := case
    when p_movement_type = 'opening_stock' then round(p_qty_delta, 3)
    else round(v_mat.stock_qty + p_qty_delta, 3)
  end;

  if v_new_qty < 0 then
    raise exception 'NEGATIVE_STOCK_NOT_ALLOWED';
  end if;

  update public.materials
  set stock_qty = v_new_qty, updated_at = now()
  where id = p_material_id;

  if p_unit_cost is not null and p_unit_cost >= 0 then
    if not public.can_view_costs() then
      raise exception 'COSTS_RESTRICTED';
    end if;
    insert into public.material_costs (material_id, avg_unit_cost, last_unit_cost, updated_by, updated_at)
    values (p_material_id, round(p_unit_cost, 4), round(p_unit_cost, 4), auth.uid(), now())
    on conflict (material_id) do update set
      avg_unit_cost = case
        when p_movement_type = 'opening_stock' or v_mat.stock_qty = 0 then round(p_unit_cost, 4)
        else material_costs.avg_unit_cost
      end,
      last_unit_cost = round(p_unit_cost, 4),
      updated_by = auth.uid(),
      updated_at = now();
  end if;

  insert into public.material_stock_movements (
    material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
  ) values (
    p_material_id, p_movement_type, round(v_new_qty - v_mat.stock_qty, 3), v_new_qty,
    'manual', p_material_id, left(trim(p_reason), 300), auth.uid()
  );

  return jsonb_build_object('material_id', p_material_id, 'stock_qty', v_new_qty);
end;
$$;

-- B. Record Purchase (adds material stock, updates weighted avg cost, logs ledger, optional initial payment)
create or replace function public.record_purchase(
  p_idempotency_key uuid,
  p_supplier_id uuid,
  p_business_date date,
  p_items jsonb,                -- [{material_id, qty, unit_cost}]
  p_initial_payment numeric default 0,
  p_payment_method text default 'cash',
  p_invoice_path text default '',
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.purchases%rowtype;
  v_item record;
  v_mat public.materials%rowtype;
  v_old_avg numeric(12,4);
  v_new_avg numeric(12,4);
  v_new_qty numeric(12,3);
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_po_id uuid;
  v_po_no text;
  v_pay numeric(12,2);
begin
  if not public.can_view_costs() then
    raise exception 'COSTS_RESTRICTED';
  end if;

  select * into v_existing from public.purchases where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('purchase_id', v_existing.id, 'po_no', v_existing.po_no, 'total', v_existing.total, 'replayed', true);
  end if;

  if not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'SUPPLIER_NOT_FOUND';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ITEMS_REQUIRED';
  end if;

  v_po_no := public.next_seq_code('purchase_order', true);

  insert into public.purchases (
    po_no, idempotency_key, supplier_id, business_date, total, status, invoice_path, notes, created_by
  ) values (
    v_po_no, p_idempotency_key, p_supplier_id, coalesce(p_business_date, public.qatar_today()),
    0, 'received', coalesce(p_invoice_path, ''), left(coalesce(trim(p_notes), ''), 400), auth.uid()
  ) returning id into v_po_id;

  for v_item in
    select
      (x->>'material_id')::uuid as material_id,
      round((x->>'qty')::numeric, 3) as qty,
      round((x->>'unit_cost')::numeric, 4) as unit_cost
    from jsonb_array_elements(p_items) x
    order by (x->>'material_id')::uuid
  loop
    if v_item.qty <= 0 or v_item.unit_cost < 0 then
      raise exception 'INVALID_PURCHASE_LINE';
    end if;

    select * into v_mat from public.materials where id = v_item.material_id for update;
    if not found then raise exception 'MATERIAL_NOT_FOUND'; end if;

    select coalesce(avg_unit_cost, 0) into v_old_avg
    from public.material_costs where material_id = v_item.material_id;
    v_old_avg := coalesce(v_old_avg, 0);

    v_new_qty := round(v_mat.stock_qty + v_item.qty, 3);
    v_new_avg := case
      when v_new_qty > 0 then round(((v_mat.stock_qty * v_old_avg) + (v_item.qty * v_item.unit_cost)) / v_new_qty, 4)
      else round(v_item.unit_cost, 4)
    end;
    v_line_total := round(v_item.qty * v_item.unit_cost, 2);
    v_total := round(v_total + v_line_total, 2);

    update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_item.material_id;

    insert into public.material_costs (material_id, avg_unit_cost, last_unit_cost, updated_by, updated_at)
    values (v_item.material_id, v_new_avg, v_item.unit_cost, auth.uid(), now())
    on conflict (material_id) do update set
      avg_unit_cost = excluded.avg_unit_cost,
      last_unit_cost = excluded.last_unit_cost,
      updated_by = auth.uid(),
      updated_at = now();

    insert into public.purchase_items (
      purchase_id, material_id, material_name_snapshot, unit_snapshot, qty, unit_cost, line_total
    ) values (
      v_po_id, v_item.material_id, v_mat.name, v_mat.unit, v_item.qty, v_item.unit_cost, v_line_total
    );

    insert into public.material_stock_movements (
      material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_item.material_id, 'purchase_in', v_item.qty, v_new_qty, 'purchase', v_po_id,
      'Purchase ' || v_po_no, auth.uid()
    );
  end loop;

  update public.purchases set total = v_total where id = v_po_id;

  v_pay := round(coalesce(p_initial_payment, 0), 2);
  if v_pay > v_total then
    raise exception 'OVERPAYMENT_NOT_ALLOWED';
  end if;
  if v_pay > 0 then
    if p_payment_method not in ('cash','card','bank_transfer') then
      raise exception 'INVALID_PAYMENT_METHOD';
    end if;
    insert into public.supplier_payments (
      idempotency_key, supplier_id, purchase_id, business_date, amount, payment_method, note, created_by
    ) values (
      gen_random_uuid(), p_supplier_id, v_po_id, coalesce(p_business_date, public.qatar_today()),
      v_pay, p_payment_method, 'Initial payment for ' || v_po_no, auth.uid()
    );
  end if;

  return jsonb_build_object('purchase_id', v_po_id, 'po_no', v_po_no, 'total', v_total, 'paid', v_pay);
end;
$$;

-- C. Record Supplier Payment (prevents overpayment beyond PO balance owed)
create or replace function public.record_supplier_payment(
  p_idempotency_key uuid,
  p_supplier_id uuid,
  p_purchase_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_business_date date default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.supplier_payments%rowtype;
  v_po public.purchases%rowtype;
  v_paid numeric(12,2);
  v_amt numeric(12,2);
  v_pid uuid;
begin
  if not public.can_view_costs() then
    raise exception 'COSTS_RESTRICTED';
  end if;

  select * into v_existing from public.supplier_payments where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('payment_id', v_existing.id, 'amount', v_existing.amount, 'replayed', true);
  end if;

  v_amt := round(coalesce(p_amount, 0), 2);
  if v_amt <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if p_payment_method not in ('cash','card','bank_transfer') then
    raise exception 'INVALID_PAYMENT_METHOD';
  end if;

  if p_purchase_id is not null then
    select * into v_po from public.purchases where id = p_purchase_id for update;
    if not found then raise exception 'PURCHASE_NOT_FOUND'; end if;
    if v_po.status = 'cancelled' then raise exception 'PURCHASE_CANCELLED'; end if;
    select coalesce(sum(amount), 0) into v_paid from public.supplier_payments where purchase_id = p_purchase_id;
    if v_paid + v_amt > v_po.total then
      raise exception 'OVERPAYMENT_NOT_ALLOWED:Balance owed is QAR %', to_char(v_po.total - v_paid, 'FM999999990.00');
    end if;
  end if;

  insert into public.supplier_payments (
    idempotency_key, supplier_id, purchase_id, business_date, amount, payment_method, note, created_by
  ) values (
    p_idempotency_key, p_supplier_id, p_purchase_id, coalesce(p_business_date, public.qatar_today()),
    v_amt, p_payment_method, left(coalesce(trim(p_note), ''), 300), auth.uid()
  ) returning id into v_pid;

  return jsonb_build_object('payment_id', v_pid, 'amount', v_amt);
end;
$$;

-- D. Cancel Purchase (never deletes; reverses stock if sufficient)
create or replace function public.cancel_purchase(
  p_purchase_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_po public.purchases%rowtype;
  v_item record;
  v_mat public.materials%rowtype;
  v_new_qty numeric(12,3);
  v_old_avg numeric(12,4);
  v_new_avg numeric(12,4);
begin
  if not public.can_view_costs() then
    raise exception 'COSTS_RESTRICTED';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_po from public.purchases where id = p_purchase_id for update;
  if not found then raise exception 'PURCHASE_NOT_FOUND'; end if;
  if v_po.status = 'cancelled' then raise exception 'ALREADY_CANCELLED'; end if;

  for v_item in
    select * from public.purchase_items where purchase_id = p_purchase_id order by material_id
  loop
    select * into v_mat from public.materials where id = v_item.material_id for update;
    if v_mat.stock_qty < v_item.qty then
      raise exception 'INSUFFICIENT_MATERIAL_TO_CANCEL:% (available %, need %)', v_mat.name, v_mat.stock_qty, v_item.qty;
    end if;

    v_new_qty := round(v_mat.stock_qty - v_item.qty, 3);
    select coalesce(avg_unit_cost, 0) into v_old_avg from public.material_costs where material_id = v_item.material_id;
    v_new_avg := case
      when v_new_qty > 0 then greatest(0, round(((v_mat.stock_qty * coalesce(v_old_avg, 0)) - (v_item.qty * v_item.unit_cost)) / v_new_qty, 4))
      else coalesce(v_old_avg, 0)
    end;

    update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_item.material_id;
    update public.material_costs set avg_unit_cost = v_new_avg, updated_at = now() where material_id = v_item.material_id;

    insert into public.material_stock_movements (
      material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_item.material_id, 'purchase_cancel', -v_item.qty, v_new_qty, 'purchase', p_purchase_id,
      'Cancelled ' || v_po.po_no || ': ' || left(trim(p_reason), 220), auth.uid()
    );
  end loop;

  update public.purchases
  set status = 'cancelled',
      cancel_reason = left(trim(p_reason), 300),
      cancelled_by = auth.uid(),
      cancelled_at = now()
  where id = p_purchase_id;

  return jsonb_build_object('purchase_id', p_purchase_id, 'po_no', v_po.po_no, 'status', 'cancelled');
end;
$$;

-- E. Create Production Order
create or replace function public.create_production_order(
  p_product_id uuid,
  p_lines jsonb,                -- [{variant_id, planned_qty}]
  p_materials jsonb default '[]'::jsonb, -- [{material_id, planned_qty}]
  p_assigned_worker text default '',
  p_due_date date default null,
  p_notes text default '',
  p_planned_labour_cost numeric default 0,
  p_planned_other_cost numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord_id uuid;
  v_ord_no text;
  v_line record;
  v_var public.product_variants%rowtype;
  v_mat record;
  v_labour numeric(12,2) := 0;
  v_other numeric(12,2) := 0;
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'SIZE_LINES_REQUIRED';
  end if;

  if public.can_view_costs() then
    v_labour := greatest(0, round(coalesce(p_planned_labour_cost, 0), 2));
    v_other := greatest(0, round(coalesce(p_planned_other_cost, 0), 2));
  end if;

  v_ord_no := public.next_seq_code('production_order', true);

  insert into public.production_orders (
    order_no, product_id, assigned_worker, due_date, status, notes, created_by
  ) values (
    v_ord_no, p_product_id, left(coalesce(trim(p_assigned_worker), ''), 100),
    p_due_date, 'planned', left(coalesce(trim(p_notes), ''), 500), auth.uid()
  ) returning id into v_ord_id;

  insert into public.production_order_cost_meta (order_id, planned_labour_cost, planned_other_cost)
  values (v_ord_id, v_labour, v_other);

  for v_line in
    select (x->>'variant_id')::uuid as variant_id, (x->>'planned_qty')::integer as planned_qty
    from jsonb_array_elements(p_lines) x
  loop
    if v_line.planned_qty <= 0 then raise exception 'INVALID_QTY'; end if;
    select * into v_var from public.product_variants where id = v_line.variant_id and product_id = p_product_id;
    if not found then raise exception 'VARIANT_NOT_FOUND'; end if;

    insert into public.production_order_lines (order_id, variant_id, size_snapshot, planned_qty)
    values (v_ord_id, v_var.id, v_var.size, v_line.planned_qty)
    on conflict (order_id, variant_id) do update set planned_qty = production_order_lines.planned_qty + excluded.planned_qty;
  end loop;

  if jsonb_typeof(p_materials) = 'array' then
    for v_mat in
      select (x->>'material_id')::uuid as material_id, round((x->>'planned_qty')::numeric, 3) as planned_qty
      from jsonb_array_elements(p_materials) x
    loop
      if v_mat.planned_qty > 0 then
        insert into public.production_material_plan (order_id, material_id, planned_qty)
        values (v_ord_id, v_mat.material_id, v_mat.planned_qty)
        on conflict (order_id, material_id) do update set planned_qty = production_material_plan.planned_qty + excluded.planned_qty;
      end if;
    end loop;
  end if;

  return jsonb_build_object('order_id', v_ord_id, 'order_no', v_ord_no, 'status', 'planned');
end;
$$;

-- F. Update Production Stage (cannot jump to 'completed' or 'cancelled' directly)
create or replace function public.update_production_stage(
  p_order_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.production_orders%rowtype;
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;
  if p_status not in ('planned','cutting','stitching','finishing') then
    raise exception 'INVALID_STAGE';
  end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then
    raise exception 'ORDER_FINALIZED';
  end if;

  update public.production_orders set status = p_status, updated_at = now() where id = p_order_id;
  return jsonb_build_object('order_id', p_order_id, 'status', p_status);
end;
$$;

-- G. Log Materials Used & Wasted (atomic sufficiency check + freezes unit cost immediately)
create or replace function public.log_production_materials(
  p_idempotency_key uuid,
  p_order_id uuid,
  p_lines jsonb,                -- [{material_id, qty_used, qty_wasted, note}]
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.production_orders%rowtype;
  v_line record;
  v_mat public.materials%rowtype;
  v_need numeric(12,3);
  v_new_qty numeric(12,3);
  v_avg_cost numeric(12,4);
  v_log_id uuid;
  v_logged integer := 0;
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;

  if exists (select 1 from public.production_material_logs where idempotency_key = p_idempotency_key) then
    return jsonb_build_object('order_id', p_order_id, 'replayed', true);
  end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then
    raise exception 'ORDER_FINALIZED';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'MATERIALS_REQUIRED';
  end if;

  for v_line in
    select
      (x->>'material_id')::uuid as material_id,
      greatest(0, round(coalesce((x->>'qty_used')::numeric, 0), 3)) as qty_used,
      greatest(0, round(coalesce((x->>'qty_wasted')::numeric, 0), 3)) as qty_wasted,
      left(coalesce(trim(x->>'note'), ''), 260) as note
    from jsonb_array_elements(p_lines) x
    order by (x->>'material_id')::uuid
  loop
    v_need := round(v_line.qty_used + v_line.qty_wasted, 3);
    if v_need <= 0 then continue; end if;

    select * into v_mat from public.materials where id = v_line.material_id for update;
    if not found then raise exception 'MATERIAL_NOT_FOUND'; end if;

    if v_mat.stock_qty < v_need then
      raise exception 'INSUFFICIENT_MATERIAL:% (available %, needed %)', v_mat.name, v_mat.stock_qty, v_need;
    end if;

    select coalesce(avg_unit_cost, 0) into v_avg_cost
    from public.material_costs where material_id = v_line.material_id;
    v_avg_cost := coalesce(v_avg_cost, 0);

    v_new_qty := v_mat.stock_qty;

    if v_line.qty_used > 0 then
      v_new_qty := round(v_new_qty - v_line.qty_used, 3);
      insert into public.production_material_logs (
        idempotency_key, order_id, material_id, log_type, qty, note, created_by
      ) values (
        p_idempotency_key, p_order_id, v_line.material_id, 'use', v_line.qty_used,
        coalesce(nullif(v_line.note, ''), left(trim(p_reason), 260)), auth.uid()
      ) returning id into v_log_id;

      insert into public.production_material_log_costs (log_id, unit_cost_snapshot, total_cost_snapshot)
      values (v_log_id, v_avg_cost, round(v_line.qty_used * v_avg_cost, 2));

      insert into public.material_stock_movements (
        material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_line.material_id, 'prod_use', -v_line.qty_used, v_new_qty, 'production_order', p_order_id,
        'Used in ' || v_ord.order_no, auth.uid()
      );
      v_logged := v_logged + 1;
    end if;

    if v_line.qty_wasted > 0 then
      v_new_qty := round(v_new_qty - v_line.qty_wasted, 3);
      insert into public.production_material_logs (
        idempotency_key, order_id, material_id, log_type, qty, note, created_by
      ) values (
        p_idempotency_key, p_order_id, v_line.material_id, 'waste', v_line.qty_wasted,
        coalesce(nullif(v_line.note, ''), left(trim(p_reason), 260)), auth.uid()
      ) returning id into v_log_id;

      insert into public.production_material_log_costs (log_id, unit_cost_snapshot, total_cost_snapshot)
      values (v_log_id, v_avg_cost, round(v_line.qty_wasted * v_avg_cost, 2));

      insert into public.material_stock_movements (
        material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_line.material_id, 'prod_waste', -v_line.qty_wasted, v_new_qty, 'production_order', p_order_id,
        'Waste in ' || v_ord.order_no, auth.uid()
      );
      v_logged := v_logged + 1;
    end if;

    update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_line.material_id;
  end loop;

  if v_logged = 0 then
    raise exception 'ZERO_QTY_LOGGED';
  end if;

  update public.production_orders set updated_at = now() where id = p_order_id;
  return jsonb_build_object('order_id', p_order_id, 'logged_entries', v_logged);
end;
$$;

-- H. Complete Production Batch (partial or full; idempotent; adds to shared dress stock ONCE ONLY & freezes cost)
create or replace function public.complete_production_batch(
  p_idempotency_key uuid,
  p_order_id uuid,
  p_lines jsonb,                -- [{variant_id, qty}]
  p_labour_cost numeric default null,
  p_other_cost numeric default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.production_completions%rowtype;
  v_ord public.production_orders%rowtype;
  v_meta public.production_order_cost_meta%rowtype;
  v_line record;
  v_ol public.production_order_lines%rowtype;
  v_var public.product_variants%rowtype;
  v_batch_total integer := 0;
  v_rem_before integer := 0;
  v_rem_after integer := 0;
  v_comp_id uuid;
  v_new_stock integer;
  v_mat_total numeric(12,2);
  v_mat_unalloc numeric(12,2);
  v_mat_alloc numeric(12,2);
  v_lab_alloc numeric(12,2);
  v_oth_alloc numeric(12,2);
  v_unit_mat numeric(12,2);
  v_unit_lab numeric(12,2);
  v_unit_oth numeric(12,2);
  v_unit_cost numeric(12,2);
  v_sell_price numeric(12,2);
  v_margin_qar numeric(12,2);
  v_margin_pct numeric(7,2);
  v_old_var_cost numeric(12,2);
  v_new_var_cost numeric(12,2);
  v_next_status text;
  v_completed_total integer;
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_existing from public.production_completions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('completion_id', v_existing.id, 'order_id', v_existing.order_id, 'batch_total', v_existing.total_qty, 'replayed', true);
  end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then
    raise exception 'ORDER_FINALIZED';
  end if;

  select * into v_meta from public.production_order_cost_meta where order_id = p_order_id for update;

  select coalesce(sum(planned_qty - completed_qty - cancelled_qty), 0) into v_rem_before
  from public.production_order_lines where order_id = p_order_id;

  -- First pass: compute batch total & validate lines
  select coalesce(sum((x->>'qty')::integer), 0) into v_batch_total
  from jsonb_array_elements(p_lines) x
  where (x->>'qty')::integer > 0;

  if v_batch_total <= 0 then
    raise exception 'BATCH_QTY_REQUIRED';
  end if;

  insert into public.production_completions (idempotency_key, order_id, total_qty, note, created_by)
  values (p_idempotency_key, p_order_id, v_batch_total, left(coalesce(trim(p_note), ''), 300), auth.uid())
  returning id into v_comp_id;

  -- Frozen material cost calculation (pro-rata unallocated frozen logs)
  select coalesce(sum(mc.total_cost_snapshot), 0) into v_mat_total
  from public.production_material_log_costs mc
  join public.production_material_logs ml on ml.id = mc.log_id
  where ml.order_id = p_order_id;

  v_mat_unalloc := greatest(0, round(v_mat_total - coalesce(v_meta.material_cost_allocated, 0), 2));
  v_mat_alloc := case
    when v_batch_total = v_rem_before then v_mat_unalloc
    else round(v_mat_unalloc * (v_batch_total::numeric / v_rem_before::numeric), 2)
  end;

  if p_labour_cost is not null and public.can_view_costs() then
    v_lab_alloc := greatest(0, round(p_labour_cost, 2));
  else
    v_lab_alloc := case
      when v_batch_total = v_rem_before then greatest(0, round(coalesce(v_meta.planned_labour_cost, 0) - coalesce(v_meta.labour_cost_allocated, 0), 2))
      else round(greatest(0, coalesce(v_meta.planned_labour_cost, 0) - coalesce(v_meta.labour_cost_allocated, 0)) * (v_batch_total::numeric / v_rem_before::numeric), 2)
    end;
  end if;

  if p_other_cost is not null and public.can_view_costs() then
    v_oth_alloc := greatest(0, round(p_other_cost, 2));
  else
    v_oth_alloc := case
      when v_batch_total = v_rem_before then greatest(0, round(coalesce(v_meta.planned_other_cost, 0) - coalesce(v_meta.other_cost_allocated, 0), 2))
      else round(greatest(0, coalesce(v_meta.planned_other_cost, 0) - coalesce(v_meta.other_cost_allocated, 0)) * (v_batch_total::numeric / v_rem_before::numeric), 2)
    end;
  end if;

  v_unit_mat := round(v_mat_alloc / v_batch_total, 2);
  v_unit_lab := round(v_lab_alloc / v_batch_total, 2);
  v_unit_oth := round(v_oth_alloc / v_batch_total, 2);
  v_unit_cost := round((v_mat_alloc + v_lab_alloc + v_oth_alloc) / v_batch_total, 2);

  select coalesce(price, 0) into v_sell_price from public.products where id = v_ord.product_id;
  v_margin_qar := round(v_sell_price - v_unit_cost, 2);
  v_margin_pct := case when v_sell_price > 0 then round((v_margin_qar / v_sell_price) * 100, 2) else 0 end;

  -- Lock & update each size line and shared product_variants stock (sorted by variant_id)
  for v_line in
    select (x->>'variant_id')::uuid as variant_id, (x->>'qty')::integer as qty
    from jsonb_array_elements(p_lines) x
    where (x->>'qty')::integer > 0
    order by (x->>'variant_id')::uuid
  loop
    select * into v_ol
    from public.production_order_lines
    where order_id = p_order_id and variant_id = v_line.variant_id
    for update;

    if not found then raise exception 'LINE_NOT_FOUND'; end if;
    if v_ol.completed_qty + v_ol.cancelled_qty + v_line.qty > v_ol.planned_qty then
      raise exception 'OVER_COMPLETION_NOT_ALLOWED:% remaining for size %',
        (v_ol.planned_qty - v_ol.completed_qty - v_ol.cancelled_qty), v_ol.size_snapshot;
    end if;

    select * into v_var from public.product_variants where id = v_line.variant_id for update;
    select coalesce(cost_price, 0) into v_old_var_cost from public.variant_costs where variant_id = v_var.id;
    v_old_var_cost := coalesce(v_old_var_cost, 0);

    v_new_stock := v_var.stock_qty + v_line.qty;
    v_new_var_cost := round(((v_var.stock_qty * v_old_var_cost) + (v_line.qty * v_unit_cost)) / v_new_stock, 2);

    update public.production_order_lines
    set completed_qty = completed_qty + v_line.qty
    where id = v_ol.id;

    update public.product_variants
    set stock_qty = v_new_stock, updated_at = now()
    where id = v_var.id;

    insert into public.variant_costs (variant_id, cost_price, updated_by, updated_at)
    values (v_var.id, v_new_var_cost, auth.uid(), now())
    on conflict (variant_id) do update set
      cost_price = excluded.cost_price,
      updated_by = auth.uid(),
      updated_at = now();

    insert into public.production_completion_items (completion_id, variant_id, size_snapshot, qty)
    values (v_comp_id, v_var.id, v_ol.size_snapshot, v_line.qty);

    insert into public.stock_movements (
      variant_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
    ) values (
      v_var.id, 'production_in', v_line.qty, v_new_stock, 'production_completion', v_comp_id,
      'Completed in ' || v_ord.order_no, auth.uid()
    );
  end loop;

  update public.production_order_cost_meta set
    material_cost_allocated = round(material_cost_allocated + v_mat_alloc, 2),
    labour_cost_allocated = round(labour_cost_allocated + v_lab_alloc, 2),
    other_cost_allocated = round(other_cost_allocated + v_oth_alloc, 2)
  where order_id = p_order_id;

  insert into public.production_cost_snapshots (
    completion_id, order_id, product_id, batch_qty,
    material_cost_total, labour_cost_total, other_cost_total,
    unit_material_cost, unit_labour_cost, unit_other_cost,
    total_unit_cost, selling_price_snapshot, margin_qar, margin_pct
  ) values (
    v_comp_id, p_order_id, v_ord.product_id, v_batch_total,
    v_mat_alloc, v_lab_alloc, v_oth_alloc,
    v_unit_mat, v_unit_lab, v_unit_oth,
    v_unit_cost, v_sell_price, v_margin_qar, v_margin_pct
  );

  select
    coalesce(sum(planned_qty - completed_qty - cancelled_qty), 0),
    coalesce(sum(completed_qty), 0)
  into v_rem_after, v_completed_total
  from public.production_order_lines where order_id = p_order_id;

  v_next_status := case when v_rem_after = 0 then 'completed' else v_ord.status end;
  update public.production_orders set status = v_next_status, updated_at = now() where id = p_order_id;

  if public.can_view_costs() then
    return jsonb_build_object(
      'completion_id', v_comp_id,
      'order_no', v_ord.order_no,
      'status', v_next_status,
      'batch_total', v_batch_total,
      'completed_total', v_completed_total,
      'unit_cost', v_unit_cost,
      'margin_qar', v_margin_qar,
      'margin_pct', v_margin_pct
    );
  end if;

  return jsonb_build_object(
    'completion_id', v_comp_id,
    'order_no', v_ord.order_no,
    'status', v_next_status,
    'batch_total', v_batch_total,
    'completed_total', v_completed_total
  );
end;
$$;

-- I. Cancel Production Order (preserves completed batches & waste; optionally returns unused materials)
create or replace function public.cancel_production_order(
  p_order_id uuid,
  p_reason text,
  p_return_items jsonb default '[]'::jsonb   -- [{material_id, qty}]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.production_orders%rowtype;
  v_ret record;
  v_mat public.materials%rowtype;
  v_used_net numeric(12,3);
  v_orig_avg numeric(12,4);
  v_new_qty numeric(12,3);
  v_log_id uuid;
  v_cancelled_qty integer := 0;
begin
  if not public.can_manage_production() then
    raise exception 'UNAUTHORIZED';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then
    raise exception 'ORDER_FINALIZED';
  end if;

  -- Cancel remaining uncompleted qty only (already completed dresses remain in stock!)
  update public.production_order_lines
  set cancelled_qty = planned_qty - completed_qty
  where order_id = p_order_id;

  select coalesce(sum(cancelled_qty), 0) into v_cancelled_qty
  from public.production_order_lines where order_id = p_order_id;

  -- Optional return of unused 'use' materials (never returns 'waste')
  if jsonb_typeof(p_return_items) = 'array' then
    for v_ret in
      select (x->>'material_id')::uuid as material_id, round((x->>'qty')::numeric, 3) as qty
      from jsonb_array_elements(p_return_items) x
      where round((x->>'qty')::numeric, 3) > 0
      order by (x->>'material_id')::uuid
    loop
      select coalesce(sum(case when log_type = 'use' then qty when log_type = 'return' then -qty else 0 end), 0)
      into v_used_net
      from public.production_material_logs
      where order_id = p_order_id and material_id = v_ret.material_id;

      if v_ret.qty > v_used_net then
        raise exception 'RETURN_EXCEEDS_UNUSED_MATERIAL:Max returnable is %', v_used_net;
      end if;

      -- Average frozen unit cost originally charged on this order for this material
      select case when sum(ml.qty) > 0 then round(sum(mc.total_cost_snapshot) / sum(ml.qty), 4) else 0 end
      into v_orig_avg
      from public.production_material_logs ml
      join public.production_material_log_costs mc on mc.log_id = ml.id
      where ml.order_id = p_order_id and ml.material_id = v_ret.material_id and ml.log_type = 'use';

      select * into v_mat from public.materials where id = v_ret.material_id for update;
      v_new_qty := round(v_mat.stock_qty + v_ret.qty, 3);
      update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_ret.material_id;

      insert into public.production_material_logs (
        idempotency_key, order_id, material_id, log_type, qty, note, created_by
      ) values (
        gen_random_uuid(), p_order_id, v_ret.material_id, 'return', v_ret.qty,
        'Returned on cancel: ' || left(trim(p_reason), 240), auth.uid()
      ) returning id into v_log_id;

      insert into public.production_material_log_costs (log_id, unit_cost_snapshot, total_cost_snapshot)
      values (v_log_id, coalesce(v_orig_avg, 0), -round(v_ret.qty * coalesce(v_orig_avg, 0), 2));

      insert into public.material_stock_movements (
        material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_ret.material_id, 'prod_return', v_ret.qty, v_new_qty, 'production_order', p_order_id,
        'Returned from cancelled ' || v_ord.order_no, auth.uid()
      );
    end loop;
  end if;

  update public.production_orders
  set status = 'cancelled',
      cancel_reason = left(trim(p_reason), 300),
      cancelled_by = auth.uid(),
      cancelled_at = now(),
      updated_at = now()
  where id = p_order_id;

  return jsonb_build_object('order_id', p_order_id, 'order_no', v_ord.order_no, 'status', 'cancelled', 'cancelled_qty', v_cancelled_qty);
end;
$$;

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [5/8] migration_employees.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Employees, Attendance, Leave, Salaries & Audit Migration
-- Non-destructive. Run AFTER backup and AFTER:
--   schema.sql, migration_physical_shop.sql, migration_crm.sql,
--   migration_purchases_production.sql.
-- Currency: QAR (numeric(12,2)). NO TAX. NO invented labour law formulas.
-- PRIVACY: Stores NO national ID / QID / passport / IBAN / bank account numbers.
-- Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Extend staff_profiles with 'production_staff' role & safe work-only profile fields
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.staff_profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff_profiles drop constraint %I', v_con);
  end loop;
end $$;

alter table public.staff_profiles
  add constraint staff_profiles_role_check
  check (role in ('owner', 'manager', 'cashier', 'production_staff'));

alter table public.staff_profiles
  add column if not exists job_title text not null default '' check (length(job_title) <= 80),
  add column if not exists department text not null default '' check (length(department) <= 80),
  add column if not exists work_phone text not null default '' check (length(work_phone) <= 30),
  add column if not exists email_label text not null default '' check (length(email_label) <= 120),
  add column if not exists hire_date date,
  add column if not exists terminated_at date,
  add column if not exists termination_reason text not null default '' check (length(termination_reason) <= 300),
  add column if not exists updated_at timestamptz not null default now();

-- 2. Strict Active-Aware Role Helpers (SECURITY DEFINER, fixed search_path)
-- Disabled staff_profiles row (active = false) revokes access immediately even if in legacy admins.
create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(
    (select (role = 'owner' and active = true) from public.staff_profiles where user_id = auth.uid()),
    exists (select 1 from public.admins where user_id = auth.uid())
  );
$$;

create or replace function public.is_manager()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'manager' and active = true
  );
$$;

create or replace function public.is_cashier()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'cashier' and active = true
  );
$$;

create or replace function public.is_production_staff()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and role = 'production_staff' and active = true
  );
$$;

create or replace function public.is_active_employee()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or exists (
    select 1 from public.staff_profiles
    where user_id = auth.uid() and active = true
  );
$$;

-- Operational production access includes owner, manager, and production_staff (costs still guarded by can_view_costs())
create or replace function public.can_manage_production()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner() or public.is_manager() or public.is_production_staff();
$$;

-- Tighten cancel_production_order so production_staff cannot cancel orders (owner & manager only)
create or replace function public.assert_manager_or_owner()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_owner() or public.is_manager()) then
    raise exception 'MANAGER_OR_OWNER_ONLY';
  end if;
end;
$$;

-- 3. Immutable HR Audit Log (Owner-only SELECT; append-only via SECURITY DEFINER RPCs/triggers)
create table if not exists public.hr_audit_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('role','attendance','leave','salary','advance')),
  entity_id uuid,
  target_user_id uuid references auth.users on delete set null,
  action text not null check (length(trim(action)) > 0 and length(action) <= 60),
  old_data jsonb,
  new_data jsonb,
  reason text not null default '' check (length(reason) <= 300),
  actor_user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_hr_audit_created on public.hr_audit_log(created_at desc);
create index if not exists idx_hr_audit_entity on public.hr_audit_log(entity_type, created_at desc);

create or replace function public.write_hr_audit(
  p_entity_type text,
  p_entity_id uuid,
  p_target_user_id uuid,
  p_action text,
  p_old jsonb default null,
  p_new jsonb default null,
  p_reason text default ''
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.hr_audit_log (
    entity_type, entity_id, target_user_id, action, old_data, new_data, reason, actor_user_id
  ) values (
    p_entity_type, p_entity_id, p_target_user_id, p_action, p_old, p_new,
    left(coalesce(trim(p_reason), ''), 300), auth.uid()
  );
$$;

-- Trigger to audit even direct Owner table edits to staff_profiles (role, active, costs, discount caps)
create or replace function public.trg_audit_staff_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_hr_audit('role', null, new.user_id, 'profile_created', null,
      jsonb_build_object('display_name', new.display_name, 'role', new.role, 'can_view_costs', new.can_view_costs, 'active', new.active), '');
  elsif (new.role is distinct from old.role)
     or (new.active is distinct from old.active)
     or (new.can_view_costs is distinct from old.can_view_costs)
     or (new.max_discount_pct is distinct from old.max_discount_pct)
     or (new.max_discount_qar is distinct from old.max_discount_qar) then
    perform public.write_hr_audit('role', null, new.user_id,
      case when old.active and not new.active then 'access_disabled' else 'role_updated' end,
      jsonb_build_object('role', old.role, 'can_view_costs', old.can_view_costs, 'active', old.active, 'max_discount_pct', old.max_discount_pct, 'max_discount_qar', old.max_discount_qar),
      jsonb_build_object('role', new.role, 'can_view_costs', new.can_view_costs, 'active', new.active, 'max_discount_pct', new.max_discount_pct, 'max_discount_qar', new.max_discount_qar),
      coalesce(new.termination_reason, ''));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_staff_profiles on public.staff_profiles;
create trigger trg_audit_staff_profiles
after insert or update on public.staff_profiles
for each row execute function public.trg_audit_staff_profile();

-- 4. Attendance & Manager-Approved Corrections (allows split shifts; server-time clock in/out)
create table if not exists public.attendance_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  work_date date not null default public.qatar_today(),
  check_in_at timestamptz not null,
  check_out_at timestamptz,
  total_minutes integer check (total_minutes is null or total_minutes >= 0),
  status text not null default 'open' check (status in ('open','completed','corrected')),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out_at is null or check_out_at >= check_in_at)
);

create index if not exists idx_att_logs_user_date on public.attendance_logs(user_id, work_date desc);

create table if not exists public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid references public.attendance_logs(id) on delete set null,
  requested_by uuid not null references auth.users on delete restrict,
  work_date date not null,
  requested_check_in_at timestamptz not null,
  requested_check_out_at timestamptz,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 300),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (length(review_note) <= 300),
  created_at timestamptz not null default now(),
  check (requested_check_out_at is null or requested_check_out_at >= requested_check_in_at)
);

create index if not exists idx_att_corr_status on public.attendance_corrections(status, created_at desc);

-- 5. Leave Types, Owner-Set Balances & Leave Requests (NO invented labour law defaults)
create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0 and length(name) <= 60),
  paid boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.leave_balances (
  user_id uuid not null references auth.users on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  year integer not null check (year >= 2020 and year <= 2100),
  entitled_days numeric(6,2) not null default 0 check (entitled_days >= 0),
  used_days numeric(6,2) not null default 0 check (used_days >= 0),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now(),
  primary key (user_id, leave_type_id, year)
);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  days_requested numeric(6,2) not null check (days_requested > 0),
  reason text not null default '' check (length(reason) <= 400),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reviewed_by uuid references auth.users on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '' check (length(review_note) <= 300),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists idx_leave_req_user on public.leave_requests(user_id, created_at desc);

-- 6. Salaries & Advances (STRICTLY Owner-only; NO ID / bank numbers; NO invented formulas)
create table if not exists public.salary_advances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  advance_date date not null default public.qatar_today(),
  amount numeric(12,2) not null check (amount > 0),
  recovered_amount numeric(12,2) not null default 0 check (recovered_amount >= 0 and recovered_amount <= amount),
  payment_method text not null check (payment_method in ('cash','card','bank_transfer')),
  note text not null default '' check (length(note) <= 300),
  status text not null default 'open' check (status in ('open','recovered')),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.salary_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete restrict,
  pay_period text not null check (pay_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  basic_pay numeric(12,2) not null default 0 check (basic_pay >= 0),
  allowances numeric(12,2) not null default 0 check (allowances >= 0),
  overtime_pay numeric(12,2) not null default 0 check (overtime_pay >= 0),
  overtime_note text not null default '' check (length(overtime_note) <= 160),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  advances_deducted numeric(12,2) not null default 0 check (advances_deducted >= 0),
  advance_id uuid references public.salary_advances(id) on delete set null,
  net_pay numeric(12,2) not null default 0,
  payment_status text not null default 'draft' check (payment_status in ('draft','approved','paid')),
  payment_method text not null default 'cash' check (payment_method in ('cash','card','bank_transfer')),
  payment_date date,
  notes text not null default '' check (length(notes) <= 400),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pay_period)
);

-- 7. Enable RLS & Strict Policies
alter table public.hr_audit_log enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.leave_types enable row level security;
alter table public.leave_balances enable row level security;
alter table public.leave_requests enable row level security;
alter table public.salary_advances enable row level security;
alter table public.salary_records enable row level security;

-- staff_profiles: Owner full; Manager reads roster (needed for attendance/leave approvals); others read self only
drop policy if exists "staff reads self" on public.staff_profiles;
drop policy if exists "manager reads roster" on public.staff_profiles;
create policy "staff reads self" on public.staff_profiles
  for select using (user_id = auth.uid() or public.is_owner() or public.is_manager());
drop policy if exists "owner manages staff" on public.staff_profiles;
create policy "owner manages staff" on public.staff_profiles
  for all using (public.is_owner()) with check (public.is_owner());

-- hr_audit_log: Owner READ only (append-only via RPC/trigger; zero UPDATE/DELETE)
drop policy if exists "owner reads hr audit" on public.hr_audit_log;
create policy "owner reads hr audit" on public.hr_audit_log
  for select using (public.is_owner());

-- attendance_logs & corrections: own rows OR owner/manager; writes via RPC only
drop policy if exists "read attendance" on public.attendance_logs;
create policy "read attendance" on public.attendance_logs
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));
drop policy if exists "read att corrections" on public.attendance_corrections;
create policy "read att corrections" on public.attendance_corrections
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and requested_by = auth.uid()));

-- leave_types: active employees read; Owner writes
drop policy if exists "employees read leave types" on public.leave_types;
create policy "employees read leave types" on public.leave_types
  for select using (public.is_active_employee());
drop policy if exists "owner manages leave types" on public.leave_types;
create policy "owner manages leave types" on public.leave_types
  for all using (public.is_owner()) with check (public.is_owner());

-- leave_balances & leave_requests: own rows OR owner/manager; balances written by Owner only
drop policy if exists "read leave balances" on public.leave_balances;
create policy "read leave balances" on public.leave_balances
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));
drop policy if exists "read leave requests" on public.leave_requests;
create policy "read leave requests" on public.leave_requests
  for select using (public.is_owner() or public.is_manager() or (public.is_active_employee() and user_id = auth.uid()));

-- salaries & advances: STRICTLY Owner ONLY (Manager, Cashier & Production Staff DENIED)
drop policy if exists "owner manages salary advances" on public.salary_advances;
create policy "owner manages salary advances" on public.salary_advances
  for all using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owner manages salary records" on public.salary_records;
create policy "owner manages salary records" on public.salary_records
  for all using (public.is_owner()) with check (public.is_owner());

-- 8. Atomic RPCs (SECURITY DEFINER, fixed search_path)

-- A. Owner-only Save / Update Employee Profile (logs changes via trigger)
create or replace function public.save_employee_profile(
  p_user_id uuid,
  p_display_name text,
  p_role text,
  p_job_title text default '',
  p_department text default '',
  p_work_phone text default '',
  p_email_label text default '',
  p_hire_date date default null,
  p_can_view_costs boolean default false,
  p_max_discount_pct numeric default 0,
  p_max_discount_qar numeric default 0,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_role not in ('owner','manager','cashier','production_staff') then raise exception 'INVALID_ROLE'; end if;
  if length(trim(coalesce(p_display_name, ''))) = 0 then raise exception 'NAME_REQUIRED'; end if;

  v_role := p_role;
  insert into public.staff_profiles (
    user_id, display_name, role, job_title, department, work_phone, email_label,
    hire_date, can_view_costs, max_discount_pct, max_discount_qar, active, updated_at
  ) values (
    p_user_id, left(trim(p_display_name), 100), v_role,
    left(coalesce(trim(p_job_title), ''), 80),
    left(coalesce(trim(p_department), ''), 80),
    left(coalesce(trim(p_work_phone), ''), 30),
    left(coalesce(trim(p_email_label), ''), 120),
    p_hire_date,
    case when v_role = 'owner' then true when v_role = 'manager' then coalesce(p_can_view_costs, false) else false end,
    greatest(0, least(100, round(coalesce(p_max_discount_pct, 0), 2))),
    greatest(0, round(coalesce(p_max_discount_qar, 0), 2)),
    coalesce(p_active, true),
    now()
  )
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    role = excluded.role,
    job_title = excluded.job_title,
    department = excluded.department,
    work_phone = excluded.work_phone,
    email_label = excluded.email_label,
    hire_date = excluded.hire_date,
    can_view_costs = excluded.can_view_costs,
    max_discount_pct = excluded.max_discount_pct,
    max_discount_qar = excluded.max_discount_qar,
    active = excluded.active,
    terminated_at = case when excluded.active then null else staff_profiles.terminated_at end,
    termination_reason = case when excluded.active then '' else staff_profiles.termination_reason end,
    updated_at = now();

  return jsonb_build_object('user_id', p_user_id, 'role', v_role, 'active', coalesce(p_active, true));
end;
$$;

-- B. Owner-only Disable Employee Access (never deletes records)
create or replace function public.disable_employee(
  p_user_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_user_id = auth.uid() then raise exception 'CANNOT_DISABLE_SELF'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;

  update public.staff_profiles
  set active = false,
      terminated_at = public.qatar_today(),
      termination_reason = left(trim(p_reason), 300),
      updated_at = now()
  where user_id = p_user_id;

  if not found then raise exception 'EMPLOYEE_NOT_FOUND'; end if;
  return jsonb_build_object('user_id', p_user_id, 'active', false);
end;
$$;

-- C. Clock In / Clock Out (server timestamp in Asia/Qatar; prevents double open shift)
create or replace function public.clock_in(p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_now timestamptz := now();
  v_date date := public.qatar_today();
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;

  if exists (select 1 from public.attendance_logs where user_id = auth.uid() and check_out_at is null) then
    raise exception 'ALREADY_CLOCKED_IN';
  end if;

  insert into public.attendance_logs (user_id, work_date, check_in_at, status, note)
  values (auth.uid(), v_date, v_now, 'open', left(coalesce(trim(p_note), ''), 300))
  returning id into v_id;

  perform public.write_hr_audit('attendance', v_id, auth.uid(), 'clock_in', null,
    jsonb_build_object('work_date', v_date, 'check_in_at', v_now), p_note);

  return jsonb_build_object('id', v_id, 'work_date', v_date, 'check_in_at', v_now);
end;
$$;

create or replace function public.clock_out(p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_log public.attendance_logs%rowtype;
  v_now timestamptz := now();
  v_mins integer;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;

  select * into v_log from public.attendance_logs
  where user_id = auth.uid() and check_out_at is null
  order by check_in_at desc limit 1 for update;
  if not found then raise exception 'NOT_CLOCKED_IN'; end if;

  v_mins := greatest(0, round(extract(epoch from (v_now - v_log.check_in_at)) / 60)::integer);
  update public.attendance_logs
  set check_out_at = v_now,
      total_minutes = v_mins,
      status = 'completed',
      note = case when length(trim(coalesce(p_note, ''))) > 0 then left(trim(p_note), 300) else note end,
      updated_at = v_now
  where id = v_log.id;

  perform public.write_hr_audit('attendance', v_log.id, auth.uid(), 'clock_out',
    jsonb_build_object('check_in_at', v_log.check_in_at, 'check_out_at', null),
    jsonb_build_object('check_in_at', v_log.check_in_at, 'check_out_at', v_now, 'total_minutes', v_mins), p_note);

  return jsonb_build_object('id', v_log.id, 'check_out_at', v_now, 'total_minutes', v_mins);
end;
$$;

-- D. Attendance Correction Request & Manager/Owner Approval (no Manager self-approval)
create or replace function public.request_attendance_correction(
  p_attendance_id uuid,
  p_work_date date,
  p_requested_check_in_at timestamptz,
  p_requested_check_out_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_att public.attendance_logs%rowtype;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;
  if p_requested_check_out_at is not null and p_requested_check_out_at < p_requested_check_in_at then
    raise exception 'INVALID_TIME_RANGE';
  end if;

  if p_attendance_id is not null then
    select * into v_att from public.attendance_logs where id = p_attendance_id;
    if not found or v_att.user_id <> auth.uid() then
      raise exception 'ATTENDANCE_NOT_OWNED';
    end if;
  end if;

  insert into public.attendance_corrections (
    attendance_id, requested_by, work_date, requested_check_in_at, requested_check_out_at, reason
  ) values (
    p_attendance_id, auth.uid(), p_work_date, p_requested_check_in_at, p_requested_check_out_at, left(trim(p_reason), 300)
  ) returning id into v_id;

  perform public.write_hr_audit('attendance', v_id, auth.uid(), 'correction_requested', null,
    jsonb_build_object('work_date', p_work_date, 'check_in', p_requested_check_in_at, 'check_out', p_requested_check_out_at), p_reason);

  return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

create or replace function public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,   -- 'approved' | 'rejected'
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_corr public.attendance_corrections%rowtype;
  v_att public.attendance_logs%rowtype;
  v_old jsonb := null;
  v_mins integer := null;
  v_att_id uuid;
begin
  perform public.assert_manager_or_owner();
  if p_decision not in ('approved','rejected') then raise exception 'INVALID_DECISION'; end if;

  select * into v_corr from public.attendance_corrections where id = p_correction_id for update;
  if not found then raise exception 'CORRECTION_NOT_FOUND'; end if;
  if v_corr.status <> 'pending' then raise exception 'ALREADY_REVIEWED'; end if;
  if not public.is_owner() and v_corr.requested_by = auth.uid() then
    raise exception 'CANNOT_SELF_APPROVE';
  end if;

  if p_decision = 'approved' then
    if v_corr.requested_check_out_at is not null then
      v_mins := greatest(0, round(extract(epoch from (v_corr.requested_check_out_at - v_corr.requested_check_in_at)) / 60)::integer);
    end if;

    if v_corr.attendance_id is not null then
      select * into v_att from public.attendance_logs where id = v_corr.attendance_id for update;
      v_old := jsonb_build_object('check_in_at', v_att.check_in_at, 'check_out_at', v_att.check_out_at, 'status', v_att.status);
      update public.attendance_logs set
        work_date = v_corr.work_date,
        check_in_at = v_corr.requested_check_in_at,
        check_out_at = v_corr.requested_check_out_at,
        total_minutes = v_mins,
        status = 'corrected',
        updated_at = now()
      where id = v_att.id;
      v_att_id := v_att.id;
    else
      insert into public.attendance_logs (
        user_id, work_date, check_in_at, check_out_at, total_minutes, status, note
      ) values (
        v_corr.requested_by, v_corr.work_date, v_corr.requested_check_in_at, v_corr.requested_check_out_at,
        v_mins, 'corrected', 'Approved correction: ' || left(v_corr.reason, 220)
      ) returning id into v_att_id;
    end if;
  end if;

  update public.attendance_corrections set
    status = p_decision,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    review_note = left(coalesce(trim(p_note), ''), 300)
  where id = p_correction_id;

  perform public.write_hr_audit('attendance', coalesce(v_att_id, p_correction_id), v_corr.requested_by,
    'correction_' || p_decision, v_old,
    jsonb_build_object('work_date', v_corr.work_date, 'check_in_at', v_corr.requested_check_in_at, 'check_out_at', v_corr.requested_check_out_at, 'total_minutes', v_mins),
    coalesce(nullif(trim(p_note), ''), v_corr.reason));

  return jsonb_build_object('id', p_correction_id, 'status', p_decision);
end;
$$;

-- E. Leave Balances (Owner-only) & Requests (Manager/Owner approve; no Manager self-approval)
create or replace function public.set_leave_balance(
  p_user_id uuid,
  p_leave_type_id uuid,
  p_year integer,
  p_entitled_days numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old numeric(6,2);
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_entitled_days < 0 then raise exception 'INVALID_DAYS'; end if;

  select entitled_days into v_old from public.leave_balances
  where user_id = p_user_id and leave_type_id = p_leave_type_id and year = p_year;

  insert into public.leave_balances (user_id, leave_type_id, year, entitled_days, updated_by, updated_at)
  values (p_user_id, p_leave_type_id, p_year, round(p_entitled_days, 2), auth.uid(), now())
  on conflict (user_id, leave_type_id, year) do update set
    entitled_days = excluded.entitled_days,
    updated_by = auth.uid(),
    updated_at = now();

  perform public.write_hr_audit('leave', p_leave_type_id, p_user_id, 'balance_set',
    case when v_old is not null then jsonb_build_object('year', p_year, 'entitled_days', v_old) else null end,
    jsonb_build_object('year', p_year, 'entitled_days', round(p_entitled_days, 2)), '');

  return jsonb_build_object('user_id', p_user_id, 'year', p_year, 'entitled_days', round(p_entitled_days, 2));
end;
$$;

create or replace function public.submit_leave_request(
  p_leave_type_id uuid,
  p_start_date date,
  p_end_date date,
  p_days_requested numeric,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_active_employee() then raise exception 'ACCOUNT_DISABLED'; end if;
  if p_end_date < p_start_date then raise exception 'INVALID_DATE_RANGE'; end if;
  if p_days_requested <= 0 then raise exception 'INVALID_DAYS'; end if;

  insert into public.leave_requests (user_id, leave_type_id, start_date, end_date, days_requested, reason)
  values (auth.uid(), p_leave_type_id, p_start_date, p_end_date, round(p_days_requested, 2), left(coalesce(trim(p_reason), ''), 400))
  returning id into v_id;

  perform public.write_hr_audit('leave', v_id, auth.uid(), 'leave_requested', null,
    jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date, 'days', round(p_days_requested, 2)), p_reason);

  return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

create or replace function public.review_leave_request(
  p_request_id uuid,
  p_decision text,   -- 'approved' | 'rejected'
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.leave_requests%rowtype;
  v_bal public.leave_balances%rowtype;
  v_year integer;
begin
  perform public.assert_manager_or_owner();
  if p_decision not in ('approved','rejected') then raise exception 'INVALID_DECISION'; end if;

  select * into v_req from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
  if v_req.status <> 'pending' then raise exception 'ALREADY_REVIEWED'; end if;
  if not public.is_owner() and v_req.user_id = auth.uid() then
    raise exception 'CANNOT_SELF_APPROVE';
  end if;

  if p_decision = 'approved' then
    v_year := extract(year from v_req.start_date)::integer;
    select * into v_bal from public.leave_balances
    where user_id = v_req.user_id and leave_type_id = v_req.leave_type_id and year = v_year
    for update;

    if not found then
      raise exception 'LEAVE_BALANCE_NOT_SET';
    end if;
    if v_bal.used_days + v_req.days_requested > v_bal.entitled_days then
      raise exception 'INSUFFICIENT_LEAVE_BALANCE:Remaining % days', (v_bal.entitled_days - v_bal.used_days);
    end if;

    update public.leave_balances
    set used_days = round(used_days + v_req.days_requested, 2), updated_at = now()
    where user_id = v_req.user_id and leave_type_id = v_req.leave_type_id and year = v_year;
  end if;

  update public.leave_requests set
    status = p_decision,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    review_note = left(coalesce(trim(p_note), ''), 300)
  where id = p_request_id;

  perform public.write_hr_audit('leave', p_request_id, v_req.user_id, 'leave_' || p_decision,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', p_decision, 'days', v_req.days_requested),
    p_note);

  return jsonb_build_object('id', p_request_id, 'status', p_decision);
end;
$$;

-- F. Salaries & Advances (STRICTLY Owner-only; NO labour law formulas; NO ID/bank fields)
create or replace function public.record_salary_advance(
  p_user_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_advance_date date default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_amt numeric(12,2);
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  v_amt := round(coalesce(p_amount, 0), 2);
  if v_amt <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  if p_payment_method not in ('cash','card','bank_transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;

  insert into public.salary_advances (user_id, advance_date, amount, payment_method, note, created_by)
  values (p_user_id, coalesce(p_advance_date, public.qatar_today()), v_amt, p_payment_method, left(coalesce(trim(p_note), ''), 300), auth.uid())
  returning id into v_id;

  perform public.write_hr_audit('advance', v_id, p_user_id, 'advance_created', null,
    jsonb_build_object('amount', v_amt, 'payment_method', p_payment_method), p_note);

  return jsonb_build_object('id', v_id, 'amount', v_amt);
end;
$$;

create or replace function public.save_salary_record(
  p_id uuid,
  p_user_id uuid,
  p_pay_period text,
  p_basic_pay numeric,
  p_allowances numeric,
  p_overtime_pay numeric,
  p_overtime_note text,
  p_deductions numeric,
  p_advances_deducted numeric,
  p_advance_id uuid default null,
  p_payment_status text default 'draft',
  p_payment_method text default 'cash',
  p_payment_date date default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.salary_records%rowtype;
  v_adv public.salary_advances%rowtype;
  v_net numeric(12,2);
  v_id uuid;
  v_adv_ded numeric(12,2);
  v_delta_adv numeric(12,2) := 0;
begin
  if not public.is_owner() then raise exception 'OWNER_ONLY'; end if;
  if p_pay_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'INVALID_PAY_PERIOD'; end if;
  if p_payment_status not in ('draft','approved','paid') then raise exception 'INVALID_STATUS'; end if;
  if p_payment_method not in ('cash','card','bank_transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;

  v_adv_ded := greatest(0, round(coalesce(p_advances_deducted, 0), 2));
  -- Simple arithmetic sum of Owner-entered amounts only (no tax / statutory formulas)
  v_net := round(
    greatest(0, coalesce(p_basic_pay, 0))
    + greatest(0, coalesce(p_allowances, 0))
    + greatest(0, coalesce(p_overtime_pay, 0))
    - greatest(0, coalesce(p_deductions, 0))
    - v_adv_ded,
    2
  );

  if p_id is not null then
    select * into v_old from public.salary_records where id = p_id for update;
    if not found then raise exception 'SALARY_NOT_FOUND'; end if;
    v_delta_adv := v_adv_ded - coalesce(v_old.advances_deducted, 0);
  else
    v_delta_adv := v_adv_ded;
  end if;

  if p_advance_id is not null and v_delta_adv <> 0 then
    select * into v_adv from public.salary_advances where id = p_advance_id for update;
    if not found or v_adv.user_id <> p_user_id then raise exception 'ADVANCE_NOT_FOUND'; end if;
    if v_adv.recovered_amount + v_delta_adv < 0 or v_adv.recovered_amount + v_delta_adv > v_adv.amount then
      raise exception 'ADVANCE_DEDUCTION_OUT_OF_RANGE';
    end if;
    update public.salary_advances set
      recovered_amount = round(recovered_amount + v_delta_adv, 2),
      status = case when round(recovered_amount + v_delta_adv, 2) >= amount then 'recovered' else 'open' end
    where id = p_advance_id;
  end if;

  if p_id is not null then
    update public.salary_records set
      basic_pay = greatest(0, round(coalesce(p_basic_pay, 0), 2)),
      allowances = greatest(0, round(coalesce(p_allowances, 0), 2)),
      overtime_pay = greatest(0, round(coalesce(p_overtime_pay, 0), 2)),
      overtime_note = left(coalesce(trim(p_overtime_note), ''), 160),
      deductions = greatest(0, round(coalesce(p_deductions, 0), 2)),
      advances_deducted = v_adv_ded,
      advance_id = p_advance_id,
      net_pay = v_net,
      payment_status = p_payment_status,
      payment_method = p_payment_method,
      payment_date = case when p_payment_status = 'paid' then coalesce(p_payment_date, public.qatar_today()) else p_payment_date end,
      notes = left(coalesce(trim(p_notes), ''), 400),
      updated_at = now()
    where id = p_id
    returning id into v_id;

    perform public.write_hr_audit('salary', v_id, p_user_id, 'salary_updated',
      jsonb_build_object('basic_pay', v_old.basic_pay, 'allowances', v_old.allowances, 'overtime_pay', v_old.overtime_pay, 'deductions', v_old.deductions, 'advances_deducted', v_old.advances_deducted, 'net_pay', v_old.net_pay, 'status', v_old.payment_status),
      jsonb_build_object('basic_pay', p_basic_pay, 'allowances', p_allowances, 'overtime_pay', p_overtime_pay, 'deductions', p_deductions, 'advances_deducted', v_adv_ded, 'net_pay', v_net, 'status', p_payment_status),
      p_notes);
  else
    insert into public.salary_records (
      user_id, pay_period, basic_pay, allowances, overtime_pay, overtime_note,
      deductions, advances_deducted, advance_id, net_pay, payment_status, payment_method, payment_date, notes, created_by
    ) values (
      p_user_id, p_pay_period,
      greatest(0, round(coalesce(p_basic_pay, 0), 2)),
      greatest(0, round(coalesce(p_allowances, 0), 2)),
      greatest(0, round(coalesce(p_overtime_pay, 0), 2)),
      left(coalesce(trim(p_overtime_note), ''), 160),
      greatest(0, round(coalesce(p_deductions, 0), 2)),
      v_adv_ded, p_advance_id, v_net, p_payment_status, p_payment_method,
      case when p_payment_status = 'paid' then coalesce(p_payment_date, public.qatar_today()) else p_payment_date end,
      left(coalesce(trim(p_notes), ''), 400), auth.uid()
    ) returning id into v_id;

    perform public.write_hr_audit('salary', v_id, p_user_id, 'salary_created', null,
      jsonb_build_object('pay_period', p_pay_period, 'net_pay', v_net, 'status', p_payment_status), p_notes);
  end if;

  return jsonb_build_object('id', v_id, 'net_pay', v_net, 'payment_status', p_payment_status);
end;
$$;

-- Tighten cancel_production_order: production_staff may NOT cancel production orders (owner & manager only)
create or replace function public.cancel_production_order(
  p_order_id uuid,
  p_reason text,
  p_return_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ord public.production_orders%rowtype;
  v_ret record;
  v_mat public.materials%rowtype;
  v_used_net numeric(12,3);
  v_orig_avg numeric(12,4);
  v_new_qty numeric(12,3);
  v_log_id uuid;
  v_cancelled_qty integer := 0;
begin
  perform public.assert_manager_or_owner();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;

  select * into v_ord from public.production_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_ord.status in ('completed','cancelled') then raise exception 'ORDER_FINALIZED'; end if;

  update public.production_order_lines
  set cancelled_qty = planned_qty - completed_qty
  where order_id = p_order_id;

  select coalesce(sum(cancelled_qty), 0) into v_cancelled_qty
  from public.production_order_lines where order_id = p_order_id;

  if jsonb_typeof(p_return_items) = 'array' then
    for v_ret in
      select (x->>'material_id')::uuid as material_id, round((x->>'qty')::numeric, 3) as qty
      from jsonb_array_elements(p_return_items) x
      where round((x->>'qty')::numeric, 3) > 0
      order by (x->>'material_id')::uuid
    loop
      select coalesce(sum(case when log_type = 'use' then qty when log_type = 'return' then -qty else 0 end), 0)
      into v_used_net
      from public.production_material_logs
      where order_id = p_order_id and material_id = v_ret.material_id;

      if v_ret.qty > v_used_net then
        raise exception 'RETURN_EXCEEDS_UNUSED_MATERIAL:Max returnable is %', v_used_net;
      end if;

      select case when sum(ml.qty) > 0 then round(sum(mc.total_cost_snapshot) / sum(ml.qty), 4) else 0 end
      into v_orig_avg
      from public.production_material_logs ml
      join public.production_material_log_costs mc on mc.log_id = ml.id
      where ml.order_id = p_order_id and ml.material_id = v_ret.material_id and ml.log_type = 'use';

      select * into v_mat from public.materials where id = v_ret.material_id for update;
      v_new_qty := round(v_mat.stock_qty + v_ret.qty, 3);
      update public.materials set stock_qty = v_new_qty, updated_at = now() where id = v_ret.material_id;

      insert into public.production_material_logs (
        idempotency_key, order_id, material_id, log_type, qty, note, created_by
      ) values (
        gen_random_uuid(), p_order_id, v_ret.material_id, 'return', v_ret.qty,
        'Returned on cancel: ' || left(trim(p_reason), 240), auth.uid()
      ) returning id into v_log_id;

      insert into public.production_material_log_costs (log_id, unit_cost_snapshot, total_cost_snapshot)
      values (v_log_id, coalesce(v_orig_avg, 0), -round(v_ret.qty * coalesce(v_orig_avg, 0), 2));

      insert into public.material_stock_movements (
        material_id, movement_type, qty_delta, stock_after, ref_type, ref_id, reason, created_by
      ) values (
        v_ret.material_id, 'prod_return', v_ret.qty, v_new_qty, 'production_order', p_order_id,
        'Returned from cancelled ' || v_ord.order_no, auth.uid()
      );
    end loop;
  end if;

  update public.production_orders
  set status = 'cancelled',
      cancel_reason = left(trim(p_reason), 300),
      cancelled_by = auth.uid(),
      cancelled_at = now(),
      updated_at = now()
  where id = p_order_id;

  return jsonb_build_object('order_id', p_order_id, 'order_no', v_ord.order_no, 'status', 'cancelled', 'cancelled_qty', v_cancelled_qty);
end;
$$;

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [6/8] migration_employee_records.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Employee Records, Private Photos & 2FA-Protected QID
-- Non-destructive. Run AFTER taking a database backup and AFTER:
--   schema.sql, migration_physical_shop.sql, migration_crm.sql,
--   migration_purchases_production.sql, migration_employees.sql.
--
-- PRIVACY & SECURITY:
--   - NO bank details, IBAN, account numbers, passport, or visa stored.
--   - QID number, QID expiry date & date of birth live ONLY in the separate
--     public.employee_sensitive table, revoked from direct anon/authenticated
--     access and gated by public.is_owner_mfa() (active owner + JWT aal2).
--   - Full QID is NEVER returned in list/summary RPCs, NEVER written to audit
--     logs (last 4 digits only), and NEVER echoed in duplicate/format errors.
--   - Employee photos live in private bucket 'employee-photos' (max 2 MB,
--     jpeg/png/webp only, no SVG) accessible ONLY to active owner via
--     short-lived signed URLs (60s client TTL).
-- Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Active Owner + Two-Factor Authentication (AAL2) helper
create or replace function public.is_owner_mfa()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_owner()
     and coalesce(auth.jwt()->>'aal', '') = 'aal2';
$$;

revoke execute on function public.is_owner_mfa() from public, anon;
grant execute on function public.is_owner_mfa() to authenticated;

-- 2. Employee Code Sequence (EMP-001, EMP-002, ...)
create sequence if not exists public.employee_code_seq start 1;

create or replace function public.next_employee_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num bigint;
  v_code text;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  loop
    v_num := nextval('public.employee_code_seq');
    v_code := 'EMP-' || lpad(v_num::text, greatest(3, length(v_num::text)), '0');
    exit when not exists (select 1 from public.employees where employee_code = v_code);
  end loop;

  return v_code;
end;
$$;

revoke execute on function public.next_employee_code() from public, anon;
grant execute on function public.next_employee_code() to authenticated;

-- 3. General Employee Roster (Owner-only; NO QID, DOB, expiry, or bank fields)
-- Nullable user_id links optionally to auth.users / staff_profiles so staff
-- without console logins (e.g. tailors, helpers) can also be recorded.
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check (employee_code ~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'),
  user_id uuid unique references auth.users(id) on delete set null,
  full_name_en text not null check (length(trim(full_name_en)) > 0 and length(full_name_en) <= 120),
  full_name_ar text not null default '' check (length(full_name_ar) <= 120),
  photo_path text check (
    photo_path is null or (
      length(photo_path) <= 200
      and photo_path ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
    )
  ),
  mobile text not null default '' check (length(mobile) <= 30),
  nationality text not null default '' check (length(nationality) <= 60),
  gender text not null default '' check (gender in ('', 'female', 'male')),
  job_title text not null default '' check (length(job_title) <= 80),
  role text not null default 'none' check (role in ('owner', 'manager', 'cashier', 'production_staff', 'none')),
  joining_date date not null default public.qatar_today(),
  status text not null default 'active' check (status in ('active', 'left')),
  left_date date,
  left_reason text not null default '' check (length(left_reason) <= 300),
  emergency_contact_name text not null default '' check (length(emergency_contact_name) <= 100),
  emergency_contact_phone text not null default '' check (length(emergency_contact_phone) <= 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employees_left_date_check check (
    (status = 'active' and left_date is null)
    or (status = 'left' and left_date is not null)
  )
);

create index if not exists idx_employees_status on public.employees(status, full_name_en);
create index if not exists idx_employees_role on public.employees(role);

-- 4. Strictly Isolated Sensitive Identity Table (Owner + AAL2 2FA ONLY)
-- Direct table access is revoked even from authenticated users so EVERY read,
-- reveal, and edit MUST flow through audited SECURITY DEFINER RPCs.
create table if not exists public.employee_sensitive (
  employee_id uuid primary key references public.employees(id) on delete restrict,
  qid_number text unique check (qid_number is null or qid_number ~ '^\d{11}$'),
  qid_last4 text generated always as (
    case when qid_number is null then null else right(qid_number, 4) end
  ) stored,
  qid_expiry_date date,
  date_of_birth date,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint employee_sensitive_dob_check check (
    date_of_birth is null or date_of_birth >= date '1920-01-01'
  )
);

create index if not exists idx_employee_sensitive_expiry on public.employee_sensitive(qid_expiry_date);

-- 5. Immutable Sensitive Field Audit Log (NEVER stores full 11-digit QID)
create table if not exists public.employee_sensitive_audit_log (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid references public.employees(id) on delete restrict,
  employee_code text not null default '' check (length(employee_code) <= 24),
  employee_name text not null default '' check (length(employee_name) <= 120),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'qid_revealed',
    'sensitive_summary_viewed',
    'sensitive_created',
    'sensitive_updated',
    'sensitive_cleared'
  )),
  changed_fields text[] not null default '{}',
  qid_last4_before text check (qid_last4_before is null or qid_last4_before ~ '^\d{4}$'),
  qid_last4_after text check (qid_last4_after is null or qid_last4_after ~ '^\d{4}$'),
  old_dates jsonb,
  new_dates jsonb,
  reason text not null default '' check (length(reason) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists idx_emp_sens_audit_created on public.employee_sensitive_audit_log(created_at desc);
create index if not exists idx_emp_sens_audit_emp on public.employee_sensitive_audit_log(employee_id, created_at desc);

-- 6. Enable RLS & Lock Down Direct Access
alter table public.employees enable row level security;
alter table public.employee_sensitive enable row level security;
alter table public.employee_sensitive_audit_log enable row level security;

revoke all on public.employees from public, anon, authenticated;
grant select on public.employees to authenticated;

drop policy if exists "owner reads employees" on public.employees;
create policy "owner reads employees" on public.employees
  for select using (public.is_owner());

-- ZERO direct table privileges on sensitive PII & its audit log (RPCs only)
revoke all on public.employee_sensitive from public, anon, authenticated;
revoke all on public.employee_sensitive_audit_log from public, anon, authenticated;

drop policy if exists "owner mfa employee sensitive" on public.employee_sensitive;
create policy "owner mfa employee sensitive" on public.employee_sensitive
  for all using (public.is_owner_mfa()) with check (public.is_owner_mfa());

drop policy if exists "owner mfa reads sensitive audit" on public.employee_sensitive_audit_log;
create policy "owner mfa reads sensitive audit" on public.employee_sensitive_audit_log
  for select using (public.is_owner_mfa());

-- 7. Private Photo Storage Bucket (Owner-only; 2 MB max; NO SVG)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employee-photos', 'employee-photos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "owner reads employee photos" on storage.objects;
create policy "owner reads employee photos" on storage.objects
  for select using (bucket_id = 'employee-photos' and public.is_owner());

drop policy if exists "owner uploads employee photos" on storage.objects;
create policy "owner uploads employee photos" on storage.objects
  for insert with check (
    bucket_id = 'employee-photos'
    and public.is_owner()
    and name ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "owner updates employee photos" on storage.objects;
create policy "owner updates employee photos" on storage.objects
  for update using (bucket_id = 'employee-photos' and public.is_owner())
  with check (
    bucket_id = 'employee-photos'
    and public.is_owner()
    and name ~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
  );

drop policy if exists "owner deletes employee photos" on storage.objects;
create policy "owner deletes employee photos" on storage.objects
  for delete using (bucket_id = 'employee-photos' and public.is_owner());

-- 8. Internal Expiry Tier Helper (computed in Asia/Qatar)
create or replace function public._qid_expiry_tier(p_expiry date, p_status text)
returns text
language sql
stable
as $$
  select case
    when p_status <> 'active' then 'inactive'
    when p_expiry is null then 'missing'
    when p_expiry < public.qatar_today() then 'expired'
    when (p_expiry - public.qatar_today()) <= 30 then 'due_30'
    when (p_expiry - public.qatar_today()) <= 60 then 'due_60'
    else 'ok'
  end;
$$;

revoke execute on function public._qid_expiry_tier(date, text) from public, anon, authenticated;

-- 9. General Employee RPCs (Owner-only; never touch employee_sensitive)
create or replace function public.save_employee_record(
  p_id uuid default null,
  p_employee_code text default '',
  p_user_id uuid default null,
  p_full_name_en text default '',
  p_full_name_ar text default '',
  p_mobile text default '',
  p_nationality text default '',
  p_gender text default '',
  p_job_title text default '',
  p_role text default 'none',
  p_joining_date date default null,
  p_emergency_contact_name text default '',
  p_emergency_contact_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_name_en text;
  v_role text;
  v_gender text;
  v_join date;
  v_row public.employees%rowtype;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  v_name_en := left(trim(coalesce(p_full_name_en, '')), 120);
  if v_name_en = '' then
    raise exception 'NAME_REQUIRED';
  end if;

  v_role := coalesce(nullif(trim(p_role), ''), 'none');
  if v_role not in ('owner', 'manager', 'cashier', 'production_staff', 'none') then
    raise exception 'INVALID_ROLE';
  end if;

  v_gender := lower(trim(coalesce(p_gender, '')));
  if v_gender not in ('', 'female', 'male') then
    raise exception 'INVALID_GENDER';
  end if;

  v_join := coalesce(p_joining_date, public.qatar_today());

  v_code := upper(trim(coalesce(p_employee_code, '')));
  if v_code = '' then
    if p_id is not null then
      select employee_code into v_code from public.employees where id = p_id;
    else
      v_code := public.next_employee_code();
    end if;
  end if;

  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$' then
    raise exception 'INVALID_EMPLOYEE_CODE';
  end if;

  begin
    if p_id is not null then
      update public.employees
      set employee_code = v_code,
          user_id = p_user_id,
          full_name_en = v_name_en,
          full_name_ar = left(trim(coalesce(p_full_name_ar, '')), 120),
          mobile = left(trim(coalesce(p_mobile, '')), 30),
          nationality = left(trim(coalesce(p_nationality, '')), 60),
          gender = v_gender,
          job_title = left(trim(coalesce(p_job_title, '')), 80),
          role = v_role,
          joining_date = v_join,
          emergency_contact_name = left(trim(coalesce(p_emergency_contact_name, '')), 100),
          emergency_contact_phone = left(trim(coalesce(p_emergency_contact_phone, '')), 30),
          updated_at = now()
      where id = p_id
      returning * into v_row;

      if not found then
        raise exception 'EMPLOYEE_NOT_FOUND';
      end if;
    else
      insert into public.employees (
        employee_code, user_id, full_name_en, full_name_ar, mobile, nationality,
        gender, job_title, role, joining_date, status,
        emergency_contact_name, emergency_contact_phone, created_by
      ) values (
        v_code, p_user_id, v_name_en,
        left(trim(coalesce(p_full_name_ar, '')), 120),
        left(trim(coalesce(p_mobile, '')), 30),
        left(trim(coalesce(p_nationality, '')), 60),
        v_gender,
        left(trim(coalesce(p_job_title, '')), 80),
        v_role, v_join, 'active',
        left(trim(coalesce(p_emergency_contact_name, '')), 100),
        left(trim(coalesce(p_emergency_contact_phone, '')), 30),
        auth.uid()
      )
      returning * into v_row;
    end if;
  exception when unique_violation then
    if sqlerrm ilike '%employee_code%' then
      raise exception 'DUPLICATE_EMPLOYEE_CODE';
    elsif sqlerrm ilike '%user_id%' then
      raise exception 'AUTH_USER_ALREADY_LINKED';
    else
      raise exception 'DUPLICATE_VALUE';
    end if;
  end;

  return to_jsonb(v_row);
end;
$$;

revoke execute on function public.save_employee_record(uuid, text, uuid, text, text, text, text, text, text, text, date, text, text) from public, anon;
grant execute on function public.save_employee_record(uuid, text, uuid, text, text, text, text, text, text, text, date, text, text) to authenticated;

create or replace function public.set_employee_photo_path(
  p_employee_id uuid,
  p_photo_path text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_path text;
  v_clean text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_expected_prefix text := 'employees/' || p_employee_id::text || '/';
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_clean is not null then
    if left(v_clean, length(v_expected_prefix)) <> v_expected_prefix
       or v_clean !~ '^employees/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$' then
      raise exception 'INVALID_PHOTO_PATH';
    end if;
  end if;

  select photo_path into v_old_path
  from public.employees
  where id = p_employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  update public.employees
  set photo_path = v_clean,
      updated_at = now()
  where id = p_employee_id;

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'photo_path', v_clean,
    'previous_photo_path', v_old_path
  );
end;
$$;

revoke execute on function public.set_employee_photo_path(uuid, text) from public, anon;
grant execute on function public.set_employee_photo_path(uuid, text) to authenticated;

create or replace function public.deactivate_employee(
  p_employee_id uuid,
  p_left_date date default null,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp public.employees%rowtype;
  v_left date := coalesce(p_left_date, public.qatar_today());
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_login_disabled boolean := false;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_reason = '' then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id for update;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  if v_emp.user_id is not null and v_emp.user_id = auth.uid() then
    raise exception 'CANNOT_DEACTIVATE_SELF';
  end if;

  update public.employees
  set status = 'left',
      left_date = v_left,
      left_reason = v_reason,
      updated_at = now()
  where id = p_employee_id;

  -- Immediately revoke linked console login (triggers existing hr_audit_log entry)
  if v_emp.user_id is not null then
    update public.staff_profiles
    set active = false,
        terminated_at = v_left,
        termination_reason = v_reason,
        updated_at = now()
    where user_id = v_emp.user_id and active = true;
    v_login_disabled := found;
  end if;

  return jsonb_build_object(
    'employee_id', p_employee_id,
    'status', 'left',
    'left_date', v_left,
    'login_disabled', v_login_disabled
  );
end;
$$;

revoke execute on function public.deactivate_employee(uuid, date, text) from public, anon;
grant execute on function public.deactivate_employee(uuid, date, text) to authenticated;

-- 10. Protected Sensitive Identity RPCs (Owner + AAL2 2FA ONLY)

-- Masked summaries for the directory (NEVER returns full qid_number)
create or replace function public.get_employee_sensitive_summaries()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id', e.id,
    'has_qid', (s.qid_number is not null),
    'qid_last4', s.qid_last4,
    'qid_expiry_date', s.qid_expiry_date,
    'date_of_birth', s.date_of_birth,
    'days_until_expiry', case when s.qid_expiry_date is null then null else (s.qid_expiry_date - v_today) end,
    'expiry_tier', public._qid_expiry_tier(s.qid_expiry_date, e.status),
    'updated_at', s.updated_at
  )), '[]'::jsonb)
  into v_res
  from public.employees e
  left join public.employee_sensitive s on s.employee_id = e.id;

  return v_res;
end;
$$;

revoke execute on function public.get_employee_sensitive_summaries() from public, anon;
grant execute on function public.get_employee_sensitive_summaries() to authenticated;

-- Logged detail view when opening a single employee's Protected Identity section
create or replace function public.get_employee_sensitive_detail(
  p_employee_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.qatar_today();
  v_emp public.employees%rowtype;
  v_sens public.employee_sensitive%rowtype;
  v_has_row boolean := false;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  select * into v_sens from public.employee_sensitive where employee_id = p_employee_id;
  v_has_row := found;

  insert into public.employee_sensitive_audit_log (
    employee_id, employee_code, employee_name, actor_user_id, action,
    changed_fields, qid_last4_after
  ) values (
    v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), 'sensitive_summary_viewed',
    array['date_of_birth', 'qid_expiry_date', 'qid_last4'],
    case when v_has_row then v_sens.qid_last4 else null end
  );

  return jsonb_build_object(
    'employee_id', v_emp.id,
    'has_qid', (v_has_row and v_sens.qid_number is not null),
    'qid_last4', case when v_has_row then v_sens.qid_last4 else null end,
    'qid_expiry_date', case when v_has_row then v_sens.qid_expiry_date else null end,
    'date_of_birth', case when v_has_row then v_sens.date_of_birth else null end,
    'days_until_expiry', case when v_has_row and v_sens.qid_expiry_date is not null then (v_sens.qid_expiry_date - v_today) else null end,
    'expiry_tier', public._qid_expiry_tier(case when v_has_row then v_sens.qid_expiry_date else null end, v_emp.status),
    'updated_at', case when v_has_row then v_sens.updated_at else null end
  );
end;
$$;

revoke execute on function public.get_employee_sensitive_detail(uuid) from public, anon;
grant execute on function public.get_employee_sensitive_detail(uuid) to authenticated;

-- 60-day, 30-day & expired QID alerts (Owner + AAL2 ONLY so expiry isn't leaked without 2FA)
create or replace function public.get_qid_expiry_alerts()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id', e.id,
    'employee_code', e.employee_code,
    'full_name_en', e.full_name_en,
    'full_name_ar', e.full_name_ar,
    'qid_last4', s.qid_last4,
    'qid_expiry_date', s.qid_expiry_date,
    'days_until_expiry', (s.qid_expiry_date - v_today),
    'expiry_tier', public._qid_expiry_tier(s.qid_expiry_date, e.status)
  ) order by s.qid_expiry_date asc, e.full_name_en asc), '[]'::jsonb)
  into v_res
  from public.employees e
  join public.employee_sensitive s on s.employee_id = e.id
  where e.status = 'active'
    and s.qid_expiry_date is not null
    and (s.qid_expiry_date - v_today) <= 60;

  return v_res;
end;
$$;

revoke execute on function public.get_qid_expiry_alerts() from public, anon;
grant execute on function public.get_qid_expiry_alerts() to authenticated;

-- Logged Reveal of Full 11-Digit QID (writes immutable audit row BEFORE returning)
create or replace function public.reveal_employee_qid(
  p_employee_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_emp public.employees%rowtype;
  v_sens public.employee_sensitive%rowtype;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  select * into v_sens from public.employee_sensitive where employee_id = p_employee_id;
  if not found or v_sens.qid_number is null then
    raise exception 'QID_NOT_SET';
  end if;

  insert into public.employee_sensitive_audit_log (
    employee_id, employee_code, employee_name, actor_user_id, action,
    changed_fields, qid_last4_after, reason
  ) values (
    v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), 'qid_revealed',
    array['qid_number'], v_sens.qid_last4, left(trim(coalesce(p_reason, '')), 300)
  );

  return jsonb_build_object(
    'employee_id', v_emp.id,
    'qid_number', v_sens.qid_number,
    'qid_last4', v_sens.qid_last4,
    'revealed_at', now()
  );
end;
$$;

revoke execute on function public.reveal_employee_qid(uuid, text) from public, anon;
grant execute on function public.reveal_employee_qid(uuid, text) to authenticated;

-- Save / Update Sensitive Fields (catches unique_violation so QID is NEVER echoed in errors)
create or replace function public.save_employee_sensitive(
  p_employee_id uuid,
  p_qid_number text default null,
  p_update_qid boolean default false,
  p_qid_expiry_date date default null,
  p_date_of_birth date default null,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.qatar_today();
  v_emp public.employees%rowtype;
  v_old public.employee_sensitive%rowtype;
  v_had_old boolean := false;
  v_new_qid text;
  v_old_last4 text := null;
  v_new_last4 text := null;
  v_changed text[] := '{}';
  v_action text;
  v_saved public.employee_sensitive%rowtype;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select * into v_emp from public.employees where id = p_employee_id;
  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  if p_date_of_birth is not null and (p_date_of_birth > v_today or p_date_of_birth < date '1920-01-01') then
    raise exception 'INVALID_DATE_OF_BIRTH';
  end if;

  select * into v_old from public.employee_sensitive where employee_id = p_employee_id for update;
  v_had_old := found;
  if v_had_old then
    v_old_last4 := v_old.qid_last4;
  end if;

  if coalesce(p_update_qid, false) then
    v_new_qid := trim(coalesce(p_qid_number, ''));
    if v_new_qid = '' then
      v_new_qid := null;
    elsif v_new_qid !~ '^\d{11}$' then
      -- Never echo the invalid input value
      raise exception 'INVALID_QID_FORMAT';
    end if;
  else
    v_new_qid := case when v_had_old then v_old.qid_number else null end;
  end if;

  v_new_last4 := case when v_new_qid is null then null else right(v_new_qid, 4) end;

  if (not v_had_old and v_new_qid is not null)
     or (v_had_old and v_new_qid is distinct from v_old.qid_number) then
    v_changed := array_append(v_changed, 'qid_number');
  end if;
  if (not v_had_old and p_qid_expiry_date is not null)
     or (v_had_old and p_qid_expiry_date is distinct from v_old.qid_expiry_date) then
    v_changed := array_append(v_changed, 'qid_expiry_date');
  end if;
  if (not v_had_old and p_date_of_birth is not null)
     or (v_had_old and p_date_of_birth is distinct from v_old.date_of_birth) then
    v_changed := array_append(v_changed, 'date_of_birth');
  end if;

  begin
    insert into public.employee_sensitive (
      employee_id, qid_number, qid_expiry_date, date_of_birth, updated_by, updated_at
    ) values (
      p_employee_id, v_new_qid, p_qid_expiry_date, p_date_of_birth, auth.uid(), now()
    )
    on conflict (employee_id) do update set
      qid_number = excluded.qid_number,
      qid_expiry_date = excluded.qid_expiry_date,
      date_of_birth = excluded.date_of_birth,
      updated_by = auth.uid(),
      updated_at = now()
    returning * into v_saved;
  exception when unique_violation then
    -- Suppress Postgres detail containing the duplicate QID value
    raise exception 'DUPLICATE_QID';
  end;

  if array_length(v_changed, 1) is not null then
    v_action := case
      when not v_had_old then 'sensitive_created'
      when v_new_qid is null and p_qid_expiry_date is null and p_date_of_birth is null then 'sensitive_cleared'
      else 'sensitive_updated'
    end;

    insert into public.employee_sensitive_audit_log (
      employee_id, employee_code, employee_name, actor_user_id, action,
      changed_fields, qid_last4_before, qid_last4_after, old_dates, new_dates, reason
    ) values (
      v_emp.id, v_emp.employee_code, v_emp.full_name_en, auth.uid(), v_action,
      v_changed, v_old_last4, v_new_last4,
      case when v_had_old then jsonb_build_object(
        'date_of_birth', v_old.date_of_birth,
        'qid_expiry_date', v_old.qid_expiry_date
      ) else null end,
      jsonb_build_object(
        'date_of_birth', v_saved.date_of_birth,
        'qid_expiry_date', v_saved.qid_expiry_date
      ),
      left(trim(coalesce(p_reason, '')), 300)
    );
  end if;

  return jsonb_build_object(
    'employee_id', v_saved.employee_id,
    'has_qid', (v_saved.qid_number is not null),
    'qid_last4', v_saved.qid_last4,
    'qid_expiry_date', v_saved.qid_expiry_date,
    'date_of_birth', v_saved.date_of_birth,
    'days_until_expiry', case when v_saved.qid_expiry_date is null then null else (v_saved.qid_expiry_date - v_today) end,
    'expiry_tier', public._qid_expiry_tier(v_saved.qid_expiry_date, v_emp.status),
    'updated_at', v_saved.updated_at
  );
end;
$$;

revoke execute on function public.save_employee_sensitive(uuid, text, boolean, date, date, text) from public, anon;
grant execute on function public.save_employee_sensitive(uuid, text, boolean, date, date, text) to authenticated;

-- Sensitive Audit Log Reader (Owner + AAL2 ONLY; masked QID last 4 digits only)
create or replace function public.list_employee_sensitive_audit(
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_lim integer := greatest(1, least(500, coalesce(p_limit, 200)));
  v_res jsonb;
begin
  if not public.is_owner_mfa() then
    raise exception 'OWNER_MFA_REQUIRED';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_res
  from (
    select
      l.id,
      l.employee_id,
      l.employee_code,
      l.employee_name,
      l.actor_user_id,
      coalesce(sp.display_name, 'Owner') as actor_name,
      l.action,
      l.changed_fields,
      l.qid_last4_before,
      l.qid_last4_after,
      l.old_dates,
      l.new_dates,
      l.reason,
      l.created_at
    from public.employee_sensitive_audit_log l
    left join public.staff_profiles sp on sp.user_id = l.actor_user_id
    order by l.created_at desc
    limit v_lim
  ) t;

  return v_res;
end;
$$;

revoke execute on function public.list_employee_sensitive_audit(integer) from public, anon;
grant execute on function public.list_employee_sensitive_audit(integer) to authenticated;

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [7/8] migration_storefront_multipage.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Multi-Page Next.js Storefront Metadata Migration
-- Non-destructive & idempotent. Run AFTER backup and AFTER:
--   schema.sql, migration_ready_made.sql (or fresh schema.sql).
--
-- Purpose:
--   Adds clean URL slugs and optional bilingual product copy to public.products
--   WITHOUT changing or requiring any edits to the existing admin app:
--   - A BEFORE INSERT/UPDATE trigger automatically generates a unique slug
--     whenever a dress is inserted without one (e.g. from the existing admin UI).
--   - Existing products are backfilled safely.
--   - Zero impact on stock, orders, employees, QID, or RLS policies.
-- ==========================================================================

begin;

alter table public.products
  add column if not exists slug text,
  add column if not exists name_ar text not null default '',
  add column if not exists description_en text not null default '',
  add column if not exists description_ar text not null default '';

-- URL-safe ASCII slug generator with deterministic UUID suffix fallback
create or replace function public._slugify_product(p_name text, p_id uuid)
returns text
language plpgsql
immutable
as $$
declare
  v_base text;
  v_suffix text;
begin
  v_base := lower(coalesce(p_name, ''));
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from v_base);
  v_suffix := left(replace(coalesce(p_id::text, '00000000'), '-', ''), 8);
  if v_base = '' then
    return 'dress-' || v_suffix;
  end if;
  return left(v_base, 64) || '-' || v_suffix;
end;
$$;

-- Trigger ensures every product added from the existing admin app gets a unique slug
create or replace function public.trg_set_product_slug()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_candidate text;
  v_n integer := 0;
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;

  if new.slug is null or trim(new.slug) = '' then
    v_candidate := public._slugify_product(new.name, new.id);
    while exists (
      select 1 from public.products
      where slug = v_candidate and id is distinct from new.id
    ) loop
      v_n := v_n + 1;
      v_candidate := left(public._slugify_product(new.name, new.id), 72) || '-' || v_n::text;
    end loop;
    new.slug := v_candidate;
  else
    new.slug := trim(both '-' from regexp_replace(lower(trim(new.slug)), '[^a-z0-9-]+', '-', 'g'));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_products_slug on public.products;
create trigger trg_products_slug
before insert or update of slug on public.products
for each row execute function public.trg_set_product_slug();

-- Backfill any existing products missing a slug
update public.products
set slug = public._slugify_product(name, id)
where slug is null or trim(slug) = '';

create unique index if not exists idx_products_slug_unique
  on public.products (slug)
  where slug is not null;

-- Keep public SELECT policy aligned (only active products visible)
drop policy if exists "public reads shown" on public.products;
create policy "public reads shown" on public.products
  for select using (active = true);

commit;

-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- [8/8] migration_dashboard.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ==========================================================================
-- Thobe Al-Meeza — Owner-Only Live Dashboard Summary RPC (Non-Destructive)
-- Safe to run AFTER schema.sql, migration_physical_shop.sql, migration_crm.sql,
-- migration_purchases_production.sql, and migration_employees.sql.
-- Strict DB rule: OWNER_ONLY — Cashiers, Managers & Production Staff cannot
-- call this RPC or read stock cost values, supplier spend, profit, or salaries.
-- Currency: QAR (numeric(12,2)). NO TAX. Timezone: Asia/Qatar.
-- ==========================================================================

begin;

create or replace function public.get_dashboard_summary(
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_month_start date := date_trunc('month', v_today::timestamp)::date;
  v_from date := coalesce(p_from, v_today - 29);
  v_to date := coalesce(p_to, v_today);
  v_sales_today numeric(12,2);
  v_bills_today integer;
  v_sales_month numeric(12,2);
  v_bills_month integer;
  v_sales_range numeric(12,2);
  v_bills_range integer;
  v_stock_cost numeric(12,2);
  v_stock_retail numeric(12,2);
  v_stock_units integer;
  v_mat_value numeric(12,2);
  v_mat_count integer;
  v_sup_active integer;
  v_sup_purchased numeric(12,2);
  v_sup_paid numeric(12,2);
  v_sup_owed numeric(12,2);
  v_prod_in_progress integer;
  v_prod_rem_units integer;
  v_prod_status jsonb;
  v_stock_by_cat jsonb;
  v_sales_series jsonb;
  v_low_stock jsonb;
  v_best_sellers jsonb;
  v_recent jsonb;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_from > v_to then
    v_from := v_to;
  end if;

  -- Today net sales (no tax; excludes cancelled; subtracts refunds)
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date = v_today and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date = v_today), 0), 2)),
    coalesce((select count(*) from public.sales where business_date = v_today and status <> 'cancelled'), 0)
  into v_sales_today, v_bills_today;

  -- This month net sales
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date >= v_month_start and business_date <= v_today and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date >= v_month_start and business_date <= v_today), 0), 2)),
    coalesce((select count(*) from public.sales where business_date >= v_month_start and business_date <= v_today and status <> 'cancelled'), 0)
  into v_sales_month, v_bills_month;

  -- Range net sales
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date >= v_from and business_date <= v_to and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date >= v_from and business_date <= v_to), 0), 2)),
    coalesce((select count(*) from public.sales where business_date >= v_from and business_date <= v_to and status <> 'cancelled'), 0)
  into v_sales_range, v_bills_range;

  -- Dress stock value (cost & retail)
  select
    round(coalesce(sum(pv.stock_qty * coalesce(vc.cost_price, 0)), 0), 2),
    round(coalesce(sum(pv.stock_qty * coalesce(p.price, 0)), 0), 2),
    coalesce(sum(pv.stock_qty), 0)
  into v_stock_cost, v_stock_retail, v_stock_units
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  left join public.variant_costs vc on vc.variant_id = pv.id
  where pv.active = true;

  -- Raw materials value
  select
    round(coalesce(sum(m.stock_qty * coalesce(mc.avg_unit_cost, 0)), 0), 2),
    count(*)
  into v_mat_value, v_mat_count
  from public.materials m
  left join public.material_costs mc on mc.material_id = m.id
  where m.active = true;

  -- Supplier balances
  select count(*) into v_sup_active from public.suppliers where active = true;
  select coalesce(sum(total), 0) into v_sup_purchased from public.purchases where status <> 'cancelled';
  select coalesce(sum(amount), 0) into v_sup_paid from public.supplier_payments;
  v_sup_owed := greatest(0, round(v_sup_purchased - v_sup_paid, 2));

  -- Stock by category & size
  select coalesce(jsonb_agg(row_to_json(t) order by t.units desc, t.category asc), '[]'::jsonb)
  into v_stock_by_cat
  from (
    select
      coalesce(nullif(trim(p.category), ''), 'Uncategorized') as category,
      sum(pv.stock_qty)::integer as units,
      round(sum(pv.stock_qty * coalesce(vc.cost_price, 0)), 2) as cost_value,
      round(sum(pv.stock_qty * coalesce(p.price, 0)), 2) as retail_value,
      (
        select coalesce(string_agg(s.size || ': ' || s.qty::text, ' · ' order by s.size), '')
        from (
          select pv2.size, sum(pv2.stock_qty)::integer as qty
          from public.product_variants pv2
          join public.products p2 on p2.id = pv2.product_id
          where pv2.active = true
            and coalesce(nullif(trim(p2.category), ''), 'Uncategorized') = coalesce(nullif(trim(p.category), ''), 'Uncategorized')
          group by pv2.size
        ) s
      ) as sizes_summary
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    left join public.variant_costs vc on vc.variant_id = pv.id
    where pv.active = true
    group by coalesce(nullif(trim(p.category), ''), 'Uncategorized')
  ) t;

  -- Daily sales series across selected range (caps span to 92 days for clean chart)
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', d::date,
    'net_sales', greatest(0, round(coalesce(s.gross, 0) - coalesce(r.refunds, 0), 2)),
    'bills', coalesce(s.cnt, 0)
  ) order by d), '[]'::jsonb)
  into v_sales_series
  from generate_series(greatest(v_from, v_to - 91), v_to, interval '1 day') d
  left join (
    select business_date, sum(total) as gross, count(*)::integer as cnt
    from public.sales
    where status <> 'cancelled' and business_date >= greatest(v_from, v_to - 91) and business_date <= v_to
    group by business_date
  ) s on s.business_date = d::date
  left join (
    select business_date, sum(refund_amount) as refunds
    from public.sale_returns
    where business_date >= greatest(v_from, v_to - 91) and business_date <= v_to
    group by business_date
  ) r on r.business_date = d::date;

  -- Production status counts & remaining units
  select
    coalesce(count(*) filter (where status in ('planned','cutting','stitching','finishing')), 0)::integer,
    jsonb_build_object(
      'planned', coalesce(count(*) filter (where status = 'planned'), 0)::integer,
      'cutting', coalesce(count(*) filter (where status = 'cutting'), 0)::integer,
      'stitching', coalesce(count(*) filter (where status = 'stitching'), 0)::integer,
      'finishing', coalesce(count(*) filter (where status = 'finishing'), 0)::integer,
      'completed', coalesce(count(*) filter (where status = 'completed'), 0)::integer
    )
  into v_prod_in_progress, v_prod_status
  from public.production_orders;

  select coalesce(sum(greatest(0, pol.planned_qty - pol.completed_qty - pol.cancelled_qty)), 0)::integer
  into v_prod_rem_units
  from public.production_order_lines pol
  join public.production_orders po on po.id = pol.order_id
  where po.status in ('planned','cutting','stitching','finishing');

  -- Low-stock alerts (materials <= reorder_level + sold-out dress variants)
  select coalesce(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  into v_low_stock
  from (
    select * from (
      select 'material' as kind, m.name, m.unit as meta, m.stock_qty::numeric as qty, m.reorder_level::numeric as alert_level, 'materials' as target
      from public.materials m
      where m.active = true and m.stock_qty <= m.reorder_level
      order by (m.stock_qty - m.reorder_level) asc
      limit 5
    ) m_low
    union all
    select * from (
      select 'dress' as kind, p.name || ' (' || pv.size || ')' as name, pv.sku as meta, pv.stock_qty::numeric as qty, 0::numeric as alert_level, 'inventory' as target
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
      where pv.active = true and p.active = true and pv.stock_qty <= 0
      order by p.name asc
      limit 5
    ) d_low
  ) a;

  -- Best sellers (net of returns) in range
  select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb)
  into v_best_sellers
  from (
    select
      si.product_name_snapshot as name,
      sum(si.qty - si.returned_qty)::integer as units,
      round(sum((si.line_total / si.qty) * (si.qty - si.returned_qty)), 2) as revenue
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.status <> 'cancelled'
      and s.business_date >= v_from and s.business_date <= v_to
      and (si.qty - si.returned_qty) > 0
    group by si.product_name_snapshot
    order by units desc, revenue desc
    limit 5
  ) b;

  -- Recent activity feed (merged top 8 real DB events)
  select coalesce(jsonb_agg(row_to_json(ev)), '[]'::jsonb)
  into v_recent
  from (
    select * from (
      select 'sale' as kind, 'Receipt ' || receipt_no as title, 'QAR ' || to_char(total, 'FM999999990.00') || ' · ' || payment_method as detail, created_at, 'receipts' as target
      from public.sales where status <> 'cancelled'
      union all
      select 'order' as kind, 'Web order · ' || name as title, product || ' (' || coalesce(size, '—') || ') x' || quantity::text as detail, created_at, 'orders' as target
      from public.orders
      union all
      select 'purchase' as kind, 'PO ' || po_no || ' received' as title, 'QAR ' || to_char(total, 'FM999999990.00') as detail, created_at, 'purchases' as target
      from public.purchases where status <> 'cancelled'
      union all
      select 'production' as kind, 'Production batch completed' as title, '+' || total_qty::text || ' dress(es) added to stock' as detail, created_at, 'production' as target
      from public.production_completions
    ) all_ev
    order by created_at desc
    limit 8
  ) ev;

  return jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'today', v_today),
    'sales_today', v_sales_today,
    'bills_today', v_bills_today,
    'sales_month', v_sales_month,
    'bills_month', v_bills_month,
    'sales_range', v_sales_range,
    'bills_range', v_bills_range,
    'stock_cost_value', v_stock_cost,
    'stock_retail_value', v_stock_retail,
    'stock_units', v_stock_units,
    'material_value', v_mat_value,
    'material_count', v_mat_count,
    'suppliers_active', v_sup_active,
    'suppliers_owed', v_sup_owed,
    'production_in_progress', v_prod_in_progress,
    'production_remaining_units', v_prod_rem_units,
    'production_status', v_prod_status,
    'stock_by_category', v_stock_by_cat,
    'sales_series', v_sales_series,
    'low_stock_alerts', v_low_stock,
    'best_sellers', v_best_sellers,
    'recent_activity', v_recent
  );
end;
$$;

revoke execute on function public.get_dashboard_summary(date, date) from public, anon;
grant execute on function public.get_dashboard_summary(date, date) to authenticated;

commit;

