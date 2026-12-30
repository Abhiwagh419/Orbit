-- Apply after 022. Rollback: supabase/rollback/023_leave_ledger.down.sql
begin;
create table public.leave_policies (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, leave_type_id uuid not null, name text not null check (btrim(name) <> ''),
  frequency text not null check (frequency in ('MONTHLY','QUARTERLY','ANNUAL')), amount numeric(6,2) not null check (amount > 0),
  max_balance numeric(6,2) check (max_balance > 0), allow_negative boolean not null default false, employment_types text[],
  starts_on date not null, ends_on date check (ends_on >= starts_on), active boolean not null default true,
  foreign key (organization_id, leave_type_id) references public.leave_types (organization_id, id));
create unique index one_active_policy on public.leave_policies (organization_id, leave_type_id) where active;
create table public.leave_ledger (
  id bigint generated always as identity primary key, organization_id uuid not null, employee_id uuid not null, leave_type_id uuid not null,
  kind text not null check (kind in ('OPENING_BALANCE','ACCRUAL','LEAVE_DEDUCTION','REVERSAL','ADJUSTMENT')),
  amount numeric(8,2) not null check (amount <> 0 or kind = 'ACCRUAL'), effective_on date not null default current_date,
  request_id uuid references public.leave_requests(id), note text not null default '', created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  foreign key (organization_id, employee_id) references public.employee_records (organization_id, id),
  foreign key (organization_id, leave_type_id) references public.leave_types (organization_id, id));
create unique index one_opening on public.leave_ledger (employee_id, leave_type_id) where kind = 'OPENING_BALANCE';
create unique index one_accrual on public.leave_ledger (employee_id, leave_type_id, effective_on) where kind = 'ACCRUAL';
create unique index one_per_request on public.leave_ledger (request_id, kind) where request_id is not null;

create function public.guard_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'LEDGER_IMMUTABLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || new.leave_type_id::text, 0));
  if new.amount < 0 and not exists (select 1 from public.leave_policies where leave_type_id = new.leave_type_id and active and allow_negative)
     and new.amount + (select coalesce(sum(amount), 0) from public.leave_ledger where employee_id = new.employee_id and leave_type_id = new.leave_type_id) < 0 then
    raise exception 'INSUFFICIENT_BALANCE'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.leave_ledger for each row execute function public.guard_ledger();

-- Runs in the approval's transaction: no balance, no approval. Types without a policy are not tracked.
create function public.post_leave() returns trigger language plpgsql security definer set search_path = '' as $$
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
create trigger post_leave after update of status on public.leave_requests for each row execute function public.post_leave();

-- Safe to rerun. Credits whole periods that start on or after both the policy start and joining date.
create function public.run_leave_accrual(p_org uuid, p_as_of date) returns integer language plpgsql security definer set search_path = '' as $$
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
create trigger audit_change after insert or update on public.leave_policies for each row execute function public.audit_org_change();
create trigger audit_change after insert on public.leave_ledger for each row execute function public.audit_org_change();
revoke execute on function public.guard_ledger(), public.post_leave(), public.run_leave_accrual(uuid, date) from public, anon;
grant execute on function public.run_leave_accrual(uuid, date) to authenticated;
alter table public.leave_policies enable row level security;
alter table public.leave_ledger enable row level security;
revoke all on public.leave_policies, public.leave_ledger from anon, authenticated;
grant select on public.leave_policies, public.leave_ledger to authenticated;
grant insert (organization_id, leave_type_id, name, frequency, amount, max_balance, allow_negative, employment_types, starts_on, ends_on),
  update (name, amount, max_balance, allow_negative, ends_on, active) on public.leave_policies to authenticated;
grant insert (organization_id, employee_id, leave_type_id, kind, amount, effective_on, note) on public.leave_ledger to authenticated;
create policy read_policies on public.leave_policies for select to authenticated using (public.org_role(organization_id) is not null);
create policy write_policies on public.leave_policies for all to authenticated
  using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER')) with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy read_ledger on public.leave_ledger for select to authenticated using (exists (select 1 from public.employee_records e where e.id = employee_id));
create policy add_ledger on public.leave_ledger for insert to authenticated with check (
  public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER') and kind in ('OPENING_BALANCE','ADJUSTMENT')
  and not exists (select 1 from public.employee_records e where e.id = employee_id and e.user_id = auth.uid()));
commit;
