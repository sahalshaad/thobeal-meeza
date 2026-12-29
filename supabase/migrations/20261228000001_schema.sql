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
