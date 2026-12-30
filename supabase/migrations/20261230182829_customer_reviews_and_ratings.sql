-- ==========================================================================
-- Thobe Al-Meeza — Real Customer Reviews & Design Star Ratings
-- Additive & non-destructive migration.
-- Stores ZERO phone/email PII publicly. All public submissions enter as
-- 'pending' via submit_customer_review() and require staff approval.
-- ==========================================================================

begin;

create table if not exists public.customer_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  reviewer_name text not null check (char_length(btrim(reviewer_name)) between 2 and 80),
  rating smallint not null check (rating between 1 and 5),
  title text not null default '' check (char_length(title) <= 120),
  comment text not null check (char_length(btrim(comment)) between 5 and 800),
  service_tag text not null default 'tailoring'
    check (service_tag in ('tailoring', 'fitting', 'alteration', 'fabric', 'design')),
  verified_visit boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create index if not exists idx_customer_reviews_approved_created
  on public.customer_reviews (created_at desc)
  where status = 'approved';

create index if not exists idx_customer_reviews_product_approved
  on public.customer_reviews (product_id, rating)
  where status = 'approved' and product_id is not null;

create index if not exists idx_customer_reviews_status_created
  on public.customer_reviews (status, created_at desc);

alter table public.customer_reviews enable row level security;

revoke all on public.customer_reviews from public, anon, authenticated;
grant select on public.customer_reviews to anon;
grant select, insert, update, delete on public.customer_reviews to authenticated;

drop policy if exists "anon reads approved reviews" on public.customer_reviews;
create policy "anon reads approved reviews" on public.customer_reviews
  for select to anon
  using (status = 'approved');

drop policy if exists "authenticated reads reviews" on public.customer_reviews;
create policy "authenticated reads reviews" on public.customer_reviews
  for select to authenticated
  using (status = 'approved' or (select public.can_manage_production()));

drop policy if exists "staff inserts reviews" on public.customer_reviews;
create policy "staff inserts reviews" on public.customer_reviews
  for insert to authenticated
  with check ((select public.can_manage_production()));

drop policy if exists "staff updates reviews" on public.customer_reviews;
create policy "staff updates reviews" on public.customer_reviews
  for update to authenticated
  using ((select public.can_manage_production()))
  with check ((select public.can_manage_production()));

drop policy if exists "staff deletes reviews" on public.customer_reviews;
create policy "staff deletes reviews" on public.customer_reviews
  for delete to authenticated
  using ((select public.can_manage_production()));

-- Public-safe aggregated design ratings view (security_invoker = true!)
create or replace view public.public_design_ratings
with (security_invoker = true) as
select
  product_id,
  count(*)::integer as review_count,
  round(avg(rating)::numeric, 2) as avg_rating
from public.customer_reviews
where status = 'approved'
  and product_id is not null
group by product_id;

revoke all on public.public_design_ratings from public;
grant select on public.public_design_ratings to anon, authenticated;

-- Validated public review submission RPC (always enters as pending, unverified)
create or replace function public.submit_customer_review(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_payload->>'reviewer_name', ''));
  v_title text := btrim(coalesce(p_payload->>'title', ''));
  v_comment text := btrim(coalesce(p_payload->>'comment', ''));
  v_service text := btrim(coalesce(p_payload->>'service_tag', 'tailoring'));
  v_rating_raw text := coalesce(p_payload->>'rating', '');
  v_rating integer;
  v_product_raw text := nullif(btrim(coalesce(p_payload->>'product_id', '')), '');
  v_product_id uuid := null;
  v_dup_count integer;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'INVALID_REVIEWER_NAME';
  end if;

  if v_rating_raw !~ '^[1-5]$' then
    raise exception 'INVALID_RATING';
  end if;
  v_rating := v_rating_raw::integer;

  if char_length(v_comment) < 5 or char_length(v_comment) > 800 then
    raise exception 'INVALID_REVIEW_COMMENT';
  end if;

  if char_length(v_title) > 120 then
    raise exception 'INVALID_REVIEW_TITLE';
  end if;

  if v_service not in ('tailoring', 'fitting', 'alteration', 'fabric', 'design') then
    v_service := 'tailoring';
  end if;

  if v_product_raw is not null then
    begin
      v_product_id := v_product_raw::uuid;
    exception when others then
      raise exception 'INVALID_PRODUCT_ID';
    end;
    if not exists (select 1 from public.products where id = v_product_id and active = true) then
      raise exception 'PRODUCT_NOT_FOUND';
    end if;
  end if;

  select count(*) into v_dup_count
  from public.customer_reviews
  where status = 'pending'
    and lower(reviewer_name) = lower(v_name)
    and left(lower(comment), 80) = left(lower(v_comment), 80)
    and created_at > now() - interval '10 minutes';

  if v_dup_count > 0 then
    raise exception 'DUPLICATE_REVIEW';
  end if;

  insert into public.customer_reviews (
    product_id, reviewer_name, rating, title, comment,
    service_tag, verified_visit, status, approved_at
  ) values (
    v_product_id, v_name, v_rating::smallint, v_title, v_comment,
    v_service, false, 'pending', null
  );

  return jsonb_build_object('submitted', true, 'status', 'pending');
end;
$$;

revoke all on function public.submit_customer_review(jsonb) from public;
grant execute on function public.submit_customer_review(jsonb) to anon, authenticated;

commit;
