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
