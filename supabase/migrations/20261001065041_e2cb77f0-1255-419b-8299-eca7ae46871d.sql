alter table public.payment_accounts add column if not exists bank_name text, add column if not exists account_number text, add column if not exists currency text;

create table public.money_transfers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  from_account_id uuid not null references public.payment_accounts(id),
  to_account_id uuid not null references public.payment_accounts(id),
  amount numeric not null check (amount > 0),
  transfer_date date not null default current_date,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz, voided_by uuid, voided_reason text
);

create table public.bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  payment_account_id uuid not null references public.payment_accounts(id),
  period_start date not null,
  period_end date not null,
  statement_opening numeric not null default 0,
  statement_closing numeric not null default 0,
  system_balance numeric,
  difference numeric,
  status text not null default 'draft' check (status in ('draft','completed','completed_with_difference','superseded')),
  notes text,
  matched_count int, unmatched_bank_count int, unmatched_system_count int,
  summary jsonb,
  completed_by uuid, completed_by_name text, completed_at timestamptz,
  supersedes_id uuid references public.bank_reconciliations(id),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  reconciliation_id uuid not null references public.bank_reconciliations(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  txn_date date not null,
  description text,
  reference text,
  amount numeric not null check (amount <> 0),
  bank_txn_id text,
  status text not null default 'unmatched' check (status in ('unmatched','matched','ignored','bank_only')),
  matched_line_id uuid references public.journal_lines(id) on delete set null,
  posted_entry_id uuid,
  post_kind text,
  import_batch text,
  created_at timestamptz not null default now()
);
create index on public.bank_statement_lines(reconciliation_id);

create table public.bank_rec_system_marks (
  reconciliation_id uuid not null references public.bank_reconciliations(id) on delete cascade,
  journal_line_id uuid not null references public.journal_lines(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reconciliation_id, journal_line_id)
);

create table public.bank_rec_corrections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  original_id uuid not null references public.bank_reconciliations(id),
  new_id uuid not null references public.bank_reconciliations(id),
  reason text not null,
  original_values jsonb not null,
  new_values jsonb,
  actor uuid, actor_name text,
  created_at timestamptz not null default now()
);

grant select on public.money_transfers, public.bank_reconciliations, public.bank_statement_lines, public.bank_rec_system_marks, public.bank_rec_corrections to authenticated;
grant all on public.money_transfers, public.bank_reconciliations, public.bank_statement_lines, public.bank_rec_system_marks, public.bank_rec_corrections to service_role;

alter table public.money_transfers enable row level security;
alter table public.bank_reconciliations enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.bank_rec_system_marks enable row level security;
alter table public.bank_rec_corrections enable row level security;

do $$ declare t text; begin
  foreach t in array array['money_transfers','bank_reconciliations','bank_statement_lines','bank_rec_system_marks','bank_rec_corrections'] loop
    execute format('create policy "Org type gate" on public.%I as restrictive for all to authenticated using (private.org_type_of(business_id) = ''school'')', t);
    execute format('create policy "school managers read" on public.%I for select to authenticated using (business_id = current_business_id() and is_manager())', t);
  end loop;
end $$;

create trigger bank_reconciliations_updated before update on public.bank_reconciliations for each row execute function public.tg_set_updated_at();

-- ---------- helpers ----------
create or replace function private.bank_rec_guard(_rec_id uuid, _need_draft boolean default true)
returns public.bank_reconciliations language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations;
begin
  select * into r from public.bank_reconciliations where id = _rec_id;
  if r.id is null or r.business_id <> current_business_id() or not is_manager()
     or private.org_type_of(r.business_id) <> 'school' then raise exception 'Not allowed'; end if;
  if _need_draft and r.status <> 'draft' then raise exception 'This reconciliation is completed and locked'; end if;
  return r;
end $$;

create or replace function private.bank_gl_account(_business uuid, _pa uuid) returns uuid
language sql security definer set search_path = public as $$
  select public.gl_cash_account(_business, _pa, null, false)
$$;

-- ---------- money transfers ----------
create or replace function public.record_money_transfer(_from uuid, _to uuid, _amount numeric, _date date default current_date, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid := current_business_id(); v uuid;
begin
  if b is null or not is_manager() or private.org_type_of(b) <> 'school' then raise exception 'Not allowed'; end if;
  if _from = _to then raise exception 'Choose two different accounts'; end if;
  if coalesce(_amount,0) <= 0 then raise exception 'Amount must be positive'; end if;
  if (select count(*) from payment_accounts where id in (_from,_to) and business_id = b) <> 2 then raise exception 'Account not found'; end if;
  insert into money_transfers(business_id, from_account_id, to_account_id, amount, transfer_date, note, created_by)
    values (b, _from, _to, _amount, coalesce(_date, current_date), _note, auth.uid()) returning id into v;
  perform gl_post(b, coalesce(_date, current_date), coalesce(_note, 'Transfer between accounts'), 'money_transfer', v,
    jsonb_build_array(
      jsonb_build_object('account_id', private.bank_gl_account(b,_to), 'debit', _amount, 'memo', 'Transfer in'),
      jsonb_build_object('account_id', private.bank_gl_account(b,_from), 'credit', _amount, 'memo', 'Transfer out')));
  perform write_audit(b, 'money_transfer', v, 'created', null, jsonb_build_object('from',_from,'to',_to,'amount',_amount), _note);
  return v;
end $$;

-- ---------- reconciliation lifecycle ----------
create or replace function public.bank_rec_start(_account uuid, _start date, _end date, _opening numeric, _closing numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid := current_business_id(); v uuid;
begin
  if b is null or not is_manager() or private.org_type_of(b) <> 'school' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from payment_accounts where id = _account and business_id = b) then raise exception 'Account not found'; end if;
  insert into bank_reconciliations(business_id, payment_account_id, period_start, period_end, statement_opening, statement_closing, created_by)
    values (b, _account, _start, _end, coalesce(_opening,0), coalesce(_closing,0), auth.uid()) returning id into v;
  perform write_audit(b, 'bank_reconciliation', v, 'started', null,
    jsonb_build_object('account',_account,'start',_start,'end',_end,'opening',_opening,'closing',_closing), null);
  return v;
end $$;

create or replace function public.bank_rec_update_header(_rec uuid, _opening numeric, _closing numeric, _notes text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec);
begin
  update bank_reconciliations set statement_opening = coalesce(_opening, statement_opening),
    statement_closing = coalesce(_closing, statement_closing), notes = _notes where id = _rec;
  perform write_audit(r.business_id, 'bank_reconciliation', _rec, 'header_changed',
    jsonb_build_object('opening', r.statement_opening, 'closing', r.statement_closing),
    jsonb_build_object('opening', _opening, 'closing', _closing), null);
end $$;

create or replace function public.bank_rec_add_line(_rec uuid, _date date, _description text, _reference text, _amount numeric, _bank_txn_id text default null, _import_batch text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec); v uuid;
begin
  if coalesce(_amount,0) = 0 then raise exception 'Amount required'; end if;
  insert into bank_statement_lines(reconciliation_id, business_id, txn_date, description, reference, amount, bank_txn_id, import_batch)
    values (_rec, r.business_id, _date, nullif(trim(_description),''), nullif(trim(_reference),''), _amount, nullif(trim(_bank_txn_id),''), _import_batch)
    returning id into v;
  perform write_audit(r.business_id, 'bank_statement_line', v, 'added', null, jsonb_build_object('amount',_amount,'date',_date,'description',_description), null);
  return v;
end $$;

create or replace function public.bank_rec_delete_line(_line uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.bank_statement_lines; r public.bank_reconciliations;
begin
  select * into l from bank_statement_lines where id = _line;
  r := private.bank_rec_guard(l.reconciliation_id);
  if l.posted_entry_id is not null then raise exception 'This line already created an accounting entry; unmatch is not possible — correct the entry instead'; end if;
  delete from bank_statement_lines where id = _line;
  perform write_audit(r.business_id, 'bank_statement_line', _line, 'deleted', to_jsonb(l), null, null);
end $$;

-- candidate system lines for a reconciliation
create or replace function private.bank_rec_candidates(_rec uuid)
returns table(line_id uuid, entry_date date, memo text, source_type text, amount numeric)
language sql stable security definer set search_path = public as $$
  with r as (select * from bank_reconciliations where id = _rec),
  acct as (select private.bank_gl_account(r.business_id, r.payment_account_id) id from r),
  prev as (
    select p.id from bank_reconciliations p, r
    where p.payment_account_id = r.payment_account_id and p.status in ('completed','completed_with_difference')
      and p.period_end < r.period_start order by p.period_end desc limit 1)
  select l.id, e.entry_date, coalesce(l.memo, e.memo), e.source_type, l.debit - l.credit
  from journal_lines l join journal_entries e on e.id = l.entry_id, r, acct
  where l.account_id = acct.id and l.business_id = r.business_id
    and (e.entry_date between r.period_start and r.period_end
         or l.id in (select m.journal_line_id from bank_rec_system_marks m where m.reconciliation_id in (select id from prev))
         or l.id in (select s.matched_line_id from bank_statement_lines s where s.reconciliation_id = _rec))
    and not exists (
      select 1 from bank_statement_lines s join bank_reconciliations o on o.id = s.reconciliation_id
      where s.matched_line_id = l.id and s.status = 'matched' and o.id <> _rec
        and o.status in ('completed','completed_with_difference'))
$$;

create or replace function public.bank_rec_match(_line uuid, _journal_line uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.bank_statement_lines; r public.bank_reconciliations; c record;
begin
  select * into l from bank_statement_lines where id = _line;
  r := private.bank_rec_guard(l.reconciliation_id);
  select * into c from private.bank_rec_candidates(r.id) where line_id = _journal_line;
  if c.line_id is null then raise exception 'That recorded transaction is not available for this account and period'; end if;
  if sign(c.amount) <> sign(l.amount) then raise exception 'Money in can only match money in, and money out only money out'; end if;
  if exists (select 1 from bank_statement_lines where reconciliation_id = r.id and matched_line_id = _journal_line and id <> _line) then
    raise exception 'Already matched to another statement line'; end if;
  update bank_statement_lines set status = 'matched', matched_line_id = _journal_line where id = _line;
  delete from bank_rec_system_marks where reconciliation_id = r.id and journal_line_id = _journal_line;
  perform write_audit(r.business_id, 'bank_statement_line', _line, 'matched', null,
    jsonb_build_object('journal_line', _journal_line, 'bank_amount', l.amount, 'system_amount', c.amount), null);
end $$;

create or replace function public.bank_rec_set_line_status(_line uuid, _status text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.bank_statement_lines; r public.bank_reconciliations;
begin
  if _status not in ('unmatched','ignored','bank_only') then raise exception 'Invalid status'; end if;
  select * into l from bank_statement_lines where id = _line;
  r := private.bank_rec_guard(l.reconciliation_id);
  if l.posted_entry_id is not null then raise exception 'This line already created an accounting entry'; end if;
  update bank_statement_lines set status = _status, matched_line_id = null where id = _line;
  perform write_audit(r.business_id, 'bank_statement_line', _line, 'status_' || _status, jsonb_build_object('status', l.status), jsonb_build_object('status', _status), null);
end $$;

create or replace function public.bank_rec_mark_system(_rec uuid, _journal_line uuid, _on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec);
begin
  if _on then
    if not exists (select 1 from private.bank_rec_candidates(_rec) where line_id = _journal_line) then raise exception 'Not available'; end if;
    insert into bank_rec_system_marks(reconciliation_id, journal_line_id, business_id) values (_rec, _journal_line, r.business_id) on conflict do nothing;
  else
    delete from bank_rec_system_marks where reconciliation_id = _rec and journal_line_id = _journal_line;
  end if;
  perform write_audit(r.business_id, 'bank_reconciliation', _rec, case when _on then 'system_only_marked' else 'system_only_unmarked' end, null, jsonb_build_object('journal_line', _journal_line), null);
end $$;

-- Accountant confirms a bank-only line → accounting entry (bank charge, interest, transfer, other)
create or replace function public.bank_rec_post_line(_line uuid, _kind text, _other_account uuid default null, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l public.bank_statement_lines; r public.bank_reconciliations; bank_acc uuid; other uuid; e uuid; jl uuid; amt numeric; t uuid;
begin
  select * into l from bank_statement_lines where id = _line;
  r := private.bank_rec_guard(l.reconciliation_id);
  if l.status = 'matched' or l.posted_entry_id is not null then raise exception 'Already recorded'; end if;
  amt := abs(l.amount);
  bank_acc := private.bank_gl_account(r.business_id, r.payment_account_id);
  if _kind = 'transfer' then
    if _other_account is null or _other_account = r.payment_account_id
       or not exists (select 1 from payment_accounts where id = _other_account and business_id = r.business_id) then raise exception 'Choose the other account'; end if;
    insert into money_transfers(business_id, from_account_id, to_account_id, amount, transfer_date, note, created_by)
      values (r.business_id, case when l.amount > 0 then _other_account else r.payment_account_id end,
              case when l.amount > 0 then r.payment_account_id else _other_account end, amt, l.txn_date,
              coalesce(_note, l.description, 'Transfer between accounts'), auth.uid()) returning id into t;
    other := private.bank_gl_account(r.business_id, _other_account);
    e := gl_post(r.business_id, l.txn_date, coalesce(_note, l.description, 'Transfer between accounts'), 'money_transfer', t,
      jsonb_build_array(
        jsonb_build_object('account_id', case when l.amount > 0 then bank_acc else other end, 'debit', amt, 'memo', 'Transfer in'),
        jsonb_build_object('account_id', case when l.amount > 0 then other else bank_acc end, 'credit', amt, 'memo', 'Transfer out')));
  else
    if _kind = 'bank_charge' and l.amount < 0 then other := gl_account(r.business_id, '6050', 'Bank charges', 'expense');
    elsif _kind = 'bank_interest' and l.amount > 0 then other := gl_account(r.business_id, '4900', 'Bank interest received', 'revenue');
    elsif _kind = 'other' and l.amount > 0 then other := gl_account(r.business_id, '4950', 'Other income', 'revenue');
    elsif _kind = 'other' and l.amount < 0 then other := gl_account(r.business_id, '6000', 'Running costs', 'expense');
    else raise exception 'This kind does not fit the direction of the money'; end if;
    e := gl_post(r.business_id, l.txn_date, coalesce(_note, l.description, _kind), 'bank_rec_line', l.id,
      jsonb_build_array(
        jsonb_build_object('account_id', case when l.amount > 0 then bank_acc else other end, 'debit', amt),
        jsonb_build_object('account_id', case when l.amount > 0 then other else bank_acc end, 'credit', amt)));
  end if;
  select id into jl from journal_lines where entry_id = e and account_id = bank_acc limit 1;
  update bank_statement_lines set status = 'matched', matched_line_id = jl, posted_entry_id = e, post_kind = _kind where id = _line;
  perform write_audit(r.business_id, 'bank_statement_line', _line, 'posted_' || _kind, null,
    jsonb_build_object('amount', l.amount, 'entry', e, 'other_account', _other_account), _note);
end $$;

-- live view of a reconciliation
create or replace function public.bank_rec_view(_rec uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec, false);
  sys_bal numeric; out_sys numeric; unres_bank numeric; adj_bank numeric; adj_book numeric; acct uuid;
begin
  if r.status <> 'draft' and r.summary is not null then return r.summary || jsonb_build_object('locked', true); end if;
  acct := private.bank_gl_account(r.business_id, r.payment_account_id);
  select coalesce(sum(l.debit - l.credit),0) into sys_bal from journal_lines l join journal_entries e on e.id = l.entry_id
    where l.account_id = acct and e.entry_date <= r.period_end;
  select coalesce(sum(c.amount),0) into out_sys from private.bank_rec_candidates(_rec) c
    where c.entry_date <= r.period_end
      and not exists (select 1 from bank_statement_lines s where s.reconciliation_id = _rec and s.matched_line_id = c.line_id and s.status = 'matched');
  select coalesce(sum(amount),0) into unres_bank from bank_statement_lines where reconciliation_id = _rec and status in ('unmatched','bank_only');
  adj_bank := r.statement_closing + out_sys;
  adj_book := sys_bal + unres_bank;
  return jsonb_build_object(
    'locked', false,
    'system_balance', sys_bal,
    'statement_closing', r.statement_closing,
    'outstanding_system', out_sys,
    'unresolved_bank', unres_bank,
    'adjusted_bank', adj_bank,
    'adjusted_book', adj_book,
    'difference', round(adj_bank - adj_book, 2),
    'statement_lines', coalesce((select jsonb_agg(to_jsonb(s) order by s.txn_date, s.created_at) from bank_statement_lines s where s.reconciliation_id = _rec), '[]'::jsonb),
    'system_lines', coalesce((select jsonb_agg(jsonb_build_object('line_id', c.line_id, 'date', c.entry_date, 'memo', c.memo, 'source_type', c.source_type, 'amount', c.amount,
        'matched', exists (select 1 from bank_statement_lines s where s.reconciliation_id = _rec and s.matched_line_id = c.line_id and s.status = 'matched'),
        'system_only', exists (select 1 from bank_rec_system_marks m where m.reconciliation_id = _rec and m.journal_line_id = c.line_id)) order by c.entry_date)
      from private.bank_rec_candidates(_rec) c where c.entry_date <= r.period_end), '[]'::jsonb)
  );
end $$;

create or replace function public.bank_rec_complete(_rec uuid, _accept_difference boolean default false, _notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec); v jsonb; d numeric; st text; corr record;
begin
  v := public.bank_rec_view(_rec);
  d := (v->>'difference')::numeric;
  if d <> 0 and not _accept_difference then raise exception 'There is still a difference of %', d; end if;
  if d <> 0 and coalesce(trim(_notes),'') = '' then raise exception 'Explain the unresolved difference in the notes'; end if;
  st := case when d = 0 then 'completed' else 'completed_with_difference' end;
  -- system lines not on the statement are carried as outstanding
  insert into bank_rec_system_marks(reconciliation_id, journal_line_id, business_id)
    select _rec, (x->>'line_id')::uuid, r.business_id from jsonb_array_elements(v->'system_lines') x
    where not (x->>'matched')::boolean on conflict do nothing;
  v := public.bank_rec_view(_rec);
  update bank_reconciliations set status = st, system_balance = (v->>'system_balance')::numeric, difference = d,
    notes = coalesce(nullif(trim(_notes),''), notes),
    matched_count = (select count(*) from bank_statement_lines where reconciliation_id = _rec and status = 'matched'),
    unmatched_bank_count = (select count(*) from bank_statement_lines where reconciliation_id = _rec and status in ('unmatched','bank_only')),
    unmatched_system_count = (select count(*) from jsonb_array_elements(v->'system_lines') x where not (x->>'matched')::boolean),
    summary = v, completed_by = auth.uid(), completed_by_name = current_actor_name(), completed_at = now()
  where id = _rec;
  update bank_rec_corrections set new_values = jsonb_build_object('status', st, 'difference', d, 'statement_closing', r.statement_closing, 'system_balance', (v->>'system_balance')::numeric)
    where new_id = _rec;
  perform write_audit(r.business_id, 'bank_reconciliation', _rec, st, null,
    jsonb_build_object('difference', d, 'system_balance', v->>'system_balance', 'statement_closing', r.statement_closing), _notes);
end $$;

-- Correction: original stays (marked superseded), a new draft copy is opened
create or replace function public.bank_rec_correct(_rec uuid, _reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec, false); v uuid;
begin
  if r.status not in ('completed','completed_with_difference') then raise exception 'Only completed reconciliations can be corrected'; end if;
  if coalesce(trim(_reason),'') = '' then raise exception 'A reason is required'; end if;
  insert into bank_reconciliations(business_id, payment_account_id, period_start, period_end, statement_opening, statement_closing, notes, supersedes_id, created_by)
    values (r.business_id, r.payment_account_id, r.period_start, r.period_end, r.statement_opening, r.statement_closing, r.notes, r.id, auth.uid()) returning id into v;
  insert into bank_statement_lines(reconciliation_id, business_id, txn_date, description, reference, amount, bank_txn_id, status, matched_line_id, posted_entry_id, post_kind, import_batch)
    select v, business_id, txn_date, description, reference, amount, bank_txn_id, status, matched_line_id, posted_entry_id, post_kind, import_batch
    from bank_statement_lines where reconciliation_id = r.id;
  update bank_reconciliations set status = 'superseded' where id = r.id;
  insert into bank_rec_corrections(business_id, original_id, new_id, reason, original_values, actor, actor_name)
    values (r.business_id, r.id, v, _reason, jsonb_build_object('status', r.status, 'difference', r.difference, 'statement_closing', r.statement_closing, 'system_balance', r.system_balance),
      auth.uid(), current_actor_name());
  perform write_audit(r.business_id, 'bank_reconciliation', r.id, 'correction_opened', jsonb_build_object('status', r.status), jsonb_build_object('new_id', v), _reason);
  return v;
end $$;

create or replace function public.bank_rec_delete_draft(_rec uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec);
begin
  if r.supersedes_id is not null then raise exception 'A correction draft cannot be deleted'; end if;
  if exists (select 1 from bank_statement_lines where reconciliation_id = _rec and posted_entry_id is not null) then
    raise exception 'This draft already created accounting entries'; end if;
  delete from bank_reconciliations where id = _rec;
  perform write_audit(r.business_id, 'bank_reconciliation', _rec, 'draft_deleted', to_jsonb(r), null, null);
end $$;

create or replace function public.bank_account_update(_account uuid, _bank_name text, _account_number text, _currency text)
returns void language plpgsql security definer set search_path = public as $$
declare b uuid := current_business_id();
begin
  if not is_manager() or private.org_type_of(b) <> 'school' then raise exception 'Not allowed'; end if;
  update payment_accounts set bank_name = nullif(trim(_bank_name),''), account_number = nullif(trim(_account_number),''), currency = nullif(trim(_currency),'')
    where id = _account and business_id = b;
end $$;

create or replace function public.bank_account_balances()
returns table(account_id uuid, balance numeric) language sql stable security definer set search_path = public as $$
  select pa.id, coalesce((select sum(l.debit - l.credit) from journal_lines l join gl_accounts g on g.id = l.account_id where g.payment_account_id = pa.id),0)
  from payment_accounts pa where pa.business_id = current_business_id() and is_manager()
$$;

revoke all on function private.bank_rec_guard(uuid,boolean), private.bank_gl_account(uuid,uuid), private.bank_rec_candidates(uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['record_money_transfer(uuid,uuid,numeric,date,text)','bank_rec_start(uuid,date,date,numeric,numeric)','bank_rec_update_header(uuid,numeric,numeric,text)',
    'bank_rec_add_line(uuid,date,text,text,numeric,text,text)','bank_rec_delete_line(uuid)','bank_rec_match(uuid,uuid)','bank_rec_set_line_status(uuid,text)',
    'bank_rec_mark_system(uuid,uuid,boolean)','bank_rec_post_line(uuid,text,uuid,text)','bank_rec_view(uuid)','bank_rec_complete(uuid,boolean,text)',
    'bank_rec_correct(uuid,text)','bank_rec_delete_draft(uuid)','bank_account_update(uuid,text,text,text)','bank_account_balances()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;