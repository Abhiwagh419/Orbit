begin;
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
      and (r.status in ('INACTIVE','SUSPENDED','RESIGNED','ARCHIVED') or exists (select 1 from public.leave_requests l
        where l.employee_id = r.id and l.status = 'APPROVED' and (a->>'date')::date between l.start_date and l.end_date))
  ) then raise exception 'APPROVED_LEAVE_OR_STATUS_CONFLICT'; end if;
  return new;
end $$;
drop trigger stamp_status on public.employee_records;
drop function public.stamp_status(), public.employee_status_on(uuid, date);
-- The added date columns are kept: 019's history function writes them, and dropping them would lose data.
commit;
