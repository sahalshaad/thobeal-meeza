-- ==========================================================================
-- Thobe Al-Meeza — Pure-RLS Public Variant Availability Projection
-- Replaces the SECURITY DEFINER view behavior on public.public_variant_status
-- with a trigger-maintained, public-safe projection table so:
--   - public.product_variants stays strictly locked to staff/production
--     (stock_qty, damaged_qty, sku, barcode remain private).
--   - public.public_variant_availability stores ONLY (product_id, size, in_stock).
--   - public.public_variant_status runs WITH (security_invoker = true) and
--     preserves full compatibility with existing storefront callers.
--   - Trigger functions have fixed search_path and revoked direct EXECUTE.
-- Idempotent & non-destructive.
-- ==========================================================================

begin;

-- 1. Public-safe projection table (NO quantities, damaged_qty, sku, barcode, or cost)
create table if not exists public.public_variant_availability (
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null,
  in_stock boolean not null default false,
  primary key (product_id, size)
);

-- 2. Trigger functions to keep projection synced without cross-size contention
create or replace function public.sync_public_variant_availability_from_variant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_active boolean;
begin
  if tg_op = 'DELETE' then
    delete from public.public_variant_availability
    where product_id = old.product_id and size = old.size;
    return old;
  end if;

  if tg_op = 'UPDATE' and (
    old.product_id is distinct from new.product_id
    or old.size is distinct from new.size
  ) then
    delete from public.public_variant_availability
    where product_id = old.product_id and size = old.size;
  end if;

  select p.active into v_product_active
  from public.products p
  where p.id = new.product_id;

  if coalesce(v_product_active, false) and new.active then
    insert into public.public_variant_availability (product_id, size, in_stock)
    values (new.product_id, new.size, (new.stock_qty > 0))
    on conflict (product_id, size) do update
      set in_stock = excluded.in_stock;
  else
    delete from public.public_variant_availability
    where product_id = new.product_id and size = new.size;
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_public_variant_availability_from_variant()
  from public, anon, authenticated;

create or replace function public.sync_public_variant_availability_from_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.active then
    insert into public.public_variant_availability (product_id, size, in_stock)
    select pv.product_id, pv.size, (pv.stock_qty > 0)
    from public.product_variants pv
    where pv.product_id = new.id and pv.active = true
    on conflict (product_id, size) do update
      set in_stock = excluded.in_stock;
  else
    delete from public.public_variant_availability
    where product_id = new.id;
  end if;

  return new;
end;
$$;

revoke execute on function public.sync_public_variant_availability_from_product()
  from public, anon, authenticated;

drop trigger if exists trg_sync_public_variant_availability on public.product_variants;
create trigger trg_sync_public_variant_availability
after insert or update of product_id, size, active, stock_qty or delete on public.product_variants
for each row execute function public.sync_public_variant_availability_from_variant();

drop trigger if exists trg_sync_public_variant_availability_product on public.products;
create trigger trg_sync_public_variant_availability_product
after update of active on public.products
for each row
when (old.active is distinct from new.active)
execute function public.sync_public_variant_availability_from_product();

-- 3. Backfill from current products & variants (idempotent)
delete from public.public_variant_availability pva
where not exists (
  select 1
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  where p.active = true
    and pv.active = true
    and pv.product_id = pva.product_id
    and pv.size = pva.size
);

insert into public.public_variant_availability (product_id, size, in_stock)
select pv.product_id, pv.size, (pv.stock_qty > 0)
from public.product_variants pv
join public.products p on p.id = pv.product_id
where p.active = true and pv.active = true
on conflict (product_id, size) do update
  set in_stock = excluded.in_stock;

-- 4. Pure-RLS access: public SELECT only; writes exclusively via triggers
alter table public.public_variant_availability enable row level security;

revoke all on public.public_variant_availability from public, anon, authenticated;
grant select on public.public_variant_availability to anon, authenticated;

drop policy if exists "public reads variant availability" on public.public_variant_availability;
create policy "public reads variant availability" on public.public_variant_availability
  for select
  to anon, authenticated
  using (true);

-- 5. Recreate compatibility view with security_invoker = true
create or replace view public.public_variant_status
  with (security_invoker = true) as
select
  pva.product_id,
  pva.size,
  pva.in_stock
from public.public_variant_availability pva;

revoke all on public.public_variant_status from public, anon, authenticated;
grant select on public.public_variant_status to anon, authenticated;

commit;
