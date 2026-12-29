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
