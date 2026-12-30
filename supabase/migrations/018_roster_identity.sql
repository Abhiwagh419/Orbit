-- Additive, apply after 017. Rollback: supabase/rollback/018_roster_identity.down.sql
begin;
create table public.roster_identity (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, roster_employee_id text not null check (btrim(roster_employee_id) <> ''),
  employee_id uuid not null, mapped_by uuid default auth.uid(), mapped_at timestamptz not null default now(),
  unique (organization_id, roster_employee_id), unique (organization_id, employee_id),
  foreign key (organization_id, employee_id) references public.employee_records (organization_id, id));
create trigger audit_change after insert or delete on public.roster_identity for each row execute function public.audit_org_change();
alter table public.roster_identity enable row level security;
revoke all on public.roster_identity from anon, authenticated;
grant select, delete on public.roster_identity to authenticated;
grant insert (organization_id, roster_employee_id, employee_id) on public.roster_identity to authenticated;
create policy roster_admin on public.roster_identity for all to authenticated
  using (public.legacy_access(organization_id) and public.org_role(organization_id) = 'ORG_ADMIN')
  with check (public.legacy_access(organization_id) and public.org_role(organization_id) = 'ORG_ADMIN');

-- Replaces 017's function; its trigger stays. A confirmed mapping wins; unmapped people still match by employee ID as before.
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
commit;
