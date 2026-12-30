-- ==========================================================================
-- Thobe Al-Meeza — Phase 2: Custom Tailoring Design Details & Fabric Options
-- Non-destructive & additive migration.
-- Adds:
--   - Multi-photo gallery, starting price flag, stitching time & ready-piece
--     flag on public.products.
--   - public.public_fabric_options (public-safe fabric showcase; ZERO cost,
--     supplier, or internal stock quantity fields exposed to anon).
-- Currency: QAR (numeric(10,2)).
-- ==========================================================================

begin;

-- 1. Extend public.products with tailoring design metadata (all additive/nullable or defaulted)
alter table public.products
  add column if not exists gallery_urls text[] not null default array[]::text[],
  add column if not exists is_starting_price boolean not null default true,
  add column if not exists stitching_days_min integer,
  add column if not exists stitching_days_max integer,
  add column if not exists stitching_note_en text not null default '',
  add column if not exists stitching_note_ar text not null default '',
  add column if not exists is_ready_piece boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_stitching_days_min_check'
  ) then
    alter table public.products
      add constraint products_stitching_days_min_check
      check (stitching_days_min is null or (stitching_days_min >= 1 and stitching_days_min <= 180));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_stitching_days_max_check'
  ) then
    alter table public.products
      add constraint products_stitching_days_max_check
      check (stitching_days_max is null or (stitching_days_max >= coalesce(stitching_days_min, 1) and stitching_days_max <= 180));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_stitching_note_en_len_check'
  ) then
    alter table public.products
      add constraint products_stitching_note_en_len_check
      check (char_length(stitching_note_en) <= 200);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_stitching_note_ar_len_check'
  ) then
    alter table public.products
      add constraint products_stitching_note_ar_len_check
      check (char_length(stitching_note_ar) <= 200);
  end if;
end $$;

-- 2. Public-safe Fabric Options showcase (strictly NO cost/supplier/internal qty)
create table if not exists public.public_fabric_options (
  id uuid primary key default gen_random_uuid(),
  material_id uuid references public.materials(id) on delete set null,
  name_en text not null check (char_length(btrim(name_en)) between 1 and 100),
  name_ar text not null default '' check (char_length(name_ar) <= 100),
  category text not null default 'silk'
    check (category in ('silk', 'crepe', 'linen', 'chiffon', 'cotton', 'lace', 'embroidered', 'other')),
  color_en text not null default '' check (char_length(color_en) <= 60),
  color_ar text not null default '' check (char_length(color_ar) <= 60),
  description_en text not null default '' check (char_length(description_en) <= 400),
  description_ar text not null default '' check (char_length(description_ar) <= 400),
  price_per_meter_qar numeric(10,2) check (price_per_meter_qar is null or price_per_meter_qar >= 0),
  image_url text not null default '' check (char_length(image_url) <= 500),
  available boolean not null default true,
  sort_order integer not null default 10,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_public_fabric_options_active_sort
  on public.public_fabric_options (sort_order, name_en)
  where active = true;

create index if not exists idx_public_fabric_options_material_id
  on public.public_fabric_options (material_id)
  where material_id is not null;

-- Keep updated_at current
create or replace function public.set_public_fabric_options_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_public_fabric_options_updated_at on public.public_fabric_options;
create trigger trg_public_fabric_options_updated_at
  before update on public.public_fabric_options
  for each row execute function public.set_public_fabric_options_updated_at();

-- Grants & RLS: anon can ONLY read display columns of active fabrics (never material_id)
alter table public.public_fabric_options enable row level security;

revoke all on public.public_fabric_options from public, anon, authenticated;

grant select (
  id, name_en, name_ar, category, color_en, color_ar,
  description_en, description_ar, price_per_meter_qar,
  image_url, available, sort_order, active, created_at, updated_at
) on public.public_fabric_options to anon;

grant select, insert, update, delete on public.public_fabric_options to authenticated;

drop policy if exists "anon reads active fabric options" on public.public_fabric_options;
create policy "anon reads active fabric options" on public.public_fabric_options
  for select to anon
  using (active = true);

drop policy if exists "authenticated reads fabric options" on public.public_fabric_options;
create policy "authenticated reads fabric options" on public.public_fabric_options
  for select to authenticated
  using (active = true or (select public.can_manage_production()));

drop policy if exists "staff inserts fabric options" on public.public_fabric_options;
create policy "staff inserts fabric options" on public.public_fabric_options
  for insert to authenticated
  with check ((select public.can_manage_production()));

drop policy if exists "staff updates fabric options" on public.public_fabric_options;
create policy "staff updates fabric options" on public.public_fabric_options
  for update to authenticated
  using ((select public.can_manage_production()))
  with check ((select public.can_manage_production()));

drop policy if exists "staff deletes fabric options" on public.public_fabric_options;
create policy "staff deletes fabric options" on public.public_fabric_options
  for delete to authenticated
  using ((select public.can_manage_production()));

commit;
