-- ==========================================================================
-- Thobe Al-Meeza — Two-Level Categories, Subcategories & MOCI-Gated Offers
-- Non-destructive & idempotent. Run AFTER backup and AFTER:
--   schema.sql, migration_physical_shop.sql, migration_crm.sql,
--   migration_purchases_production.sql, migration_employees.sql,
--   migration_employee_records.sql, migration_storefront_multipage.sql,
--   migration_dashboard.sql.
--
-- RULES:
--   - Strictly 2 category levels (Category -> Subcategory).
--   - Cannot delete a category that still has products or subcategories.
--   - Offers support % or fixed QAR, start/end timestamptz (Asia/Qatar),
--     MOCI licence number, banner, and scope (products | category | subcategory).
--   - Cannot schedule or activate an offer without a MOCI licence number.
--   - NO STACKING: if multiple active offers match a product, the single offer
--     producing the LOWEST final price wins.
--   - Website & POS share public.get_product_price() / public_product_pricing.
--   - POS saves original_unit_price, offer snapshot, MOCI licence, and the
--     actual price charged (unit_price) on every bill line item.
-- Currency: QAR (numeric(12,2)). Timezone: Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Two-Level Categories & Subcategories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  name_en text not null check (length(trim(name_en)) > 0 and length(name_en) <= 80),
  name_ar text not null default '' check (length(name_ar) <= 80),
  image_url text not null default '' check (length(image_url) <= 500),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_categories_parent_sort
  on public.categories(parent_id, sort_order asc, name_en asc);
create index if not exists idx_categories_active
  on public.categories(active);

-- Helper: URL-safe category slug
create or replace function public._slugify_cat(p_raw text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(left(trim(both '-' from regexp_replace(lower(trim(coalesce(p_raw, ''))), '[^a-z0-9]+', '-', 'g')), 80), ''),
    'cat-' || substr(md5(coalesce(p_raw, '')), 1, 8)
  );
$$;

-- Enforce max 2 levels & auto-slug on categories
create or replace function public.trg_categories_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_parent_parent uuid;
begin
  if new.slug is null or trim(new.slug) = '' then
    new.slug := public._slugify_cat(new.name_en);
  else
    new.slug := public._slugify_cat(new.slug);
  end if;

  if new.parent_id is not null then
    if tg_op = 'UPDATE' and new.parent_id = new.id then
      raise exception 'INVALID_CATEGORY_PARENT';
    end if;

    select parent_id into v_parent_parent
    from public.categories
    where id = new.parent_id;

    if not found then
      raise exception 'PARENT_CATEGORY_NOT_FOUND';
    end if;

    if v_parent_parent is not null then
      raise exception 'MAX_CATEGORY_DEPTH_EXCEEDED';
    end if;

    if tg_op = 'UPDATE' and exists (
      select 1 from public.categories where parent_id = new.id
    ) then
      raise exception 'MAX_CATEGORY_DEPTH_EXCEEDED';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_categories_guard on public.categories;
create trigger trg_categories_guard
before insert or update on public.categories
for each row execute function public.trg_categories_guard();

-- 2. Extend public.products with category_id & subcategory_id (non-destructive)
alter table public.products
  add column if not exists category_id uuid references public.categories(id) on delete restrict,
  add column if not exists subcategory_id uuid references public.categories(id) on delete restrict;

create index if not exists idx_products_category_id on public.products(category_id);
create index if not exists idx_products_subcategory_id on public.products(subcategory_id);

-- Block deleting any category that still has subcategories or products
create or replace function public.trg_categories_no_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.categories where parent_id = old.id) then
    raise exception 'CATEGORY_HAS_SUBCATEGORIES';
  end if;

  if exists (
    select 1 from public.products
    where category_id = old.id
       or subcategory_id = old.id
       or (category_id is null and old.parent_id is null and lower(trim(category)) = lower(trim(old.name_en)))
  ) then
    raise exception 'CATEGORY_HAS_PRODUCTS';
  end if;

  return old;
end;
$$;

drop trigger if exists trg_categories_no_delete on public.categories;
create trigger trg_categories_no_delete
before delete on public.categories
for each row execute function public.trg_categories_no_delete();

-- Validate category/subcategory pairing & keep legacy products.category text synced
create or replace function public.trg_products_category_sync()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_sub_parent uuid;
  v_cat_name text;
begin
  if new.subcategory_id is not null then
    select parent_id into v_sub_parent
    from public.categories
    where id = new.subcategory_id;

    if not found or v_sub_parent is null then
      raise exception 'INVALID_SUBCATEGORY';
    end if;

    if new.category_id is not null and new.category_id <> v_sub_parent then
      raise exception 'INVALID_SUBCATEGORY_PARENT';
    end if;

    new.category_id := v_sub_parent;
  end if;

  if new.category_id is not null then
    select name_en into v_cat_name from public.categories where id = new.category_id;
    if found and trim(coalesce(v_cat_name, '')) <> '' then
      new.category := v_cat_name;
    end if;
  elsif trim(coalesce(new.category, '')) <> '' then
    select id into new.category_id
    from public.categories
    where parent_id is null
      and (lower(trim(name_en)) = lower(trim(new.category))
           or slug = public._slugify_cat(new.category))
    limit 1;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_products_category_sync on public.products;
create trigger trg_products_category_sync
before insert or update of category_id, subcategory_id, category on public.products
for each row execute function public.trg_products_category_sync();

-- Safe backfill of existing site_content.tabs.items & products.category into public.categories
do $$
declare
  v_item jsonb;
  v_val text;
  v_en text;
  v_ar text;
  v_slug text;
  v_idx integer := 0;
  v_cat text;
begin
  for v_item in
    select elem
    from public.site_content sc,
         jsonb_array_elements(coalesce(sc.data->'items', '[]'::jsonb)) elem
    where sc.key = 'tabs'
  loop
    v_val := trim(coalesce(v_item->>'value', ''));
    v_en := trim(coalesce(nullif(v_item->>'label_en', ''), v_val));
    v_ar := trim(coalesce(v_item->>'label_ar', ''));
    if v_en = '' then continue; end if;
    v_idx := v_idx + 10;
    v_slug := public._slugify_cat(v_val);
    insert into public.categories (parent_id, slug, name_en, name_ar, sort_order, active)
    values (null, v_slug, left(v_en, 80), left(v_ar, 80), v_idx, true)
    on conflict (slug) do nothing;
  end loop;

  for v_cat in
    select distinct trim(category) from public.products where trim(coalesce(category, '')) <> ''
  loop
    v_idx := v_idx + 10;
    v_slug := public._slugify_cat(v_cat);
    insert into public.categories (parent_id, slug, name_en, name_ar, sort_order, active)
    values (null, v_slug, left(v_cat, 80), '', v_idx, true)
    on conflict (slug) do nothing;
  end loop;

  update public.products p
  set category_id = c.id
  from public.categories c
  where p.category_id is null
    and c.parent_id is null
    and (lower(trim(c.name_en)) = lower(trim(p.category))
         or c.slug = public._slugify_cat(p.category));
end $$;

-- 3. Offers & Offer Products (MOCI Licence Enforced)
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  name_en text not null check (length(trim(name_en)) > 0 and length(name_en) <= 120),
  name_ar text not null default '' check (length(name_ar) <= 120),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value numeric(12,2) not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  moci_licence_no text not null default '' check (length(moci_licence_no) <= 80),
  banner_title_en text not null default '' check (length(banner_title_en) <= 120),
  banner_title_ar text not null default '' check (length(banner_title_ar) <= 120),
  banner_sub_en text not null default '' check (length(banner_sub_en) <= 280),
  banner_sub_ar text not null default '' check (length(banner_sub_ar) <= 280),
  banner_image_url text not null default '' check (length(banner_image_url) <= 500),
  scope_type text not null check (scope_type in ('products', 'category', 'subcategory')),
  scope_category_id uuid references public.categories(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'active', 'ended')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_dates_check check (ends_at > starts_at),
  constraint offers_discount_check check (
    (discount_type = 'percent' and discount_value > 0 and discount_value <= 100)
    or (discount_type = 'fixed' and discount_value > 0)
  ),
  constraint offers_scope_cat_check check (
    (scope_type = 'products' and scope_category_id is null)
    or (scope_type in ('category', 'subcategory') and scope_category_id is not null)
  )
);

create index if not exists idx_offers_status_window on public.offers(status, starts_at, ends_at);
create index if not exists idx_offers_scope_cat on public.offers(scope_category_id);

create table if not exists public.offer_products (
  offer_id uuid not null references public.offers(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  primary key (offer_id, product_id)
);

create index if not exists idx_offer_products_product on public.offer_products(product_id);

-- Enforce MOCI licence number before scheduling or activating an offer
create or replace function public.trg_offers_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_parent uuid;
begin
  new.moci_licence_no := trim(coalesce(new.moci_licence_no, ''));

  if new.status in ('scheduled', 'active') and new.moci_licence_no = '' then
    raise exception 'MOCI_LICENCE_REQUIRED';
  end if;

  if new.ends_at <= new.starts_at then
    raise exception 'INVALID_OFFER_DATES';
  end if;

  if new.scope_type = 'category' then
    select parent_id into v_parent from public.categories where id = new.scope_category_id;
    if not found or v_parent is not null then
      raise exception 'INVALID_SCOPE_CATEGORY';
    end if;
  elsif new.scope_type = 'subcategory' then
    select parent_id into v_parent from public.categories where id = new.scope_category_id;
    if not found or v_parent is null then
      raise exception 'INVALID_SCOPE_SUBCATEGORY';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_offers_guard on public.offers;
create trigger trg_offers_guard
before insert or update on public.offers
for each row execute function public.trg_offers_guard();

-- Block deleting a category referenced by an offer
create or replace function public.trg_categories_no_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.categories where parent_id = old.id) then
    raise exception 'CATEGORY_HAS_SUBCATEGORIES';
  end if;

  if exists (
    select 1 from public.products
    where category_id = old.id
       or subcategory_id = old.id
       or (category_id is null and old.parent_id is null and lower(trim(category)) = lower(trim(old.name_en)))
  ) then
    raise exception 'CATEGORY_HAS_PRODUCTS';
  end if;

  if exists (select 1 from public.offers where scope_category_id = old.id) then
    raise exception 'CATEGORY_HAS_OFFERS';
  end if;

  return old;
end;
$$;

-- 4. Server-Time Offer Status & Non-Stacking Pricing Engine (Single Source of Truth)
create or replace function public.effective_offer_status(
  p_status text,
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns text
language sql
stable
as $$
  select case
    when p_status = 'draft' then 'draft'
    when p_status = 'ended' then 'ended'
    when now() < p_starts_at then 'scheduled'
    when now() > p_ends_at then 'ended'
    else 'active'
  end;
$$;

create or replace function public.calc_offer_price(
  p_base numeric,
  p_type text,
  p_value numeric
)
returns numeric
language sql
immutable
as $$
  select case
    when p_base is null then null
    when p_type = 'percent' then greatest(0, round(p_base * (1 - p_value / 100.0), 2))
    when p_type = 'fixed' then greatest(0, round(p_base - p_value, 2))
    else round(p_base, 2)
  end;
$$;

-- Returns the single lowest-price live offer for a product (NO STACKING)
create or replace function public.get_product_price(p_product_id uuid)
returns table (
  product_id uuid,
  base_price numeric(12,2),
  final_price numeric(12,2),
  discount_amount numeric(12,2),
  has_offer boolean,
  offer_id uuid,
  offer_name_en text,
  offer_name_ar text,
  discount_type text,
  discount_value numeric(12,2),
  offer_ends_at timestamptz,
  moci_licence_no text
)
language sql
stable
security definer
set search_path = public
as $$
  with prod as (
    select p.id, p.price, p.category_id, p.subcategory_id
    from public.products p
    where p.id = p_product_id
  ),
  best_offer as (
    select
      o.id,
      o.name_en,
      o.name_ar,
      o.discount_type,
      o.discount_value,
      o.ends_at,
      o.moci_licence_no,
      public.calc_offer_price(pr.price, o.discount_type, o.discount_value) as cand_price
    from prod pr
    join public.offers o on o.status in ('scheduled', 'active')
      and now() >= o.starts_at
      and now() <= o.ends_at
      and trim(o.moci_licence_no) <> ''
      and (
        (o.scope_type = 'products' and exists (
          select 1 from public.offer_products op
          where op.offer_id = o.id and op.product_id = pr.id
        ))
        or (o.scope_type = 'subcategory' and pr.subcategory_id is not null and o.scope_category_id = pr.subcategory_id)
        or (o.scope_type = 'category' and pr.category_id is not null and o.scope_category_id = pr.category_id)
      )
    where pr.price is not null
    order by cand_price asc, o.ends_at asc, o.created_at desc
    limit 1
  )
  select
    pr.id as product_id,
    round(pr.price, 2) as base_price,
    case
      when bo.id is not null and bo.cand_price < pr.price then round(bo.cand_price, 2)
      else round(pr.price, 2)
    end as final_price,
    case
      when bo.id is not null and bo.cand_price < pr.price then round(pr.price - bo.cand_price, 2)
      else 0.00::numeric(12,2)
    end as discount_amount,
    (bo.id is not null and bo.cand_price < pr.price) as has_offer,
    case when bo.id is not null and bo.cand_price < pr.price then bo.id else null end as offer_id,
    case when bo.id is not null and bo.cand_price < pr.price then bo.name_en else '' end as offer_name_en,
    case when bo.id is not null and bo.cand_price < pr.price then bo.name_ar else '' end as offer_name_ar,
    case when bo.id is not null and bo.cand_price < pr.price then bo.discount_type else '' end as discount_type,
    case when bo.id is not null and bo.cand_price < pr.price then bo.discount_value else null end as discount_value,
    case when bo.id is not null and bo.cand_price < pr.price then bo.ends_at else null end as offer_ends_at,
    case when bo.id is not null and bo.cand_price < pr.price then bo.moci_licence_no else '' end as moci_licence_no
  from prod pr
  left join best_offer bo on true;
$$;

grant execute on function public.get_product_price(uuid) to anon, authenticated;
grant execute on function public.effective_offer_status(text, timestamptz, timestamptz) to anon, authenticated;

-- Public view: live calculated pricing for active products (matches website & POS)
create or replace view public.public_product_pricing as
select
  p.id as product_id,
  gp.base_price,
  gp.final_price,
  gp.discount_amount,
  gp.has_offer,
  gp.offer_id,
  gp.offer_name_en,
  gp.offer_name_ar,
  gp.discount_type,
  gp.discount_value,
  gp.offer_ends_at,
  gp.moci_licence_no
from public.products p
cross join lateral public.get_product_price(p.id) gp
where p.active = true;

grant select on public.public_product_pricing to anon, authenticated;

-- Public view: strictly live active offers (for /offers & home banner)
create or replace view public.public_active_offers as
select
  o.id,
  o.name_en,
  o.name_ar,
  o.discount_type,
  o.discount_value,
  o.starts_at,
  o.ends_at,
  o.moci_licence_no,
  o.banner_title_en,
  o.banner_title_ar,
  o.banner_sub_en,
  o.banner_sub_ar,
  o.banner_image_url,
  o.scope_type,
  o.scope_category_id,
  coalesce((
    select array_agg(op.product_id) from public.offer_products op where op.offer_id = o.id
  ), '{}'::uuid[]) as product_ids
from public.offers o
where o.status in ('scheduled', 'active')
  and now() >= o.starts_at
  and now() <= o.ends_at
  and trim(o.moci_licence_no) <> ''
order by o.created_at desc;

grant select on public.public_active_offers to anon, authenticated;

-- 5. RLS Policies & Explicit Grants
alter table public.categories enable row level security;
alter table public.offers enable row level security;
alter table public.offer_products enable row level security;

revoke all on public.categories from public, anon, authenticated;
grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;

revoke all on public.offers from public, anon, authenticated;
grant select on public.offers to anon, authenticated;
grant insert, update, delete on public.offers to authenticated;

revoke all on public.offer_products from public, anon, authenticated;
grant select on public.offer_products to anon, authenticated;
grant insert, update, delete on public.offer_products to authenticated;

drop policy if exists "public reads active categories" on public.categories;
create policy "public reads active categories" on public.categories
  for select using (active = true or public.is_owner());
drop policy if exists "owner manages categories" on public.categories;
create policy "owner manages categories" on public.categories
  for all using (public.is_owner()) with check (public.is_owner());

drop policy if exists "public reads live offers" on public.offers;
create policy "public reads live offers" on public.offers
  for select using (
    public.is_owner()
    or (status in ('scheduled', 'active') and now() >= starts_at and now() <= ends_at and trim(moci_licence_no) <> '')
  );
drop policy if exists "owner manages offers" on public.offers;
create policy "owner manages offers" on public.offers
  for all using (public.is_owner()) with check (public.is_owner());

drop policy if exists "public reads live offer products" on public.offer_products;
create policy "public reads live offer products" on public.offer_products
  for select using (
    public.is_owner()
    or exists (
      select 1 from public.offers o
      where o.id = offer_id
        and o.status in ('scheduled', 'active')
        and now() >= o.starts_at
        and now() <= o.ends_at
        and trim(o.moci_licence_no) <> ''
    )
  );
drop policy if exists "owner manages offer products" on public.offer_products;
create policy "owner manages offer products" on public.offer_products
  for all using (public.is_owner()) with check (public.is_owner());

-- 6. Owner RPCs for Reordering Categories & Atomic Offer Save
create or replace function public.reorder_categories(p_ordered_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_pos integer := 0;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if array_length(p_ordered_ids, 1) is null then
    return;
  end if;

  foreach v_id in array p_ordered_ids loop
    v_pos := v_pos + 10;
    update public.categories
    set sort_order = v_pos, updated_at = now()
    where id = v_id;
  end loop;
end;
$$;

revoke execute on function public.reorder_categories(uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid[]) to authenticated;

create or replace function public.save_offer(
  p_id uuid default null,
  p_name_en text default '',
  p_name_ar text default '',
  p_discount_type text default 'percent',
  p_discount_value numeric default 0,
  p_starts_at timestamptz default now(),
  p_ends_at timestamptz default (now() + interval '7 days'),
  p_moci_licence_no text default '',
  p_banner_title_en text default '',
  p_banner_title_ar text default '',
  p_banner_sub_en text default '',
  p_banner_sub_ar text default '',
  p_banner_image_url text default '',
  p_scope_type text default 'products',
  p_scope_category_id uuid default null,
  p_status text default 'draft',
  p_product_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.offers%rowtype;
  v_pid uuid;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if p_id is not null then
    update public.offers set
      name_en = left(trim(coalesce(p_name_en, '')), 120),
      name_ar = left(trim(coalesce(p_name_ar, '')), 120),
      discount_type = p_discount_type,
      discount_value = round(coalesce(p_discount_value, 0), 2),
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      moci_licence_no = left(trim(coalesce(p_moci_licence_no, '')), 80),
      banner_title_en = left(trim(coalesce(p_banner_title_en, '')), 120),
      banner_title_ar = left(trim(coalesce(p_banner_title_ar, '')), 120),
      banner_sub_en = left(trim(coalesce(p_banner_sub_en, '')), 280),
      banner_sub_ar = left(trim(coalesce(p_banner_sub_ar, '')), 280),
      banner_image_url = left(trim(coalesce(p_banner_image_url, '')), 500),
      scope_type = p_scope_type,
      scope_category_id = case when p_scope_type = 'products' then null else p_scope_category_id end,
      status = p_status,
      updated_at = now()
    where id = p_id
    returning * into v_row;

    if not found then
      raise exception 'OFFER_NOT_FOUND';
    end if;
  else
    insert into public.offers (
      name_en, name_ar, discount_type, discount_value, starts_at, ends_at,
      moci_licence_no, banner_title_en, banner_title_ar, banner_sub_en, banner_sub_ar,
      banner_image_url, scope_type, scope_category_id, status, created_by
    ) values (
      left(trim(coalesce(p_name_en, '')), 120),
      left(trim(coalesce(p_name_ar, '')), 120),
      p_discount_type,
      round(coalesce(p_discount_value, 0), 2),
      p_starts_at, p_ends_at,
      left(trim(coalesce(p_moci_licence_no, '')), 80),
      left(trim(coalesce(p_banner_title_en, '')), 120),
      left(trim(coalesce(p_banner_title_ar, '')), 120),
      left(trim(coalesce(p_banner_sub_en, '')), 280),
      left(trim(coalesce(p_banner_sub_ar, '')), 280),
      left(trim(coalesce(p_banner_image_url, '')), 500),
      p_scope_type,
      case when p_scope_type = 'products' then null else p_scope_category_id end,
      p_status,
      auth.uid()
    ) returning * into v_row;
  end if;

  delete from public.offer_products where offer_id = v_row.id;
  if p_scope_type = 'products' and array_length(p_product_ids, 1) is not null then
    foreach v_pid in array p_product_ids loop
      insert into public.offer_products (offer_id, product_id)
      values (v_row.id, v_pid)
      on conflict do nothing;
    end loop;
  end if;

  return to_jsonb(v_row) || jsonb_build_object(
    'effective_status', public.effective_offer_status(v_row.status, v_row.starts_at, v_row.ends_at)
  );
end;
$$;

revoke execute on function public.save_offer(uuid, text, text, text, numeric, timestamptz, timestamptz, text, text, text, text, text, text, text, uuid, text, uuid[]) from public, anon;
grant execute on function public.save_offer(uuid, text, text, text, numeric, timestamptz, timestamptz, text, text, text, text, text, text, text, uuid, text, uuid[]) to authenticated;

-- 7. Freeze Actual Charged Price & Offer Snapshot on Every Bill (POS)
alter table public.sale_items
  add column if not exists original_unit_price numeric(12,2),
  add column if not exists offer_discount_per_unit numeric(12,2) not null default 0 check (offer_discount_per_unit >= 0),
  add column if not exists offer_id_snapshot uuid,
  add column if not exists offer_name_snapshot text not null default '',
  add column if not exists moci_licence_snapshot text not null default '';

update public.sale_items
set original_unit_price = unit_price
where original_unit_price is null;

-- Update complete_pos_sale to compute live offer price strictly inside PostgreSQL
create or replace function public.complete_pos_sale(
  p_idempotency_key uuid,
  p_items jsonb,
  p_discount_amount numeric default 0,
  p_payment_method text default 'cash',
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
  v_pr record;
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

  -- Lock all requested variants in sorted variant_id order & compute DB offer price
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

    select pv.*, p.name as product_name, p.price as base_price
    into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id and pv.active = true
    for update of pv;

    if not found then
      raise exception 'VARIANT_NOT_FOUND:%', v_item.variant_id;
    end if;

    select * into v_pr from public.get_product_price(v_var.product_id);
    if v_pr.final_price is null then
      raise exception 'PRICE_NOT_SET:%', v_var.product_name;
    end if;

    if v_var.stock_qty < v_item.qty then
      raise exception 'INSUFFICIENT_STOCK:% (%) has only % left', v_var.product_name, v_var.size, v_var.stock_qty;
    end if;

    v_subtotal := v_subtotal + round(v_pr.final_price * v_item.qty, 2);
  end loop;

  if v_discount > v_subtotal then
    raise exception 'DISCOUNT_EXCEEDS_SUBTOTAL';
  end if;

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

  -- Decrement stock, freeze actual charged price + offer snapshot & MOCI licence
  for v_item in
    select (elem->>'variant_id')::uuid as variant_id,
           sum((elem->>'qty')::integer) as qty
    from jsonb_array_elements(p_items) elem
    group by (elem->>'variant_id')::uuid
    order by (elem->>'variant_id')::uuid
  loop
    select pv.*, p.name as product_name
    into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id;

    select * into v_pr from public.get_product_price(v_var.product_id);

    update public.product_variants
    set stock_qty = stock_qty - v_item.qty, updated_at = now()
    where id = v_item.variant_id
    returning stock_qty into v_var.stock_qty;

    v_line_total := round(v_pr.final_price * v_item.qty, 2);

    insert into public.sale_items (
      sale_id, variant_id, product_name_snapshot, size_snapshot, barcode_snapshot,
      unit_price, original_unit_price, offer_discount_per_unit,
      offer_id_snapshot, offer_name_snapshot, moci_licence_snapshot,
      qty, returned_qty, line_total
    ) values (
      v_sale_id, v_var.id, v_var.product_name, v_var.size, v_var.barcode,
      round(v_pr.final_price, 2), round(v_pr.base_price, 2), round(coalesce(v_pr.discount_amount, 0), 2),
      v_pr.offer_id, coalesce(v_pr.offer_name_en, ''), coalesce(v_pr.moci_licence_no, ''),
      v_item.qty, 0, v_line_total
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
      'original_unit_price', round(v_pr.base_price, 2),
      'unit_price', round(v_pr.final_price, 2),
      'offer_discount_per_unit', round(coalesce(v_pr.discount_amount, 0), 2),
      'offer_name', coalesce(v_pr.offer_name_en, ''),
      'moci_licence_no', coalesce(v_pr.moci_licence_no, ''),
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

commit;
