-- Apply after 025. Replaces two functions; posted ledger entries are not touched. Safe to re-run.
begin;
create or replace function public.leave_days(p_org uuid, p_employee uuid, p_type uuid, p_from date, p_to date) returns numeric language plpgsql stable security definer set search_path = '' as $$
declare p record; method text; months text[]; worked date[]; total numeric;
begin
  select deduction, unscheduled_fallback, work_days, exclude_holidays into p from public.leave_policies
    where organization_id = p_org and leave_type_id = p_type and active and starts_on <= p_from and (ends_on is null or ends_on >= p_to);
  if not found then raise exception 'NO_APPLICABLE_POLICY'; end if;
  method := p.deduction;
  if method = 'SCHEDULED_WORKDAYS' then
    -- Latest published roster per month, from the organization that owns the roster.
    with w as (select payload from public.workspace_state where exists (select 1 from public.legacy_workspace_owner where organization_id = p_org)),
    candidates as (select t.v, t.n from w, jsonb_array_elements(coalesce(w.payload->'versions', '[]')) with ordinality t(v, n)
      union all select w.payload->'roster', 1000000000 from w),
    latest as (select distinct on (v->>'month') v from candidates where v->>'status' = 'PUBLISHED' order by v->>'month', n desc),
    ids as (select e->>'id' as id from w, jsonb_array_elements(w.payload #> '{data,employees}') e, public.employee_records r
      where r.id = p_employee and r.organization_id = p_org and (exists (select 1 from public.roster_identity m where m.employee_id = r.id and m.roster_employee_id = e->>'id')
        or (upper(btrim(e->>'code')) = r.employee_code and not exists (select 1 from public.roster_identity m where m.organization_id = p_org and (m.employee_id = r.id or m.roster_employee_id = e->>'id')))))
    select coalesce((select array_agg(v->>'month') from latest), '{}'), coalesce((select array_agg((a->>'date')::date) from latest, jsonb_array_elements(latest.v->'assignments') a where a->>'employeeId' in (select id from ids)), '{}'),
      (select count(*) from ids) into months, worked, total;
    if total <> 1 or exists (select 1 from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d where not (to_char(d, 'YYYY-MM') = any (months))) then
      if p.unscheduled_fallback = 'REJECT' then raise exception '%', case when total <> 1 then 'EMPLOYEE_NOT_ON_ROSTER' else 'ROSTER_NOT_PUBLISHED' end; end if;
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
create or replace function public.guard_ledger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'LEDGER_IMMUTABLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.employee_id::text || new.leave_type_id::text, 0));
  if new.amount < 0 and not exists (select 1 from public.leave_policies where organization_id = new.organization_id and leave_type_id = new.leave_type_id and active and allow_negative and starts_on <= new.effective_on and (ends_on is null or ends_on >= new.effective_on))
     and new.amount + (select coalesce(sum(amount), 0) from public.leave_ledger where organization_id = new.organization_id and employee_id = new.employee_id and leave_type_id = new.leave_type_id) < 0 then
    raise exception 'INSUFFICIENT_BALANCE'; end if;
  return new;
end $$;
commit;
