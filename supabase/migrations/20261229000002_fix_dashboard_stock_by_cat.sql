-- ==========================================================================
-- Thobe Al-Meeza — Fix Dashboard RPC ("subquery uses ungrouped column p.category")
-- Replaces the correlated subquery in public.get_dashboard_summary() with a
-- clean CTE pre-aggregation (faster and valid under PostgreSQL GROUP BY rules).
-- Preserves OWNER_ONLY guard, search_path, grants, and response schema.
-- ==========================================================================

begin;

create or replace function public.get_dashboard_summary(
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := public.qatar_today();
  v_month_start date := date_trunc('month', v_today::timestamp)::date;
  v_from date := coalesce(p_from, v_today - 29);
  v_to date := coalesce(p_to, v_today);
  v_sales_today numeric(12,2);
  v_bills_today integer;
  v_sales_month numeric(12,2);
  v_bills_month integer;
  v_sales_range numeric(12,2);
  v_bills_range integer;
  v_stock_cost numeric(12,2);
  v_stock_retail numeric(12,2);
  v_stock_units integer;
  v_mat_value numeric(12,2);
  v_mat_count integer;
  v_sup_active integer;
  v_sup_purchased numeric(12,2);
  v_sup_paid numeric(12,2);
  v_sup_owed numeric(12,2);
  v_prod_in_progress integer;
  v_prod_rem_units integer;
  v_prod_status jsonb;
  v_stock_by_cat jsonb;
  v_sales_series jsonb;
  v_low_stock jsonb;
  v_best_sellers jsonb;
  v_recent jsonb;
begin
  if not public.is_owner() then
    raise exception 'OWNER_ONLY';
  end if;

  if v_from > v_to then
    v_from := v_to;
  end if;

  -- Today net sales (no tax; excludes cancelled; subtracts refunds)
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date = v_today and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date = v_today), 0), 2)),
    coalesce((select count(*) from public.sales where business_date = v_today and status <> 'cancelled'), 0)
  into v_sales_today, v_bills_today;

  -- This month net sales
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date >= v_month_start and business_date <= v_today and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date >= v_month_start and business_date <= v_today), 0), 2)),
    coalesce((select count(*) from public.sales where business_date >= v_month_start and business_date <= v_today and status <> 'cancelled'), 0)
  into v_sales_month, v_bills_month;

  -- Range net sales
  select
    greatest(0, round(coalesce((select sum(total) from public.sales where business_date >= v_from and business_date <= v_to and status <> 'cancelled'), 0)
                    - coalesce((select sum(refund_amount) from public.sale_returns where business_date >= v_from and business_date <= v_to), 0), 2)),
    coalesce((select count(*) from public.sales where business_date >= v_from and business_date <= v_to and status <> 'cancelled'), 0)
  into v_sales_range, v_bills_range;

  -- Dress stock value (cost & retail)
  select
    round(coalesce(sum(pv.stock_qty * coalesce(vc.cost_price, 0)), 0), 2),
    round(coalesce(sum(pv.stock_qty * coalesce(p.price, 0)), 0), 2),
    coalesce(sum(pv.stock_qty), 0)
  into v_stock_cost, v_stock_retail, v_stock_units
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  left join public.variant_costs vc on vc.variant_id = pv.id
  where pv.active = true;

  -- Raw materials value
  select
    round(coalesce(sum(m.stock_qty * coalesce(mc.avg_unit_cost, 0)), 0), 2),
    count(*)
  into v_mat_value, v_mat_count
  from public.materials m
  left join public.material_costs mc on mc.material_id = m.id
  where m.active = true;

  -- Supplier balances
  select count(*) into v_sup_active from public.suppliers where active = true;
  select coalesce(sum(total), 0) into v_sup_purchased from public.purchases where status <> 'cancelled';
  select coalesce(sum(amount), 0) into v_sup_paid from public.supplier_payments;
  v_sup_owed := greatest(0, round(v_sup_purchased - v_sup_paid, 2));

  -- Stock by category & size (single-pass CTE; avoids ungrouped outer column reference)
  with base as (
    select
      coalesce(nullif(trim(p.category), ''), 'Uncategorized') as category,
      pv.size,
      pv.stock_qty,
      coalesce(vc.cost_price, 0) as cost_price,
      coalesce(p.price, 0) as retail_price
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    left join public.variant_costs vc on vc.variant_id = pv.id
    where pv.active = true
  ),
  cat_totals as (
    select
      category,
      sum(stock_qty)::integer as units,
      round(sum(stock_qty * cost_price), 2) as cost_value,
      round(sum(stock_qty * retail_price), 2) as retail_value
    from base
    group by category
  ),
  cat_sizes as (
    select
      category,
      coalesce(string_agg(size || ': ' || qty::text, ' · ' order by size), '') as sizes_summary
    from (
      select category, size, sum(stock_qty)::integer as qty
      from base
      group by category, size
    ) s
    group by category
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.units desc, t.category asc), '[]'::jsonb)
  into v_stock_by_cat
  from (
    select
      ct.category,
      ct.units,
      ct.cost_value,
      ct.retail_value,
      coalesce(cs.sizes_summary, '') as sizes_summary
    from cat_totals ct
    left join cat_sizes cs on cs.category = ct.category
  ) t;

  -- Daily sales series across selected range (caps span to 92 days for clean chart)
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', d::date,
    'net_sales', greatest(0, round(coalesce(s.gross, 0) - coalesce(r.refunds, 0), 2)),
    'bills', coalesce(s.cnt, 0)
  ) order by d), '[]'::jsonb)
  into v_sales_series
  from generate_series(greatest(v_from, v_to - 91), v_to, interval '1 day') d
  left join (
    select business_date, sum(total) as gross, count(*)::integer as cnt
    from public.sales
    where status <> 'cancelled' and business_date >= greatest(v_from, v_to - 91) and business_date <= v_to
    group by business_date
  ) s on s.business_date = d::date
  left join (
    select business_date, sum(refund_amount) as refunds
    from public.sale_returns
    where business_date >= greatest(v_from, v_to - 91) and business_date <= v_to
    group by business_date
  ) r on r.business_date = d::date;

  -- Production status counts & remaining units
  select
    coalesce(count(*) filter (where status in ('planned','cutting','stitching','finishing')), 0)::integer,
    jsonb_build_object(
      'planned', coalesce(count(*) filter (where status = 'planned'), 0)::integer,
      'cutting', coalesce(count(*) filter (where status = 'cutting'), 0)::integer,
      'stitching', coalesce(count(*) filter (where status = 'stitching'), 0)::integer,
      'finishing', coalesce(count(*) filter (where status = 'finishing'), 0)::integer,
      'completed', coalesce(count(*) filter (where status = 'completed'), 0)::integer
    )
  into v_prod_in_progress, v_prod_status
  from public.production_orders;

  select coalesce(sum(greatest(0, pol.planned_qty - pol.completed_qty - pol.cancelled_qty)), 0)::integer
  into v_prod_rem_units
  from public.production_order_lines pol
  join public.production_orders po on po.id = pol.order_id
  where po.status in ('planned','cutting','stitching','finishing');

  -- Low-stock alerts (materials <= reorder_level + sold-out dress variants)
  select coalesce(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  into v_low_stock
  from (
    select * from (
      select 'material' as kind, m.name, m.unit as meta, m.stock_qty::numeric as qty, m.reorder_level::numeric as alert_level, 'materials' as target
      from public.materials m
      where m.active = true and m.stock_qty <= m.reorder_level
      order by (m.stock_qty - m.reorder_level) asc
      limit 5
    ) m_low
    union all
    select * from (
      select 'dress' as kind, p.name || ' (' || pv.size || ')' as name, pv.sku as meta, pv.stock_qty::numeric as qty, 0::numeric as alert_level, 'inventory' as target
      from public.product_variants pv
      join public.products p on p.id = pv.product_id
      where pv.active = true and p.active = true and pv.stock_qty <= 0
      order by p.name asc
      limit 5
    ) d_low
  ) a;

  -- Best sellers (net of returns) in range
  select coalesce(jsonb_agg(row_to_json(b)), '[]'::jsonb)
  into v_best_sellers
  from (
    select
      si.product_name_snapshot as name,
      sum(si.qty - si.returned_qty)::integer as units,
      round(sum((si.line_total / si.qty) * (si.qty - si.returned_qty)), 2) as revenue
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.status <> 'cancelled'
      and s.business_date >= v_from and s.business_date <= v_to
      and (si.qty - si.returned_qty) > 0
    group by si.product_name_snapshot
    order by units desc, revenue desc
    limit 5
  ) b;

  -- Recent activity feed (merged top 8 real DB events)
  select coalesce(jsonb_agg(row_to_json(ev)), '[]'::jsonb)
  into v_recent
  from (
    select * from (
      select 'sale' as kind, 'Receipt ' || receipt_no as title, 'QAR ' || to_char(total, 'FM999999990.00') || ' · ' || payment_method as detail, created_at, 'receipts' as target
      from public.sales where status <> 'cancelled'
      union all
      select 'order' as kind, 'Web order · ' || name as title, product || ' (' || coalesce(size, '—') || ') x' || quantity::text as detail, created_at, 'orders' as target
      from public.orders
      union all
      select 'purchase' as kind, 'PO ' || po_no || ' received' as title, 'QAR ' || to_char(total, 'FM999999990.00') as detail, created_at, 'purchases' as target
      from public.purchases where status <> 'cancelled'
      union all
      select 'production' as kind, 'Production batch completed' as title, '+' || total_qty::text || ' dress(es) added to stock' as detail, created_at, 'production' as target
      from public.production_completions
    ) all_ev
    order by created_at desc
    limit 8
  ) ev;

  return jsonb_build_object(
    'range', jsonb_build_object('from', v_from, 'to', v_to, 'today', v_today),
    'sales_today', v_sales_today,
    'bills_today', v_bills_today,
    'sales_month', v_sales_month,
    'bills_month', v_bills_month,
    'sales_range', v_sales_range,
    'bills_range', v_bills_range,
    'stock_cost_value', v_stock_cost,
    'stock_retail_value', v_stock_retail,
    'stock_units', v_stock_units,
    'material_value', v_mat_value,
    'material_count', v_mat_count,
    'suppliers_active', v_sup_active,
    'suppliers_owed', v_sup_owed,
    'production_in_progress', v_prod_in_progress,
    'production_remaining_units', v_prod_rem_units,
    'production_status', v_prod_status,
    'stock_by_category', v_stock_by_cat,
    'sales_series', v_sales_series,
    'low_stock_alerts', v_low_stock,
    'best_sellers', v_best_sellers,
    'recent_activity', v_recent
  );
end;
$$;

revoke execute on function public.get_dashboard_summary(date, date) from public, anon;
grant execute on function public.get_dashboard_summary(date, date) to authenticated;

commit;
