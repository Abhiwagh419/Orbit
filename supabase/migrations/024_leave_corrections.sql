-- Apply after 023. Existing leave types become TRACKED: set untracked ones explicitly.
begin;
alter table public.leave_types add column tracking text not null default 'TRACKED' check (tracking in ('TRACKED','UNTRACKED','DISABLED'));
grant update (tracking) on public.leave_types to authenticated;
create policy edit_types on public.leave_types for update to authenticated
  using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER')) with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
alter table public.leave_policies add column prorate boolean not null default false;
grant insert (prorate), update (prorate, frequency, starts_on, employment_types) on public.leave_policies to authenticated;
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.leave_ledger'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%amount%';
  execute format('alter table public.leave_ledger drop constraint %I', c);
end $$;
alter table public.leave_ledger add constraint ledger_amount check (amount <> 0 or kind in ('ACCRUAL','LEAVE_DEDUCTION'));

create or replace function public.guard_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'LEDGER_IMMUTABLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || new.leave_type_id::text, 0));
  if new.amount < 0 and not exists (select 1 from public.leave_policies where organization_id = new.organization_id and leave_type_id = new.leave_type_id and active and allow_negative)
     and new.amount + (select coalesce(sum(amount), 0) from public.leave_ledger where organization_id = new.organization_id and employee_id = new.employee_id and leave_type_id = new.leave_type_id) < 0 then
    raise exception 'INSUFFICIENT_BALANCE'; end if;
  return new;
end $$;
create or replace function public.post_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'APPROVED' and old.status <> 'APPROVED' and exists (select 1 from public.leave_types where id = new.leave_type_id and tracking <> 'UNTRACKED') then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    values (new.organization_id, new.employee_id, new.leave_type_id, 'LEAVE_DEDUCTION', -(new.end_date - new.start_date + 1), new.start_date, new.id);
  elsif old.status = 'APPROVED' and new.status = 'CANCELLED' then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    select organization_id, employee_id, leave_type_id, 'REVERSAL', -amount, current_date, request_id
    from public.leave_ledger where request_id = new.id and kind = 'LEAVE_DEDUCTION' and amount <> 0;
  end if;
  return null;
end $$;
create function public.block_disabled_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.leave_types where id = new.leave_type_id and tracking = 'DISABLED') then raise exception 'LEAVE_TYPE_DISABLED'; end if;
  return new;
end $$;
create trigger block_disabled before insert on public.leave_requests for each row execute function public.block_disabled_leave();
-- A new frequency must start after what was already granted, or periods would be credited twice.
create function public.guard_policy() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.frequency <> old.frequency and exists (select 1 from public.leave_ledger where leave_type_id = old.leave_type_id and kind = 'ACCRUAL'
      and new.starts_on < effective_on + case old.frequency when 'MONTHLY' then interval '1 month' when 'QUARTERLY' then interval '3 months' else interval '1 year' end) then
    raise exception 'FREQUENCY_CHANGE_OVERLAPS_ACCRUALS'; end if;
  return new;
end $$;
create trigger guard_policy before update on public.leave_policies for each row execute function public.guard_policy();

-- For leave approved without a deduction. The unique request index allows one decision only.
create function public.reconcile_leave(p_request uuid, p_deduct boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests;
begin
  select * into r from public.leave_requests where id = p_request and status = 'APPROVED' for update;
  if r.id is null or coalesce(public.org_role(r.organization_id) not in ('ORG_ADMIN','HR_MANAGER'), true)
     or exists (select 1 from public.employee_records where id = r.employee_id and user_id = auth.uid()) then raise exception 'NOT_ALLOWED'; end if;
  insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id, note)
  values (r.organization_id, r.employee_id, r.leave_type_id, 'LEAVE_DEDUCTION', case when p_deduct then -(r.end_date - r.start_date + 1) else 0 end,
    r.start_date, r.id, case when p_deduct then 'Reconciled' else 'Already in opening balance' end);
end $$;

create or replace function public.run_leave_accrual(p_org uuid, p_as_of date) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; credited integer := 0; n integer; due numeric;
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  if p_as_of > current_date then raise exception 'FUTURE_ACCRUAL'; end if;
  for r in
    select e.id as employee_id, p.leave_type_id, p.amount, p.max_balance, g::date as period, (g + s.step)::date as upto, b.begins
    from public.leave_policies p
    join public.leave_types t on t.id = p.leave_type_id and t.tracking = 'TRACKED'
    join public.employee_records e on e.organization_id = p.organization_id
    cross join lateral (select case p.frequency when 'MONTHLY' then interval '1 month' when 'QUARTERLY' then interval '3 months' else interval '1 year' end as step) s
    cross join lateral (select greatest(p.starts_on, coalesce(e.joined_on, p.starts_on)) as begins) b
    cross join lateral generate_series(
      date_trunc(case p.frequency when 'MONTHLY' then 'month' when 'QUARTERLY' then 'quarter' else 'year' end, p.starts_on::timestamp),
      least(p_as_of, coalesce(p.ends_on, p_as_of))::timestamp, s.step) g
    where p.organization_id = p_org and p.active and (p.employment_types is null or e.employment_type = any (p.employment_types))
      and (g::date >= b.begins or (p.prorate and (g + s.step)::date > b.begins))
      and greatest(g::date, b.begins) <= p_as_of and public.employee_status_on(e.id, greatest(g::date, b.begins)) = 'ACTIVE'
    order by e.id, p.leave_type_id, g
  loop
    perform pg_advisory_xact_lock(hashtextextended(r.employee_id::text || r.leave_type_id::text, 0));
    due := case when r.begins > r.period then round(r.amount * (r.upto - r.begins) / (r.upto - r.period), 2) else r.amount end;
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on)
    values (p_org, r.employee_id, r.leave_type_id, 'ACCRUAL', greatest(0, least(due, coalesce(r.max_balance - (select coalesce(sum(amount), 0)
      from public.leave_ledger where employee_id = r.employee_id and leave_type_id = r.leave_type_id), due))), r.period)
    on conflict do nothing;
    get diagnostics n = row_count; credited := credited + n;
  end loop;
  return credited;
end $$;
revoke execute on function public.block_disabled_leave(), public.guard_policy(), public.reconcile_leave(uuid, boolean) from public, anon;
grant execute on function public.reconcile_leave(uuid, boolean) to authenticated;
commit;
