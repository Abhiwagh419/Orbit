-- Apply after 021. Rollback: supabase/rollback/022_rest_and_team_shifts.down.sql
begin;
create table public.shift_teams (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, shift_id uuid not null, team_id uuid not null,
  unique (shift_id, team_id),
  foreign key (organization_id, shift_id) references public.shifts (organization_id, id),
  foreign key (organization_id, team_id) references public.teams (organization_id, id));
create trigger audit_change after insert or delete on public.shift_teams for each row execute function public.audit_org_change();
alter table public.shift_teams enable row level security;
revoke all on public.shift_teams from anon, authenticated;
grant select, delete on public.shift_teams to authenticated;
grant insert (organization_id, shift_id, team_id) on public.shift_teams to authenticated;
create policy read_shift_teams on public.shift_teams for select to authenticated using (public.org_role(organization_id) is not null);
create policy write_shift_teams on public.shift_teams for all to authenticated
  using (public.org_role(organization_id) = 'ORG_ADMIN' or public.can_manage_team(team_id))
  with check (public.org_role(organization_id) = 'ORG_ADMIN' or (public.can_manage_team(team_id)
    and exists (select 1 from public.shifts s where s.id = shift_id and public.manages_department(s.organization_id, s.department_id))));

create function public.block_rest_and_team_publication() returns trigger language plpgsql security definer set search_path = '' as $$
declare need numeric := (new.payload #>> '{data,settings,minRestHours}')::numeric * 60;
begin
  if new.payload #>> '{roster,status}' is distinct from 'PUBLISHED' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.payload->'roster' is not distinct from new.payload->'roster' and old.payload->'data' is not distinct from new.payload->'data' then return new; end if;
  end if;
  if need > 0 and exists (
    with latest as (select distinct on (v->>'month') v from jsonb_array_elements(coalesce(new.payload->'versions', '[]')) with ordinality t(v, n)
      where v->>'status' = 'PUBLISHED' and v->>'month' <> new.payload #>> '{roster,month}' order by v->>'month', n desc),
    q as (select a, true as cur from jsonb_array_elements(new.payload #> '{roster,assignments}') a
      union all select a, false from latest, jsonb_array_elements(latest.v->'assignments') a),
    x as (select q.cur, q.a->>'employeeId' as id, (q.a->>'date')::date as d, case when q.cur then s.v else coalesce(q.a->'shift', s.v) end as t from q
      join jsonb_array_elements(new.payload #> '{data,employees}') e(v) on e.v->>'id' = q.a->>'employeeId'
      join jsonb_array_elements(new.payload #> '{data,shifts}') s(v) on s.v->>'id' = e.v->>'shiftId'),
    w as (select cur, id, d + (t->>'start')::time as starts, d + (t->>'start')::time + make_interval(mins => (extract(epoch from ((t->>'end')::time - (t->>'start')::time))::int / 60 + 1440) % 1440) as ends from x),
    p as (select cur, starts, lag(ends) over win as prev_end, lag(cur) over win as prev_cur from w window win as (partition by id order by starts))
    select 1 from p where (cur or prev_cur) and starts - prev_end < make_interval(mins => need::int)
  ) then raise exception 'REST_PERIOD_CONFLICT'; end if;
  if exists (
    select 1 from jsonb_array_elements(new.payload #> '{roster,assignments}') a
    join jsonb_array_elements(new.payload #> '{data,employees}') e on e->>'id' = a->>'employeeId'
    join public.legacy_workspace_owner o on true
    join public.shift_identity l on l.organization_id = o.organization_id and l.roster_shift_id = e->>'shiftId'
    where exists (select 1 from public.shift_teams st where st.shift_id = l.shift_id) and not exists (
      select 1 from public.employee_records r
      join public.team_members tm on tm.organization_id = r.organization_id and tm.user_id = r.user_id and tm.ended_at is null
      join public.shift_teams st on st.team_id = tm.team_id and st.shift_id = l.shift_id
      left join public.roster_identity m on m.organization_id = o.organization_id and m.roster_employee_id = a->>'employeeId'
      where r.organization_id = o.organization_id and (r.id = m.employee_id or (m.id is null and r.employee_code = upper(btrim(e->>'code'))
        and not exists (select 1 from public.roster_identity x where x.employee_id = r.id))))
  ) then raise exception 'SHIFT_TEAM_CONFLICT'; end if;
  return new;
end $$;
revoke execute on function public.block_rest_and_team_publication() from public, anon, authenticated;
create trigger rest_team_publication before insert or update on public.workspace_state for each row execute function public.block_rest_and_team_publication();
commit;
