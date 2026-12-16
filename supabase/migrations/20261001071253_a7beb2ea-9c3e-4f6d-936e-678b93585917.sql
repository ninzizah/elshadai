create or replace function public.bank_rec_import_lines(_rec uuid, _lines jsonb, _dry boolean default true, _skip int[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.bank_reconciliations := private.bank_rec_guard(_rec);
  e jsonb; i int := 0; dupes int[] := '{}'; n int := 0; batch text := 'imp-' || to_char(now(),'YYYYMMDDHH24MISS'); v uuid;
  d date; a numeric; ref text; descr text; txn text;
begin
  if jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) > 5000 then raise exception 'Invalid statement'; end if;
  for e in select * from jsonb_array_elements(_lines) loop
    d := (e->>'date')::date; a := (e->>'amount')::numeric;
    ref := nullif(trim(e->>'reference'),''); descr := nullif(trim(e->>'description'),''); txn := nullif(trim(e->>'txn'),'');
    if exists (select 1 from bank_statement_lines s join bank_reconciliations o on o.id = s.reconciliation_id
        where o.payment_account_id = r.payment_account_id and o.business_id = r.business_id
          and ((txn is not null and s.bank_txn_id = txn)
            or (s.txn_date = d and s.amount = a and coalesce(s.reference,'') = coalesce(ref,'') and coalesce(s.description,'') = coalesce(descr,'')))) then
      dupes := dupes || i;
    elsif not _dry and not (i = any(_skip)) and coalesce(a,0) <> 0 then
      insert into bank_statement_lines(reconciliation_id, business_id, txn_date, description, reference, amount, bank_txn_id, import_batch)
        values (_rec, r.business_id, d, descr, ref, a, txn, batch);
      n := n + 1;
    end if;
    i := i + 1;
  end loop;
  if not _dry then
    perform write_audit(r.business_id, 'bank_reconciliation', _rec, 'statement_imported', null, jsonb_build_object('batch',batch,'lines',n,'duplicates_skipped',coalesce(array_length(dupes,1),0)), null);
  end if;
  return jsonb_build_object('duplicates', to_jsonb(dupes), 'inserted', n, 'batch', batch);
end $$;
revoke all on function public.bank_rec_import_lines(uuid,jsonb,boolean,int[]) from public, anon;
grant execute on function public.bank_rec_import_lines(uuid,jsonb,boolean,int[]) to authenticated;