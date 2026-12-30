-- Additive, apply after 016. Rollback: supabase/rollback/017_leave_publication_guard.down.sql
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
  if exists (select 1 from jsonb_array_elements(new.payload #> '{roster,assignments}') a
      join jsonb_array_elements(new.payload #> '{data,employees}') e on e->>'id' = a->>'employeeId'
      join public.legacy_workspace_owner o on true
      join public.employee_records r on r.organization_id = o.organization_id and r.employee_code = upper(btrim(e->>'code'))
      join public.leave_requests l on l.employee_id = r.id and l.status = 'APPROVED' and (a->>'date')::date between l.start_date and l.end_date)
  then raise exception 'APPROVED_LEAVE_CONFLICT'; end if;
  return new;
end $$;
revoke execute on function public.block_leave_publication() from public, anon, authenticated;
drop trigger if exists leave_publication on public.workspace_state;
create trigger leave_publication before insert or update on public.workspace_state for each row execute function public.block_leave_publication();
commit;
