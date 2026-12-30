-- Additive, apply after 019. Rollback: supabase/rollback/020_shift_link_and_status_order.down.sql
begin;
alter table public.employee_history add column status_change boolean not null default true;
update public.employee_history x set status_change = false from (select id, status, lag(status) over (partition by employee_id order by id) prev from public.employee_history) h
  where h.id = x.id and h.prev = h.status;
update public.employee_history h set effective_on = least(h.effective_on, coalesce(e.joined_on, date '1900-01-01')) from public.employee_records e
  where e.id = h.employee_id and h.status = 'ACTIVE' and h.id = (select min(id) from public.employee_history where employee_id = e.id);
create or replace function public.record_employee_history() returns trigger language plpgsql security definer set search_path = '' as $$
declare changed boolean := true; eff date := new.status_since;
begin
  if tg_op = 'UPDATE' then
    changed := (new.status, new.status_since) is distinct from (old.status, old.status_since);
    if not changed and (new.department_id, new.designation, new.manager_id) is not distinct from (old.department_id, old.designation, old.manager_id) then return null; end if;
  elsif new.status = 'ACTIVE' then eff := coalesce(new.joined_on, date '1900-01-01');
  end if;
  insert into public.employee_history (organization_id, employee_id, department_id, designation, status, manager_id, changed_by, effective_on, status_change)
  values (new.organization_id, new.id, new.department_id, new.designation, new.status, new.manager_id, auth.uid(), eff, changed);
  return null;
end $$;
create or replace function public.employee_status_on(p uuid, d date) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select status from public.employee_history where employee_id = p and status_change and effective_on <= d order by effective_on desc, id desc limit 1), 'ACTIVE') $$;

create table public.shift_identity (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, roster_shift_id text not null check (btrim(roster_shift_id) <> ''), shift_id uuid not null,
  unique (organization_id, roster_shift_id), unique (organization_id, shift_id),
  foreign key (organization_id, shift_id) references public.shifts (organization_id, id));
create trigger audit_change after insert or delete on public.shift_identity for each row execute function public.audit_org_change();
alter table public.shift_identity enable row level security;
revoke all on public.shift_identity from anon, authenticated;
grant select, delete on public.shift_identity to authenticated;
grant insert (organization_id, roster_shift_id, shift_id) on public.shift_identity to authenticated;
create policy roster_admin on public.shift_identity for all to authenticated
  using (public.legacy_access(organization_id) and public.org_role(organization_id) = 'ORG_ADMIN')
  with check (public.legacy_access(organization_id) and public.org_role(organization_id) = 'ORG_ADMIN');

create function public.block_shift_publication() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payload #>> '{roster,status}' is distinct from 'PUBLISHED' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.payload->'roster' is not distinct from new.payload->'roster'
       and old.payload #> '{data,employees}' is not distinct from new.payload #> '{data,employees}' then return new; end if;
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.payload #> '{roster,assignments}') a
    join jsonb_array_elements(new.payload #> '{data,employees}') e on e->>'id' = a->>'employeeId'
    join public.legacy_workspace_owner o on true
    join public.shift_identity l on l.organization_id = o.organization_id and l.roster_shift_id = e->>'shiftId'
    join public.shifts s on s.id = l.shift_id
    where s.archived_at is not null or not exists (
      select 1 from public.employee_records r join public.employee_shifts es on es.employee_id = r.id and es.shift_id = s.id
      left join public.roster_identity m on m.organization_id = o.organization_id and m.roster_employee_id = a->>'employeeId'
      where r.organization_id = o.organization_id and (s.department_id is null or s.department_id = r.department_id)
        and (r.id = m.employee_id or (m.id is null and r.employee_code = upper(btrim(e->>'code'))
          and not exists (select 1 from public.roster_identity x where x.employee_id = r.id))))
  ) then raise exception 'SHIFT_ELIGIBILITY_CONFLICT'; end if;
  return new;
end $$;
revoke execute on function public.block_shift_publication() from public, anon, authenticated;
create trigger shift_publication before insert or update on public.workspace_state for each row execute function public.block_shift_publication();
commit;
