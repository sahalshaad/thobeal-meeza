-- Non-destructive migration for an existing Thobe Al-Meeza Supabase database.
-- Keeps all existing products, orders, admins, and legacy measurement data intact.
-- Safe to run once (and idempotent on re-run).

begin;

-- 1. Products: add available sizes and sold-out flag
alter table public.products
  add column if not exists sizes text[] not null default array['S','M','L','XL'];

alter table public.products
  add column if not exists sold_out boolean not null default false;

-- 2. Orders: add size and quantity (preserving any legacy measurements column as-is)
alter table public.orders
  add column if not exists size text not null default '';

alter table public.orders
  add column if not exists quantity integer not null default 1;

-- Add size & quantity check constraints safely
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_size_check' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_size_check check (length(size) <= 40);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'orders_quantity_check' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_quantity_check check (quantity >= 1 and quantity <= 50);
  end if;
end $$;

-- 3. Orders: migrate any legacy 'stitching' rows to 'confirmed', then update status constraint
update public.orders
  set status = 'confirmed'
  where status = 'stitching';

-- Drop any existing status check constraint regardless of its auto-generated name
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.orders drop constraint %I', c_name);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_check
  check (status in ('new','confirmed','ready','delivered','cancelled'));

-- 4. Keep RLS insert policy aligned with quantity validation
drop policy if exists "public places order" on public.orders;
create policy "public places order" on public.orders for insert
  with check (status = 'new' and quantity >= 1 and quantity <= 50);

commit;
