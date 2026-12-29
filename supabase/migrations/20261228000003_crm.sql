-- ==========================================================================
-- Thobe Al-Meeza — CRM Migration (Customers, Purchase History, Enquiries & Follow-ups)
-- Non-destructive & idempotent. Safe to re-run after backing up Supabase.
-- Strictly Owner-only RLS (Cashier & public anon denied).
-- ==========================================================================

begin;

-- Normalize phone numbers so +974 3134 6654, 0097431346654, and 31346654 merge cleanly
create or replace function public.normalize_phone_qa(p_raw text)
returns text
language sql
immutable
as $$
  select case
    when d = '' then ''
    when d like '00%' then substr(d, 3)
    when length(d) = 8 then '974' || d
    else d
  end
  from (select regexp_replace(coalesce(p_raw, ''), '[^0-9]+', '', 'g') as d) t;
$$;

-- 1. Customers directory (Owner-only)
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0 and length(name) <= 100),
  phone_key text not null unique check (length(phone_key) >= 6 and length(phone_key) <= 20),
  phone_display text not null check (length(phone_display) <= 30),
  preferred_size text not null default '' check (length(preferred_size) <= 20),
  tags text[] not null default array[]::text[],
  notes text not null default '' check (length(notes) <= 600),
  whatsapp_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customers_name on public.customers(lower(name));

-- 2. WhatsApp Enquiries & Follow-ups (Owner-only)
create table if not exists public.customer_enquiries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  contact_name text not null check (length(trim(contact_name)) > 0 and length(contact_name) <= 100),
  phone_key text not null default '' check (length(phone_key) <= 20),
  phone_display text not null default '' check (length(phone_display) <= 30),
  channel text not null default 'whatsapp' check (channel in ('whatsapp','instagram','phone','walk_in')),
  subject text not null check (length(trim(subject)) > 0 and length(subject) <= 160),
  notes text not null default '' check (length(notes) <= 600),
  status text not null default 'new' check (status in ('new','replied','converted','closed')),
  follow_up_date date,
  completed_at timestamptz,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_enquiries_status on public.customer_enquiries(status);
create index if not exists idx_enquiries_followup on public.customer_enquiries(follow_up_date) where follow_up_date is not null;
create index if not exists idx_enquiries_customer on public.customer_enquiries(customer_id);

-- 3. Auto-link helper (upserts customer when a POS sale or website order includes a phone)
create or replace function public.upsert_customer_from_tx(p_name text, p_phone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := public.normalize_phone_qa(p_phone);
  v_name text := left(coalesce(nullif(trim(p_name), ''), 'Walk-in Customer'), 100);
begin
  if length(v_key) < 6 then
    return;
  end if;

  insert into public.customers (name, phone_key, phone_display)
  values (v_name, v_key, left(trim(p_phone), 30))
  on conflict (phone_key) do update set
    name = case
      when public.customers.name in ('', 'Walk-in Customer') and v_name <> 'Walk-in Customer' then v_name
      else public.customers.name
    end,
    updated_at = now();
end;
$$;

create or replace function public.trg_sync_customer_from_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.upsert_customer_from_tx(new.customer_name, new.customer_phone);
  return new;
end;
$$;

drop trigger if exists trg_sale_customer on public.sales;
create trigger trg_sale_customer
after insert on public.sales
for each row execute function public.trg_sync_customer_from_sale();

create or replace function public.trg_sync_customer_from_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.upsert_customer_from_tx(new.name, new.phone);
  return new;
end;
$$;

drop trigger if exists trg_order_customer on public.orders;
create trigger trg_order_customer
after insert on public.orders
for each row execute function public.trg_sync_customer_from_order();

-- Non-destructive backfill from existing orders and sales
do $$
declare
  r record;
begin
  for r in select name, phone from public.orders where coalesce(trim(phone), '') <> '' loop
    perform public.upsert_customer_from_tx(r.name, r.phone);
  end loop;
  for r in select customer_name as name, customer_phone as phone from public.sales where coalesce(trim(customer_phone), '') <> '' loop
    perform public.upsert_customer_from_tx(r.name, r.phone);
  end loop;
end $$;

-- 4. Strict Owner-only RLS (Cashier & anon denied!)
alter table public.customers enable row level security;
alter table public.customer_enquiries enable row level security;

drop policy if exists "owner manages customers" on public.customers;
create policy "owner manages customers" on public.customers
  for all using (public.is_owner()) with check (public.is_owner());

drop policy if exists "owner manages enquiries" on public.customer_enquiries;
create policy "owner manages enquiries" on public.customer_enquiries
  for all using (public.is_owner()) with check (public.is_owner());

commit;
