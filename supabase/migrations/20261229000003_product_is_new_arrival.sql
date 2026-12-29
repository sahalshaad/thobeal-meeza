-- ==========================================================================
-- Thobe Al-Meeza — Admin-Controlled "New Arrival" Flag on Products
-- Lets admins toggle which dresses appear on /new-arrivals, Home "New Arrivals",
-- and carry the "New" pill badge. Backfills the latest 8 active dresses so
-- /new-arrivals is immediately populated after deployment.
-- ==========================================================================

begin;

alter table public.products
  add column if not exists is_new_arrival boolean not null default false;

create index if not exists idx_products_new_arrival
  on public.products (is_new_arrival, created_at desc)
  where active = true;

-- Backfill latest 8 active dresses only if none are flagged yet
do $$
begin
  if not exists (select 1 from public.products where is_new_arrival = true) then
    update public.products
    set is_new_arrival = true
    where id in (
      select id from public.products
      where active = true
      order by created_at desc
      limit 8
    );
  end if;
end;
$$;

commit;
