-- ==========================================================================
-- Thobe Al-Meeza — Online E-Commerce Orders, WhatsApp Auto-Capture & Settings
-- Adds:
--   - public.store_settings        (admin-editable COD fee, free-delivery threshold, pickup hours, promo bar)
--   - public.online_order_counters (daily Qatar-time order number sequence TM-YYYYMMDD-XXXX)
--   - public.online_orders         (guest web/whatsapp/manual orders with Qatar blue-plate address)
--   - public.online_order_items    (structured line items with offer & MOCI snapshots)
--   - public.create_online_order() (atomic server-verified checkout & WhatsApp auto-capture RPC)
--   - public.track_online_order()  (privacy-safe guest order lookup by order number + phone)
-- Idempotent & non-destructive. Keeps existing public.orders intact.
-- ==========================================================================

begin;

-- 1. Admin-editable storefront & fulfillment settings (singleton row id = 1)
create table if not exists public.store_settings (
  id smallint primary key default 1 check (id = 1),
  cod_enabled boolean not null default true,
  pickup_enabled boolean not null default true,
  cod_fee_qar numeric(10,2) not null default 25.00 check (cod_fee_qar >= 0),
  free_delivery_min_qar numeric(10,2) check (free_delivery_min_qar is null or free_delivery_min_qar >= 0),
  pickup_hours_en text not null default 'Sat–Thu, 10:00 AM – 10:00 PM · Fri, 4:00 PM – 10:00 PM',
  pickup_hours_ar text not null default 'السبت–الخميس، 10:00 ص – 10:00 م · الجمعة، 4:00 م – 10:00 م',
  promo_bar_enabled boolean not null default true,
  promo_bar_en text not null default 'Free pickup in Al Aziziya · Cash on Delivery across Qatar',
  promo_bar_ar text not null default 'استلام مجاني من العزيزية · الدفع عند الاستلام داخل قطر',
  updated_at timestamptz not null default now()
);

insert into public.store_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.store_settings enable row level security;

revoke all on public.store_settings from public, anon, authenticated;
grant select on public.store_settings to anon, authenticated;
grant insert, update on public.store_settings to authenticated;

drop policy if exists "public reads store settings" on public.store_settings;
create policy "public reads store settings" on public.store_settings
  for select to anon, authenticated
  using (true);

drop policy if exists "admin writes store settings" on public.store_settings;
create policy "admin writes store settings" on public.store_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 2. Private daily counter table for sequential Qatar-date order numbers
create table if not exists public.online_order_counters (
  order_date date primary key,
  last_seq integer not null default 0 check (last_seq >= 0)
);

alter table public.online_order_counters enable row level security;
revoke all on public.online_order_counters from public, anon, authenticated;

-- 3. Online orders (strictly private — NO public SELECT/INSERT/UPDATE/DELETE)
create table if not exists public.online_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  channel text not null default 'web' check (channel in ('web', 'whatsapp', 'manual')),
  fulfillment_type text not null check (fulfillment_type in ('pickup', 'cod')),
  payment_method text not null check (payment_method in ('pay_on_pickup', 'cod')),
  status text not null default 'new'
    check (status in ('new', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled')),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 100),
  customer_phone text not null check (char_length(btrim(customer_phone)) between 6 and 24),
  customer_phone_norm text not null,
  area text not null default '' check (char_length(area) <= 80),
  zone_no text not null default '' check (char_length(zone_no) <= 20),
  street_no text not null default '' check (char_length(street_no) <= 40),
  building_no text not null default '' check (char_length(building_no) <= 40),
  flat_no text not null default '' check (char_length(flat_no) <= 40),
  zone_street_building text not null default '' check (char_length(zone_street_building) <= 200),
  map_url text not null default '' check (char_length(map_url) <= 300),
  notes text not null default '' check (char_length(notes) <= 500),
  subtotal_qar numeric(10,2) not null default 0 check (subtotal_qar >= 0),
  discount_qar numeric(10,2) not null default 0 check (discount_qar >= 0),
  delivery_fee_qar numeric(10,2) not null default 0 check (delivery_fee_qar >= 0),
  total_qar numeric(10,2) not null default 0 check (total_qar >= 0),
  has_pending_price boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_online_orders_created_at
  on public.online_orders (created_at desc);

create index if not exists idx_online_orders_status_created
  on public.online_orders (status, created_at desc);

create index if not exists idx_online_orders_track
  on public.online_orders (upper(order_number), customer_phone_norm);

alter table public.online_orders enable row level security;

revoke all on public.online_orders from public, anon, authenticated;
grant select, insert, update on public.online_orders to authenticated;

drop policy if exists "staff reads online orders" on public.online_orders;
create policy "staff reads online orders" on public.online_orders
  for select to authenticated
  using (public.is_staff() or public.is_admin());

drop policy if exists "staff inserts manual online orders" on public.online_orders;
create policy "staff inserts manual online orders" on public.online_orders
  for insert to authenticated
  with check (public.is_staff() or public.is_admin());

drop policy if exists "staff updates online orders" on public.online_orders;
create policy "staff updates online orders" on public.online_orders
  for update to authenticated
  using (public.is_staff() or public.is_admin())
  with check (public.is_staff() or public.is_admin());

-- 4. Online order items
create table if not exists public.online_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  product_name_ar text not null default '',
  product_slug text not null default '',
  image_url text not null default '',
  size text not null check (char_length(size) between 1 and 40),
  quantity integer not null check (quantity between 1 and 20),
  base_unit_price_qar numeric(10,2),
  final_unit_price_qar numeric(10,2),
  discount_unit_qar numeric(10,2) not null default 0 check (discount_unit_qar >= 0),
  line_total_qar numeric(10,2) not null default 0 check (line_total_qar >= 0),
  moci_licence_no text not null default '',
  price_pending boolean not null default false
);

create index if not exists idx_online_order_items_order_id
  on public.online_order_items (order_id);

alter table public.online_order_items enable row level security;

revoke all on public.online_order_items from public, anon, authenticated;
grant select, insert on public.online_order_items to authenticated;

drop policy if exists "staff reads online order items" on public.online_order_items;
create policy "staff reads online order items" on public.online_order_items
  for select to authenticated
  using (public.is_staff() or public.is_admin());

drop policy if exists "staff inserts manual online order items" on public.online_order_items;
create policy "staff inserts manual online order items" on public.online_order_items
  for insert to authenticated
  with check (public.is_staff() or public.is_admin());

-- 5. Updated-at trigger helper
create or replace function public.touch_online_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.touch_online_updated_at() from public, anon, authenticated;

drop trigger if exists trg_store_settings_updated_at on public.store_settings;
create trigger trg_store_settings_updated_at
before update on public.store_settings
for each row execute function public.touch_online_updated_at();

drop trigger if exists trg_online_orders_updated_at on public.online_orders;
create trigger trg_online_orders_updated_at
before update on public.online_orders
for each row execute function public.touch_online_updated_at();

-- 6. Atomic order creation RPC (server-verified prices, offers, stock & delivery fee)
create or replace function public.create_online_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.store_settings%rowtype;
  v_channel text;
  v_fulfillment text;
  v_payment text;
  v_name text;
  v_phone text;
  v_phone_norm text;
  v_area text;
  v_zone text;
  v_street text;
  v_building text;
  v_flat text;
  v_addr_summary text;
  v_map_url text;
  v_notes text;
  v_items jsonb;
  v_item jsonb;
  v_item_count integer;
  v_product_id uuid;
  v_product record;
  v_size text;
  v_qty integer;
  v_in_stock boolean;
  v_price record;
  v_subtotal numeric(10,2) := 0;
  v_discount numeric(10,2) := 0;
  v_net_subtotal numeric(10,2) := 0;
  v_delivery_fee numeric(10,2) := 0;
  v_total numeric(10,2) := 0;
  v_has_pending boolean := false;
  v_qatar_date date;
  v_seq integer;
  v_order_number text;
  v_order_id uuid;
  v_items_out jsonb := '[]'::jsonb;
  v_line_base numeric(10,2);
  v_line_final numeric(10,2);
  v_line_disc numeric(10,2);
  v_line_total numeric(10,2);
  v_price_pending boolean;
  v_addr_parts text[] := array[]::text[];
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid order payload';
  end if;

  select * into v_settings from public.store_settings where id = 1;
  if not found then
    insert into public.store_settings (id) values (1) returning * into v_settings;
  end if;

  v_channel := lower(btrim(coalesce(p_payload->>'channel', 'web')));
  if v_channel not in ('web', 'whatsapp') then
    raise exception 'Invalid order channel';
  end if;

  v_fulfillment := lower(btrim(coalesce(p_payload->>'fulfillment_type', '')));
  if v_fulfillment = 'pickup' then
    if not v_settings.pickup_enabled then
      raise exception 'Store pickup is currently unavailable';
    end if;
    v_payment := 'pay_on_pickup';
  elsif v_fulfillment = 'cod' then
    if not v_settings.cod_enabled then
      raise exception 'Cash on delivery is currently unavailable';
    end if;
    v_payment := 'cod';
  else
    raise exception 'Invalid fulfillment option';
  end if;

  v_name := btrim(coalesce(p_payload->>'customer_name', ''));
  if char_length(v_name) < 1 or char_length(v_name) > 100 then
    raise exception 'Please enter your full name';
  end if;

  v_phone := btrim(coalesce(p_payload->>'customer_phone', ''));
  v_phone_norm := regexp_replace(v_phone, '[^0-9]', '', 'g');
  if char_length(v_phone) < 6 or char_length(v_phone) > 24 or char_length(v_phone_norm) < 8 then
    raise exception 'Please enter a valid phone / WhatsApp number';
  end if;
  v_phone_norm := right(v_phone_norm, 8);

  v_area := btrim(coalesce(p_payload->>'area', ''));
  v_zone := btrim(coalesce(p_payload->>'zone_no', ''));
  v_street := btrim(coalesce(p_payload->>'street_no', ''));
  v_building := btrim(coalesce(p_payload->>'building_no', ''));
  v_flat := btrim(coalesce(p_payload->>'flat_no', ''));
  v_map_url := btrim(coalesce(p_payload->>'map_url', ''));
  v_notes := left(btrim(coalesce(p_payload->>'notes', '')), 500);

  if v_map_url <> '' then
    if char_length(v_map_url) > 300 or v_map_url !~ '^https://(maps\.google\.com|www\.google\.com/maps|maps\.app\.goo\.gl|goo\.gl/maps)(/|\?|$)' then
      raise exception 'Map link must be a valid https Google Maps URL';
    end if;
  end if;

  if v_fulfillment = 'cod' then
    if v_area = '' or v_street = '' or v_building = '' then
      raise exception 'Area, street, and building number are required for delivery';
    end if;
    if v_zone <> '' then v_addr_parts := array_append(v_addr_parts, 'Zone ' || v_zone); end if;
    v_addr_parts := array_append(v_addr_parts, 'St ' || v_street);
    v_addr_parts := array_append(v_addr_parts, 'Bldg ' || v_building);
    if v_flat <> '' then v_addr_parts := array_append(v_addr_parts, v_flat); end if;
    v_addr_summary := left(array_to_string(v_addr_parts, ' · '), 200);
  else
    v_area := '';
    v_zone := '';
    v_street := '';
    v_building := '';
    v_flat := '';
    v_addr_summary := '';
    v_map_url := '';
  end if;

  v_items := p_payload->'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array' then
    raise exception 'Cart items are required';
  end if;
  v_item_count := jsonb_array_length(v_items);
  if v_item_count < 1 or v_item_count > 30 then
    raise exception 'Order must contain between 1 and 30 line items';
  end if;

  -- Generate daily Qatar order number atomically
  v_qatar_date := (now() at time zone 'Asia/Qatar')::date;
  insert into public.online_order_counters (order_date, last_seq)
  values (v_qatar_date, 1)
  on conflict (order_date) do update
    set last_seq = public.online_order_counters.last_seq + 1
  returning last_seq into v_seq;

  v_order_number := 'TM-' || to_char(v_qatar_date, 'YYYYMMDD') || '-' || lpad(v_seq::text, 4, '0');

  -- Insert order shell first, then update authoritative totals after item validation
  insert into public.online_orders (
    order_number, channel, fulfillment_type, payment_method, status,
    customer_name, customer_phone, customer_phone_norm,
    area, zone_no, street_no, building_no, flat_no, zone_street_building, map_url, notes
  )
  values (
    v_order_number, v_channel, v_fulfillment, v_payment, 'new',
    v_name, v_phone, v_phone_norm,
    v_area, v_zone, v_street, v_building, v_flat, v_addr_summary, v_map_url, v_notes
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    begin
      v_product_id := (v_item->>'product_id')::uuid;
    exception when others then
      raise exception 'Invalid product reference in cart';
    end;

    v_size := btrim(coalesce(v_item->>'size', 'Standard'));
    if char_length(v_size) < 1 or char_length(v_size) > 40 then
      raise exception 'Invalid size selected';
    end if;

    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 20 then
      raise exception 'Quantity must be between 1 and 20';
    end if;

    select p.id, p.name, coalesce(p.name_ar, '') as name_ar, coalesce(p.slug, '') as slug,
           coalesce(p.image_url, '') as image_url, p.active, p.sold_out
    into v_product
    from public.products p
    where p.id = v_product_id;

    if not found or not v_product.active then
      raise exception 'One of the selected items is no longer available';
    end if;

    if v_product.sold_out then
      raise exception '% is currently sold out', v_product.name;
    end if;

    select pva.in_stock into v_in_stock
    from public.public_variant_availability pva
    where pva.product_id = v_product.id and pva.size = v_size;

    if found and not v_in_stock then
      raise exception '% (size %) is currently sold out', v_product.name, v_size;
    end if;

    select * into v_price from public.get_product_price(v_product.id);

    if v_price.base_price is null then
      v_price_pending := true;
      v_has_pending := true;
      v_line_base := null;
      v_line_final := null;
      v_line_disc := 0;
      v_line_total := 0;
    else
      v_price_pending := false;
      v_line_base := v_price.base_price;
      v_line_final := coalesce(v_price.final_price, v_price.base_price);
      v_line_disc := greatest(0, coalesce(v_price.discount_amount, v_line_base - v_line_final));
      v_line_total := round(v_line_final * v_qty, 2);
      v_subtotal := v_subtotal + round(v_line_base * v_qty, 2);
      v_discount := v_discount + round(v_line_disc * v_qty, 2);
      v_net_subtotal := v_net_subtotal + v_line_total;
    end if;

    insert into public.online_order_items (
      order_id, product_id, product_name, product_name_ar, product_slug, image_url,
      size, quantity, base_unit_price_qar, final_unit_price_qar, discount_unit_qar,
      line_total_qar, moci_licence_no, price_pending
    )
    values (
      v_order_id, v_product.id, v_product.name, v_product.name_ar, v_product.slug, v_product.image_url,
      v_size, v_qty, v_line_base, v_line_final, v_line_disc,
      v_line_total, coalesce(v_price.moci_licence_no, ''), v_price_pending
    );

    v_items_out := v_items_out || jsonb_build_object(
      'product_name', v_product.name,
      'product_name_ar', v_product.name_ar,
      'size', v_size,
      'quantity', v_qty,
      'base_unit_price_qar', v_line_base,
      'final_unit_price_qar', v_line_final,
      'line_total_qar', v_line_total,
      'price_pending', v_price_pending,
      'moci_licence_no', coalesce(v_price.moci_licence_no, '')
    );
  end loop;

  if v_fulfillment = 'cod' then
    if v_settings.free_delivery_min_qar is not null and v_net_subtotal >= v_settings.free_delivery_min_qar and not v_has_pending then
      v_delivery_fee := 0;
    else
      v_delivery_fee := v_settings.cod_fee_qar;
    end if;
  else
    v_delivery_fee := 0;
  end if;

  v_total := v_net_subtotal + v_delivery_fee;

  update public.online_orders
  set subtotal_qar = v_subtotal,
      discount_qar = v_discount,
      delivery_fee_qar = v_delivery_fee,
      total_qar = v_total,
      has_pending_price = v_has_pending
  where id = v_order_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'channel', v_channel,
    'fulfillment_type', v_fulfillment,
    'payment_method', v_payment,
    'status', 'new',
    'subtotal_qar', v_subtotal,
    'discount_qar', v_discount,
    'delivery_fee_qar', v_delivery_fee,
    'total_qar', v_total,
    'has_pending_price', v_has_pending,
    'area', v_area,
    'zone_street_building', v_addr_summary,
    'map_url', v_map_url,
    'items', v_items_out
  );
end;
$$;

revoke execute on function public.create_online_order(jsonb) from public;
grant execute on function public.create_online_order(jsonb) to anon, authenticated;

-- 7. Privacy-safe guest order tracker RPC (returns area only — hides full street/building/flat)
create or replace function public.track_online_order(p_order_number text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_num text;
  v_phone_norm text;
  v_order public.online_orders%rowtype;
  v_items jsonb;
begin
  v_num := upper(btrim(coalesce(p_order_number, '')));
  v_phone_norm := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if v_num = '' or char_length(v_phone_norm) < 8 then
    return null;
  end if;
  v_phone_norm := right(v_phone_norm, 8);

  select * into v_order
  from public.online_orders
  where upper(order_number) = v_num
    and customer_phone_norm = v_phone_norm
  limit 1;

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', i.product_name,
    'product_name_ar', i.product_name_ar,
    'product_slug', i.product_slug,
    'image_url', i.image_url,
    'size', i.size,
    'quantity', i.quantity,
    'final_unit_price_qar', i.final_unit_price_qar,
    'line_total_qar', i.line_total_qar,
    'price_pending', i.price_pending
  ) order by i.id), '[]'::jsonb)
  into v_items
  from public.online_order_items i
  where i.order_id = v_order.id;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'channel', v_order.channel,
    'fulfillment_type', v_order.fulfillment_type,
    'payment_method', v_order.payment_method,
    'status', v_order.status,
    'area', v_order.area,
    'subtotal_qar', v_order.subtotal_qar,
    'discount_qar', v_order.discount_qar,
    'delivery_fee_qar', v_order.delivery_fee_qar,
    'total_qar', v_order.total_qar,
    'has_pending_price', v_order.has_pending_price,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'items', v_items
  );
end;
$$;

revoke execute on function public.track_online_order(text, text) from public;
grant execute on function public.track_online_order(text, text) to anon, authenticated;

commit;
