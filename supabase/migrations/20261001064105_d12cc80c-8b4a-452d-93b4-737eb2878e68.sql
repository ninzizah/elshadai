create extension if not exists pgcrypto with schema extensions;

create table public.parent_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  full_name text not null,
  phone text not null,
  relationship text,
  user_id uuid,
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  language public.language_code not null default 'en',
  code_hash text,
  code_expires_at timestamptz,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  activated_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, phone)
);
create index on public.parent_accounts(phone);
create index on public.parent_accounts(user_id);

create table public.parent_students (
  parent_id uuid not null references public.parent_accounts(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (parent_id, student_id)
);

create table public.parent_code_events (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references public.parent_accounts(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  event text not null,
  actor uuid,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.parent_accounts to authenticated;
grant select, insert, delete on public.parent_students to authenticated;
grant select on public.parent_code_events to authenticated;
grant all on public.parent_accounts, public.parent_students, public.parent_code_events to service_role;

alter table public.parent_accounts enable row level security;
alter table public.parent_students enable row level security;
alter table public.parent_code_events enable row level security;

create policy "Org type gate" on public.parent_accounts as restrictive for all to authenticated
  using (private.org_type_of(business_id) = 'school') with check (private.org_type_of(business_id) = 'school');
create policy "Org type gate" on public.parent_students as restrictive for all to authenticated
  using (private.org_type_of(business_id) = 'school') with check (private.org_type_of(business_id) = 'school');
create policy "Org type gate" on public.parent_code_events as restrictive for all to authenticated
  using (private.org_type_of(business_id) = 'school');

create policy "school managers manage parents" on public.parent_accounts for all to authenticated
  using (business_id = current_business_id() and is_manager())
  with check (business_id = current_business_id() and is_manager());
create policy "school managers manage parent links" on public.parent_students for all to authenticated
  using (business_id = current_business_id() and is_manager())
  with check (business_id = current_business_id() and is_manager()
    and exists (select 1 from public.students s where s.id = student_id and s.business_id = parent_students.business_id)
    and exists (select 1 from public.parent_accounts p where p.id = parent_id and p.business_id = parent_students.business_id));
create policy "school managers read code events" on public.parent_code_events for select to authenticated
  using (business_id = current_business_id() and is_manager());

create trigger parent_accounts_updated before update on public.parent_accounts
  for each row execute function public.tg_set_updated_at();

-- Managers cannot write code fields directly; only via functions
create or replace function private.parent_protect_fields() returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('app.parent_fn', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.code_hash := null; new.code_expires_at := null; new.user_id := null;
      new.status := 'pending'; new.failed_attempts := 0; new.locked_until := null; new.activated_at := null;
    else
      new.code_hash := old.code_hash; new.code_expires_at := old.code_expires_at; new.user_id := old.user_id;
      new.failed_attempts := old.failed_attempts; new.locked_until := old.locked_until; new.activated_at := old.activated_at;
      new.phone := case when old.user_id is null then new.phone else old.phone end;
      if new.status = 'active' and old.status <> 'active' and old.user_id is null then new.status := old.status; end if;
    end if;
  end if;
  return new;
end $$;
create trigger parent_accounts_protect before insert or update on public.parent_accounts
  for each row execute function private.parent_protect_fields();

-- School: issue a one-time code (returned once, stored hashed)
create or replace function public.parent_issue_code(_parent_id uuid, _valid_hours int default 72)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare p public.parent_accounts; code text;
begin
  select * into p from public.parent_accounts where id = _parent_id;
  if p.id is null or p.business_id <> current_business_id() or not is_manager()
     or private.org_type_of(p.business_id) <> 'school' then raise exception 'Not allowed'; end if;
  code := lpad((('x'||encode(gen_random_bytes(4),'hex'))::bit(32)::bigint % 100000000)::text, 8, '0');
  perform set_config('app.parent_fn','on',true);
  update public.parent_accounts set code_hash = encode(digest(code,'sha256'),'hex'),
    code_expires_at = now() + make_interval(hours => greatest(1, least(coalesce(_valid_hours,72), 720))),
    failed_attempts = 0, locked_until = null,
    status = case when status = 'disabled' then 'disabled' else status end
  where id = _parent_id;
  insert into public.parent_code_events(parent_id, business_id, event, actor) values (p.id, p.business_id, 'code_issued', auth.uid());
  return code;
end $$;

create or replace function public.parent_revoke_code(_parent_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.parent_accounts;
begin
  select * into p from public.parent_accounts where id = _parent_id;
  if p.id is null or p.business_id <> current_business_id() or not is_manager() then raise exception 'Not allowed'; end if;
  perform set_config('app.parent_fn','on',true);
  update public.parent_accounts set code_hash = null, code_expires_at = null where id = _parent_id;
  insert into public.parent_code_events(parent_id, business_id, event, actor) values (p.id, p.business_id, 'code_revoked', auth.uid());
end $$;

-- School: reset PIN = back to pending (old PIN stops working at next sign-in check) + new code
create or replace function public.parent_reset_pin(_parent_id uuid, _valid_hours int default 72)
returns text language plpgsql security definer set search_path = public as $$
declare p public.parent_accounts;
begin
  select * into p from public.parent_accounts where id = _parent_id;
  if p.id is null or p.business_id <> current_business_id() or not is_manager() then raise exception 'Not allowed'; end if;
  perform set_config('app.parent_fn','on',true);
  update public.parent_accounts set status = 'pending' where id = _parent_id and status <> 'disabled';
  insert into public.parent_code_events(parent_id, business_id, event, actor) values (p.id, p.business_id, 'pin_reset', auth.uid());
  return public.parent_issue_code(_parent_id, _valid_hours);
end $$;

-- Server only: verify code for activation (counts failures, locks after 5)
create or replace function public.parent_verify_code(_phone text, _code text)
returns table(parent_id uuid, existing_user uuid) language plpgsql security definer set search_path = public, extensions as $$
declare p public.parent_accounts; ok_ids uuid[] := '{}'; h text := encode(digest(_code,'sha256'),'hex');
begin
  perform set_config('app.parent_fn','on',true);
  for p in select * from public.parent_accounts where phone = _phone and status <> 'disabled' and code_hash is not null loop
    if p.locked_until is not null and p.locked_until > now() then continue; end if;
    if p.code_hash = h and p.code_expires_at > now() then
      ok_ids := ok_ids || p.id;
    else
      update public.parent_accounts set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else locked_until end
      where id = p.id;
      insert into public.parent_code_events(parent_id, business_id, event) values (p.id, p.business_id, 'code_failed');
    end if;
  end loop;
  return query select pa.id, (select x.user_id from public.parent_accounts x where x.phone = _phone and x.user_id is not null limit 1)
    from public.parent_accounts pa where pa.id = any(ok_ids);
end $$;

create or replace function public.parent_complete_activation(_parent_id uuid, _user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare p public.parent_accounts;
begin
  perform set_config('app.parent_fn','on',true);
  update public.parent_accounts set user_id = _user_id, status = 'active', code_hash = null, code_expires_at = null,
    failed_attempts = 0, locked_until = null, activated_at = coalesce(activated_at, now())
  where id = _parent_id returning * into p;
  -- old PIN is replaced, so other active accounts for this phone stay valid with the new PIN
  insert into public.parent_code_events(parent_id, business_id, event) values (p.id, p.business_id, 'activated');
end $$;

-- Server only: sign-in lock check and failure counting
create or replace function public.parent_login_state(_phone text)
returns table(user_id uuid, locked boolean) language sql security definer set search_path = public as $$
  select max(user_id::text)::uuid, bool_or(locked_until is not null and locked_until > now())
  from public.parent_accounts where phone = _phone and status = 'active' and user_id is not null
$$;
create or replace function public.parent_login_result(_phone text, _ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.parent_fn','on',true);
  if _ok then
    update public.parent_accounts set failed_attempts = 0, locked_until = null where phone = _phone;
  else
    update public.parent_accounts set failed_attempts = failed_attempts + 1,
      locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' else locked_until end
    where phone = _phone and status = 'active';
  end if;
end $$;

revoke all on function public.parent_verify_code(text,text), public.parent_complete_activation(uuid,uuid),
  public.parent_login_state(text), public.parent_login_result(text,boolean) from public, anon, authenticated;
grant execute on function public.parent_verify_code(text,text), public.parent_complete_activation(uuid,uuid),
  public.parent_login_state(text), public.parent_login_result(text,boolean) to service_role;
revoke all on function public.parent_issue_code(uuid,int), public.parent_revoke_code(uuid), public.parent_reset_pin(uuid,int) from public, anon;
grant execute on function public.parent_issue_code(uuid,int), public.parent_revoke_code(uuid), public.parent_reset_pin(uuid,int) to authenticated;

-- Parent portal reads: only active accounts, only linked children
create or replace function public.parent_is_parent() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.parent_accounts where user_id = auth.uid() and status = 'active')
$$;

create or replace function public.parent_my_children()
returns table(student_id uuid, full_name text, class_name text, student_code text, school_name text, currency text, balance numeric)
language sql stable security definer set search_path = public as $$
  select distinct s.id, s.full_name, s.class_name, s.student_code, b.name, b.currency::text,
    coalesce((select sum(case when f.kind = 'discount' then -f.amount else f.amount end) from public.student_fees f where f.student_id = s.id and f.voided_at is null),0)
    - coalesce((select sum(sp.amount) from public.student_payments sp where sp.student_id = s.id and sp.voided_at is null),0)
  from public.parent_accounts pa
  join public.parent_students ps on ps.parent_id = pa.id
  join public.students s on s.id = ps.student_id and s.business_id = pa.business_id
  join public.businesses b on b.id = s.business_id and b.org_type = 'school'
  where pa.user_id = auth.uid() and pa.status = 'active'
$$;

create or replace function public.parent_child_account(_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.students; b public.businesses;
begin
  select st.* into s from public.students st
    join public.parent_students ps on ps.student_id = st.id
    join public.parent_accounts pa on pa.id = ps.parent_id and pa.business_id = st.business_id
    where st.id = _student_id and pa.user_id = auth.uid() and pa.status = 'active' limit 1;
  if s.id is null then raise exception 'Not found'; end if;
  select * into b from public.businesses where id = s.business_id;
  return jsonb_build_object(
    'student', jsonb_build_object('id', s.id, 'full_name', s.full_name, 'class_name', s.class_name, 'student_code', s.student_code),
    'school', jsonb_build_object('name', b.name, 'phone', b.phone, 'currency', b.currency),
    'fees', coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'kind',f.kind,'term',f.term,'description',f.description,'amount',f.amount,'due_date',f.due_date,'date',f.created_at) order by f.created_at)
      from public.student_fees f where f.student_id = s.id and f.voided_at is null), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'method',p.method,'receipt_no',p.receipt_no,'paid_on',p.paid_on,'account',a.name,'created_at',p.created_at) order by p.paid_on, p.created_at)
      from public.student_payments p left join public.payment_accounts a on a.id = p.payment_account_id where p.student_id = s.id and p.voided_at is null), '[]'::jsonb)
  );
end $$;

create or replace function public.parent_set_language(_lang public.language_code)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.parent_fn','on',true);
  update public.parent_accounts set language = _lang where user_id = auth.uid();
  insert into public.user_preferences(user_id, language) values (auth.uid(), _lang)
    on conflict (user_id) do update set language = excluded.language, updated_at = now();
end $$;

revoke all on function public.parent_is_parent(), public.parent_my_children(), public.parent_child_account(uuid), public.parent_set_language(public.language_code) from public, anon;
grant execute on function public.parent_is_parent(), public.parent_my_children(), public.parent_child_account(uuid), public.parent_set_language(public.language_code) to authenticated;