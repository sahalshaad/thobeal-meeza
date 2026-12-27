-- Non-destructive migration adding editable storefront CMS storage (site_content).
-- Keeps all existing admins, products, and orders intact. Safe to re-run.

begin;

create table if not exists public.site_content (
  key text primary key check (key in ('hero','tabs','editorial','collections','offer')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

alter table public.site_content enable row level security;

drop policy if exists "public reads site content" on public.site_content;
create policy "public reads site content" on public.site_content for select using (true);

drop policy if exists "admin site content" on public.site_content;
create policy "admin site content" on public.site_content for all using (is_admin()) with check (is_admin());

commit;
