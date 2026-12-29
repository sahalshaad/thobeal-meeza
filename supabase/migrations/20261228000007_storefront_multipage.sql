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
