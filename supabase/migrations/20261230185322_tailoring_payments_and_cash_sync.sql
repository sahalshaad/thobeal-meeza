-- ==========================================================================
-- Thobe Al-Meeza — Phase 5: Advance & Balance Billing, Atomic Receipts
-- & Daily Cash Reconciliation for Tailoring Jobs & Chargeable Alterations.
-- Additive & non-destructive migration. Currency: QAR, NO TAX, Asia/Qatar.
-- ==========================================================================

begin;

-- 1. Gapless receipt counter for tailoring payments (TMR-2026-0001)
insert into public.receipt_counters (key, prefix, last_no)
values ('tailoring_receipt', 'TMR', 0)
on conflict (key) do nothing;

-- 2. Tailoring Payments ledger (direct writes REVOKED; writes strictly via atomic RPC)
create table if not exists public.tailoring_payments (
  id uuid primary key default gen_random_uuid(),
  receipt_code text not null unique,
  client_tx_id text unique,
  tailoring_order_id uuid references public.tailoring_orders(id) on delete restrict,
  alteration_id uuid references public.tailoring_alterations(id) on delete restrict,
  payment_type text not null check (payment_type in ('advance', 'partial', 'balance', 'refund')),
  method text not null check (method in ('cash', 'card', 'bank_transfer')),
  amount_qar numeric(12,2) not null check (amount_qar > 0),
  notes text not null default '' check (char_length(notes) <= 300),
  received_by uuid references auth.users,
  paid_at timestamptz not null default now(),
  business_date date not null default ((now() at time zone 'Asia/Qatar')::date),
  constraint tailoring_payments_target_check
    check (tailoring_order_id is not null or alteration_id is not null)
);

create index if not exists idx_tailoring_payments_order
  on public.tailoring_payments (tailoring_order_id, paid_at desc)
  where tailoring_order_id is not null;

create index if not exists idx_tailoring_payments_alteration
  on public.tailoring_payments (alteration_id, paid_at desc)
  where alteration_id is not null;

create index if not exists idx_tailoring_payments_bdate_method
  on public.tailoring_payments (business_date, method);

alter table public.tailoring_payments enable row level security;
revoke all on public.tailoring_payments from public, anon, authenticated;
grant select on public.tailoring_payments to authenticated;

drop policy if exists "staff reads tailoring payments" on public.tailoring_payments;
create policy "staff reads tailoring payments" on public.tailoring_payments
  for select to authenticated
  using ((select public.is_staff() or public.is_manager()));

-- 3. Atomic, overpayment-safe & idempotent payment recording RPC
create or replace function public.record_tailoring_payment(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx_id text := nullif(btrim(coalesce(p_payload->>'client_tx_id', '')), '');
  v_existing public.tailoring_payments%rowtype;
  v_job_id uuid := nullif(btrim(coalesce(p_payload->>'tailoring_order_id', '')), '')::uuid;
  v_alt_id uuid := nullif(btrim(coalesce(p_payload->>'alteration_id', '')), '')::uuid;
  v_type text := btrim(coalesce(p_payload->>'payment_type', ''));
  v_method text := btrim(coalesce(p_payload->>'method', ''));
  v_amount numeric(12,2) := round(coalesce(nullif(btrim(coalesce(p_payload->>'amount_qar', '')), '')::numeric, 0), 2);
  v_notes text := left(btrim(coalesce(p_payload->>'notes', '')), 300);
  v_bdate date := (now() at time zone 'Asia/Qatar')::date;
  v_year text := to_char(v_bdate, 'YYYY');
  v_seq bigint;
  v_receipt text;
  v_job public.tailoring_orders%rowtype;
  v_alt public.tailoring_alterations%rowtype;
  v_total numeric(12,2) := 0;
  v_new_paid numeric(12,2) := 0;
  v_balance numeric(12,2) := 0;
  v_pay public.tailoring_payments%rowtype;
begin
  if not (public.is_staff() or public.is_owner()) then
    raise exception 'UNAUTHORIZED';
  end if;

  if v_tx_id is not null then
    select * into v_existing from public.tailoring_payments where client_tx_id = v_tx_id;
    if found then
      return jsonb_build_object(
        'duplicate', true,
        'id', v_existing.id,
        'receipt_code', v_existing.receipt_code,
        'payment_type', v_existing.payment_type,
        'method', v_existing.method,
        'amount_qar', v_existing.amount_qar,
        'business_date', v_existing.business_date,
        'paid_at', v_existing.paid_at
      );
    end if;
  end if;

  if v_job_id is null and v_alt_id is null then
    raise exception 'TARGET_REQUIRED';
  end if;
  if v_type not in ('advance', 'partial', 'balance', 'refund') then
    raise exception 'INVALID_PAYMENT_TYPE';
  end if;
  if v_method not in ('cash', 'card', 'bank_transfer') then
    raise exception 'INVALID_METHOD';
  end if;
  if v_amount <= 0 then
    raise exception 'INVALID_AMOUNT';
  end if;

  if v_job_id is not null then
    select * into v_job from public.tailoring_orders where id = v_job_id for update;
    if not found then raise exception 'JOB_NOT_FOUND'; end if;
    v_total := v_job.total_price_qar;
    if v_type = 'refund' then
      if v_amount > v_job.advance_paid_qar then
        raise exception 'REFUND_EXCEEDS_PAID';
      end if;
      v_new_paid := v_job.advance_paid_qar - v_amount;
    else
      if v_amount > (v_job.total_price_qar - v_job.advance_paid_qar) then
        raise exception 'OVERPAYMENT_NOT_ALLOWED';
      end if;
      v_new_paid := v_job.advance_paid_qar + v_amount;
    end if;
    update public.tailoring_orders
      set advance_paid_qar = v_new_paid, updated_at = now()
      where id = v_job.id;
    v_balance := greatest(v_total - v_new_paid, 0);
  else
    select * into v_alt from public.tailoring_alterations where id = v_alt_id for update;
    if not found then raise exception 'ALTERATION_NOT_FOUND'; end if;
    v_total := v_alt.fee_qar;
    if v_type = 'refund' then
      if v_amount > v_alt.paid_qar then
        raise exception 'REFUND_EXCEEDS_PAID';
      end if;
      v_new_paid := v_alt.paid_qar - v_amount;
    else
      if v_amount > (v_alt.fee_qar - v_alt.paid_qar) then
        raise exception 'OVERPAYMENT_NOT_ALLOWED';
      end if;
      v_new_paid := v_alt.paid_qar + v_amount;
    end if;
    update public.tailoring_alterations
      set paid_qar = v_new_paid, updated_at = now()
      where id = v_alt.id;
    v_balance := greatest(v_total - v_new_paid, 0);
  end if;

  update public.receipt_counters
  set last_no = last_no + 1
  where key = 'tailoring_receipt'
  returning last_no into v_seq;

  v_receipt := 'TMR-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  insert into public.tailoring_payments (
    receipt_code, client_tx_id, tailoring_order_id, alteration_id,
    payment_type, method, amount_qar, notes, received_by, business_date
  ) values (
    v_receipt, v_tx_id, v_job_id, v_alt_id,
    v_type, v_method, v_amount, v_notes, auth.uid(), v_bdate
  )
  returning * into v_pay;

  return jsonb_build_object(
    'duplicate', false,
    'id', v_pay.id,
    'receipt_code', v_pay.receipt_code,
    'payment_type', v_pay.payment_type,
    'method', v_pay.method,
    'amount_qar', v_pay.amount_qar,
    'business_date', v_pay.business_date,
    'paid_at', v_pay.paid_at,
    'total_price_qar', v_total,
    'total_paid_qar', v_new_paid,
    'balance_due_qar', v_balance
  );
end;
$$;

revoke all on function public.record_tailoring_payment(jsonb) from public, anon;
grant execute on function public.record_tailoring_payment(jsonb) to authenticated;

-- 4. Daily Cash tailoring summary helper (reconciles alongside POS sales)
create or replace function public.get_tailoring_daily_summary(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_cash_in numeric(12,2) := 0;
  v_cash_out numeric(12,2) := 0;
  v_card_in numeric(12,2) := 0;
  v_card_out numeric(12,2) := 0;
  v_tr_in numeric(12,2) := 0;
  v_tr_out numeric(12,2) := 0;
  v_cnt integer := 0;
begin
  if not (public.is_staff() or public.is_manager()) then
    raise exception 'UNAUTHORIZED';
  end if;

  select
    coalesce(sum(amount_qar) filter (where method = 'cash' and payment_type <> 'refund'), 0),
    coalesce(sum(amount_qar) filter (where method = 'cash' and payment_type = 'refund'), 0),
    coalesce(sum(amount_qar) filter (where method = 'card' and payment_type <> 'refund'), 0),
    coalesce(sum(amount_qar) filter (where method = 'card' and payment_type = 'refund'), 0),
    coalesce(sum(amount_qar) filter (where method = 'bank_transfer' and payment_type <> 'refund'), 0),
    coalesce(sum(amount_qar) filter (where method = 'bank_transfer' and payment_type = 'refund'), 0),
    count(*)::integer
  into v_cash_in, v_cash_out, v_card_in, v_card_out, v_tr_in, v_tr_out, v_cnt
  from public.tailoring_payments
  where business_date = p_date;

  return jsonb_build_object(
    'business_date', p_date,
    'cash_in', v_cash_in,
    'cash_out', v_cash_out,
    'cash_net', v_cash_in - v_cash_out,
    'card_net', v_card_in - v_card_out,
    'transfer_net', v_tr_in - v_tr_out,
    'total_net', (v_cash_in - v_cash_out) + (v_card_in - v_card_out) + (v_tr_in - v_tr_out),
    'count', v_cnt
  );
end;
$$;

revoke all on function public.get_tailoring_daily_summary(date) from public, anon;
grant execute on function public.get_tailoring_daily_summary(date) to authenticated;

commit;
