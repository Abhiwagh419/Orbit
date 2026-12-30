-- Keeps the relaxed amount check, because reconciled zero entries cannot be deleted.
begin;
create or replace function public.guard_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'LEDGER_IMMUTABLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || new.leave_type_id::text, 0));
  if new.amount < 0 and not exists (select 1 from public.leave_policies where leave_type_id = new.leave_type_id and active and allow_negative)
     and new.amount + (select coalesce(sum(amount), 0) from public.leave_ledger where employee_id = new.employee_id and leave_type_id = new.leave_type_id) < 0 then
    raise exception 'INSUFFICIENT_BALANCE'; end if;
  return new;
end $$;
create or replace function public.post_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'APPROVED' and old.status <> 'APPROVED' and exists (select 1 from public.leave_policies where leave_type_id = new.leave_type_id) then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    values (new.organization_id, new.employee_id, new.leave_type_id, 'LEAVE_DEDUCTION', -(new.end_date - new.start_date + 1), new.start_date, new.id);
  elsif old.status = 'APPROVED' and new.status = 'CANCELLED' then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    select organization_id, employee_id, leave_type_id, 'REVERSAL', -amount, current_date, request_id
    from public.leave_ledger where request_id = new.id and kind = 'LEAVE_DEDUCTION';
  end if;
  return null;
end $$;
create or replace function public.run_leave_accrual(p_org uuid, p_as_of date) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; credited integer := 0; n integer;
begin
  if coalesce(public.org_role(p_org) not in ('ORG_ADMIN','HR_MANAGER'), true) then raise exception 'NOT_ALLOWED'; end if;
  if p_as_of > current_date then raise exception 'FUTURE_ACCRUAL'; end if;
  for r in
    select e.id as employee_id, p.leave_type_id, p.amount, p.max_balance, g::date as period
    from public.leave_policies p join public.employee_records e on e.organization_id = p.organization_id
    cross join lateral generate_series(
      date_trunc(case p.frequency when 'MONTHLY' then 'month' when 'QUARTERLY' then 'quarter' else 'year' end, p.starts_on::timestamp),
      least(p_as_of, coalesce(p.ends_on, p_as_of))::timestamp,
      case p.frequency when 'MONTHLY' then interval '1 month' when 'QUARTERLY' then interval '3 months' else interval '1 year' end) g
    where p.organization_id = p_org and p.active and g::date >= greatest(p.starts_on, coalesce(e.joined_on, p.starts_on))
      and (p.employment_types is null or e.employment_type = any (p.employment_types))
      and public.employee_status_on(e.id, g::date) = 'ACTIVE'
    order by g
  loop
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on)
    values (p_org, r.employee_id, r.leave_type_id, 'ACCRUAL', greatest(0, least(r.amount, coalesce(r.max_balance - (select coalesce(sum(amount), 0)
      from public.leave_ledger where employee_id = r.employee_id and leave_type_id = r.leave_type_id), r.amount))), r.period)
    on conflict do nothing;
    get diagnostics n = row_count; credited := credited + n;
  end loop;
  return credited;
end $$;
drop trigger block_disabled on public.leave_requests;
drop trigger guard_policy on public.leave_policies;
drop function public.block_disabled_leave(), public.guard_policy(), public.reconcile_leave(uuid, boolean);
drop policy edit_types on public.leave_types;
alter table public.leave_types drop column tracking;
alter table public.leave_policies drop column prorate;
commit;
