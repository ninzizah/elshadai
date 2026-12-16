
create or replace function public.fin_flows(p_biz uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with l as (
    select a.code, a.type, a.is_cash, l.debit, l.credit
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
      join public.gl_accounts a on a.id = l.account_id
     where a.business_id = p_biz
       and e.entry_date >= p_from and e.entry_date <= p_to
  )
  select jsonb_build_object(
    'revenue', coalesce(sum(credit - debit) filter (where type = 'revenue'), 0),
    'cogs', coalesce(sum(debit - credit) filter (where code = '5000'), 0),
    'waste', coalesce(sum(debit - credit) filter (where code in ('5900','5950')), 0),
    'opex', coalesce(sum(debit - credit) filter (where type = 'expense' and code not in ('5000','5900','5950')), 0),
    'expenses_total', coalesce(sum(debit - credit) filter (where type = 'expense'), 0),
    'cash_in', coalesce(sum(debit) filter (where is_cash), 0),
    'cash_out', coalesce(sum(credit) filter (where is_cash), 0),
    'asset_purchases', coalesce(sum(debit - credit) filter (where code = '1500'), 0),
    'owner_funds', coalesce(sum(credit - debit) filter (where type = 'equity'), 0)
  ) from l;
$$;

create or replace function public.fin_balances(p_biz uuid, p_asof date)
returns jsonb language sql stable security definer set search_path = public as $$
  with l as (
    select a.code, a.type, a.is_cash, l.debit, l.credit
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
      join public.gl_accounts a on a.id = l.account_id
     where a.business_id = p_biz
       and e.entry_date <= p_asof
  )
  select jsonb_build_object(
    'cash', coalesce(sum(debit - credit) filter (where is_cash), 0),
    'receivables', coalesce(sum(debit - credit) filter (where code = '1100'), 0),
    'inventory', coalesce(sum(debit - credit) filter (where code = '1200'), 0),
    'fixed_assets', coalesce(sum(debit - credit) filter (where code in ('1500','1600')), 0),
    'total_assets', coalesce(sum(debit - credit) filter (where type = 'asset'), 0),
    'payables', coalesce(sum(credit - debit) filter (where code in ('2000','2100')), 0),
    'loans', coalesce(sum(credit - debit) filter (where code = '2500'), 0),
    'total_liabilities', coalesce(sum(credit - debit) filter (where type = 'liability'), 0),
    'contributed_equity', coalesce(sum(credit - debit) filter (where type = 'equity'), 0)
  ) from l;
$$;

create or replace function public.financial_health(p_period text default 'month', p_ref date default current_date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_biz uuid := public.gl_owner_business_id();
  c_from date; c_to date; p_from date; p_to date;
begin
  if v_biz is null then
    raise exception 'Not authorised';
  end if;

  if p_period = 'day' then
    c_from := p_ref; c_to := p_ref;
    p_from := p_ref - 1; p_to := p_ref - 1;
  elsif p_period = 'week' then
    c_from := date_trunc('week', p_ref)::date; c_to := c_from + 6;
    p_from := c_from - 7; p_to := c_from - 1;
  elsif p_period = 'year' then
    c_from := date_trunc('year', p_ref)::date; c_to := (c_from + interval '1 year - 1 day')::date;
    p_from := (c_from - interval '1 year')::date; p_to := c_from - 1;
  else
    p_period := 'month';
    c_from := date_trunc('month', p_ref)::date; c_to := (c_from + interval '1 month - 1 day')::date;
    p_from := (c_from - interval '1 month')::date; p_to := c_from - 1;
  end if;

  return jsonb_build_object(
    'period', p_period,
    'current', jsonb_build_object(
      'from', c_from, 'to', c_to,
      'flows', public.fin_flows(v_biz, c_from, c_to),
      'opening', public.fin_balances(v_biz, c_from - 1),
      'closing', public.fin_balances(v_biz, least(c_to, current_date))
    ),
    'previous', jsonb_build_object(
      'from', p_from, 'to', p_to,
      'flows', public.fin_flows(v_biz, p_from, p_to),
      'opening', public.fin_balances(v_biz, p_from - 1),
      'closing', public.fin_balances(v_biz, p_to)
    )
  );
end;
$$;

revoke all on function public.fin_flows(uuid, date, date) from public, anon, authenticated;
revoke all on function public.fin_balances(uuid, date) from public, anon, authenticated;
grant execute on function public.financial_health(text, date) to authenticated;
