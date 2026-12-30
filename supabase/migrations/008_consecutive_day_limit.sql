-- Additive and safe to re-run. Rollback: supabase/rollback/008_consecutive_day_limit.down.sql
create or replace function public.enforce_consecutive_day_limit()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  v_limit jsonb := new.payload #> '{data,settings,maxConsecutiveDays}';
  v_assignments jsonb := new.payload #> '{roster,assignments}';
  v_max numeric;
begin
  if tg_op = 'UPDATE' then
    if old.payload->'roster' is not distinct from new.payload->'roster'
       and old.payload #> '{data,settings,maxConsecutiveDays}' is not distinct from v_limit then
      return new;
    end if;
  end if;
  if v_limit is null or jsonb_typeof(v_limit) = 'null' then return new; end if;
  if jsonb_typeof(v_limit) <> 'number' then raise exception 'INVALID_CONSECUTIVE_DAY_LIMIT'; end if;
  v_max := v_limit::text::numeric;
  if v_max <> trunc(v_max) or v_max < 1 or v_max > 31 then raise exception 'INVALID_CONSECUTIVE_DAY_LIMIT'; end if;
  if new.payload #>> '{roster,status}' is distinct from 'PUBLISHED' then return new; end if;
  if jsonb_typeof(v_assignments) is distinct from 'array' then raise exception 'INVALID_ASSIGNMENT_DATA'; end if;
  if exists (
    select 1 from jsonb_array_elements(v_assignments) as t(a)
    where jsonb_typeof(a->'employeeId') is distinct from 'string' or a->>'employeeId' = ''
       or jsonb_typeof(a->'date') is distinct from 'string' or a->>'date' !~ '^\d{4}-\d{2}-\d{2}$'
  ) then raise exception 'INVALID_ASSIGNMENT_DATA'; end if;
  if exists (
    select 1 from (
      select employee_id, day - (row_number() over (partition by employee_id order by day))::int as run_key
      from (select distinct a->>'employeeId' as employee_id, (a->>'date')::date as day
            from jsonb_array_elements(v_assignments) as t(a)) d
    ) g group by employee_id, run_key having count(*) > v_max
  ) then raise exception 'CONSECUTIVE_DAY_LIMIT_EXCEEDED'; end if;
  return new;
end $$;
drop trigger if exists workspace_day_limit on public.workspace_state;
create trigger workspace_day_limit before insert or update on public.workspace_state
for each row execute function public.enforce_consecutive_day_limit();
