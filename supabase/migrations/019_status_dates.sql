-- Additive, apply after 018. Rollback: supabase/rollback/019_status_dates.down.sql
begin;
alter table public.employee_records add column status_since date not null default current_date;
update public.employee_records set status_since = updated_at::date;
alter table public.employee_history add column effective_on date;
update public.employee_history set effective_on = changed_at::date;
grant insert (status_since), update (status_since) on public.employee_records to authenticated;
create function public.stamp_status() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> old.status and new.status_since = old.status_since then new.status_since := current_date; end if;
  return new;
end $$;
create trigger stamp_status before update on public.employee_records for each row execute function public.stamp_status();
create or replace function public.record_employee_history() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (new.department_id, new.designation, new.status, new.manager_id, new.status_since)
      is distinct from (old.department_id, old.designation, old.status, old.manager_id, old.status_since) then
    insert into public.employee_history (organization_id, employee_id, department_id, designation, status, manager_id, changed_by, effective_on)
    values (new.organization_id, new.id, new.department_id, new.designation, new.status, new.manager_id, auth.uid(), new.status_since);
  end if;
  return null;
end $$;
-- The newest entry already in effect on that date wins; before the first entry a person counts as active.
create function public.employee_status_on(p uuid, d date) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select status from public.employee_history where employee_id = p and effective_on <= d order by id desc limit 1), 'ACTIVE') $$;
revoke execute on function public.stamp_status(), public.employee_status_on(uuid, date) from public, anon, authenticated;
create or replace function public.block_leave_publication() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payload #>> '{roster,status}' is distinct from 'PUBLISHED' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.payload->'roster' is not distinct from new.payload->'roster'
       and old.payload #> '{data,employees}' is not distinct from new.payload #> '{data,employees}' then return new; end if;
  end if;
  if jsonb_typeof(new.payload #> '{roster,assignments}') is distinct from 'array'
     or jsonb_typeof(new.payload #> '{data,employees}') is distinct from 'array' then raise exception 'INVALID_ASSIGNMENT_DATA'; end if;
  if exists (
    select 1 from jsonb_array_elements(new.payload #> '{roster,assignments}') a
    join jsonb_array_elements(new.payload #> '{data,employees}') e on e->>'id' = a->>'employeeId'
    join public.legacy_workspace_owner o on true
    join public.employee_records r on r.organization_id = o.organization_id
    left join public.roster_identity m on m.organization_id = o.organization_id and m.roster_employee_id = a->>'employeeId'
    where (r.id = m.employee_id or (m.id is null and r.employee_code = upper(btrim(e->>'code'))
        and not exists (select 1 from public.roster_identity x where x.employee_id = r.id)))
      and (public.employee_status_on(r.id, (a->>'date')::date) <> 'ACTIVE' or (a->>'date')::date < r.joined_on or exists (select 1 from public.leave_requests l
        where l.employee_id = r.id and l.status = 'APPROVED' and (a->>'date')::date between l.start_date and l.end_date))
  ) then raise exception 'APPROVED_LEAVE_OR_STATUS_CONFLICT'; end if;
  return new;
end $$;
commit;
