-- Apply after 024. Existing policies stay on CALENDAR_DAYS.
begin;
alter table public.leave_policies
  add column deduction text not null default 'CALENDAR_DAYS' check (deduction in ('CALENDAR_DAYS','WORKING_DAYS','SCHEDULED_WORKDAYS')),
  add column unscheduled_fallback text not null default 'REJECT' check (unscheduled_fallback in ('REJECT','WORKING_DAYS')),
  add column work_days smallint[] check (work_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  add column exclude_holidays boolean not null default false,
  add constraint work_days_needed check ((deduction <> 'WORKING_DAYS' and unscheduled_fallback <> 'WORKING_DAYS') or coalesce(cardinality(work_days), 0) > 0);
grant insert (deduction, unscheduled_fallback, work_days, exclude_holidays), update (deduction, unscheduled_fallback, work_days, exclude_holidays) on public.leave_policies to authenticated;

create table public.org_holidays (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), department_id uuid,
  holiday_date date not null, name text not null check (btrim(name) <> ''), description text not null default '', active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  foreign key (organization_id, department_id) references public.departments (organization_id, id));
create unique index one_holiday on public.org_holidays (organization_id, holiday_date, coalesce(department_id, '00000000-0000-0000-0000-000000000000'));
create trigger audit_change after insert or update on public.org_holidays for each row execute function public.audit_org_change();
alter table public.org_holidays enable row level security;
revoke all on public.org_holidays from anon, authenticated;
grant select on public.org_holidays to authenticated;
grant insert (organization_id, department_id, holiday_date, name, description), update (name, description, active) on public.org_holidays to authenticated;
create policy read_holidays on public.org_holidays for select to authenticated using (public.org_role(organization_id) is not null);
create policy write_holidays on public.org_holidays for all to authenticated
  using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER')) with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));

create function public.leave_days(p_org uuid, p_employee uuid, p_type uuid, p_from date, p_to date) returns numeric language plpgsql stable security definer set search_path = '' as $$
declare p record; method text; months text[]; worked date[]; total numeric;
begin
  select deduction, unscheduled_fallback, work_days, exclude_holidays into p from public.leave_policies
    where organization_id = p_org and leave_type_id = p_type order by active desc limit 1;
  if not found then return p_to - p_from + 1; end if;
  method := p.deduction;
  if method = 'SCHEDULED_WORKDAYS' then
    -- Latest published roster per month, from the organization that owns the roster.
    with w as (select payload from public.workspace_state where exists (select 1 from public.legacy_workspace_owner where organization_id = p_org)),
    candidates as (select t.v, t.n from w, jsonb_array_elements(coalesce(w.payload->'versions', '[]')) with ordinality t(v, n)
      union all select w.payload->'roster', 1000000000 from w),
    latest as (select distinct on (v->>'month') v from candidates where v->>'status' = 'PUBLISHED' order by v->>'month', n desc),
    ids as (select e->>'id' as id from w, jsonb_array_elements(w.payload #> '{data,employees}') e, public.employee_records r
      where r.id = p_employee and (exists (select 1 from public.roster_identity m where m.employee_id = r.id and m.roster_employee_id = e->>'id')
        or (upper(btrim(e->>'code')) = r.employee_code and not exists (select 1 from public.roster_identity m where m.organization_id = p_org and (m.employee_id = r.id or m.roster_employee_id = e->>'id')))))
    select coalesce((select array_agg(v->>'month') from latest), '{}'), coalesce((select array_agg((a->>'date')::date) from latest, jsonb_array_elements(latest.v->'assignments') a where a->>'employeeId' in (select id from ids)), '{}'),
      (select count(*) from ids) into months, worked, total;
    if total <> 1 or exists (select 1 from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d where not (to_char(d, 'YYYY-MM') = any (months))) then
      if p.unscheduled_fallback = 'REJECT' then raise exception 'ROSTER_NOT_PUBLISHED'; end if;
      method := p.unscheduled_fallback;
    end if;
  end if;
  select count(*) into total from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g(d)
  where (method <> 'WORKING_DAYS' or extract(isodow from d)::smallint = any (p.work_days))
    and (method <> 'SCHEDULED_WORKDAYS' or d::date = any (worked))
    and not (p.exclude_holidays and exists (select 1 from public.org_holidays h join public.employee_records r on r.id = p_employee
      where h.organization_id = p_org and h.active and h.holiday_date = d::date and (h.department_id is null or h.department_id = r.department_id)));
  return total;
end $$;
revoke execute on function public.leave_days(uuid, uuid, uuid, date, date) from public, anon, authenticated;
create or replace function public.post_leave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'APPROVED' and old.status <> 'APPROVED' and exists (select 1 from public.leave_types where id = new.leave_type_id and tracking <> 'UNTRACKED') then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    values (new.organization_id, new.employee_id, new.leave_type_id, 'LEAVE_DEDUCTION', -public.leave_days(new.organization_id, new.employee_id, new.leave_type_id, new.start_date, new.end_date), new.start_date, new.id);
  elsif old.status = 'APPROVED' and new.status = 'CANCELLED' then
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id)
    select organization_id, employee_id, leave_type_id, 'REVERSAL', -amount, current_date, request_id
    from public.leave_ledger where request_id = new.id and kind = 'LEAVE_DEDUCTION' and amount <> 0;
  end if;
  return null;
end $$;
create or replace function public.reconcile_leave(p_request uuid, p_deduct boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r public.leave_requests;
begin
  select * into r from public.leave_requests where id = p_request and status = 'APPROVED' for update;
  if r.id is null or coalesce(public.org_role(r.organization_id) not in ('ORG_ADMIN','HR_MANAGER'), true)
     or exists (select 1 from public.employee_records where id = r.employee_id and user_id = auth.uid()) then raise exception 'NOT_ALLOWED'; end if;
  insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, request_id, note)
  values (r.organization_id, r.employee_id, r.leave_type_id, 'LEAVE_DEDUCTION', case when p_deduct then -public.leave_days(r.organization_id, r.employee_id, r.leave_type_id, r.start_date, r.end_date) else 0 end,
    r.start_date, r.id, case when p_deduct then 'Reconciled' else 'Already in opening balance' end);
end $$;
commit;
