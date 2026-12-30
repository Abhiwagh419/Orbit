-- Additive, apply after 013.
begin;
create table public.shifts (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), department_id uuid,
  code text not null check (code ~ '^[A-Z0-9_-]{2,12}$'), name text not null check (btrim(name) <> ''),
  start_time time not null, end_time time not null check (end_time <> start_time), break_minutes int not null default 0 check (break_minutes >= 0),
  paid_minutes int generated always as ((extract(epoch from (end_time - start_time))::int / 60 + 1440) % 1440 - break_minutes) stored check (paid_minutes > 0),
  archived_at timestamptz, unique (organization_id, code), unique (organization_id, id),
  foreign key (organization_id, department_id) references public.departments (organization_id, id));
create table public.employee_shifts (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, employee_id uuid not null, shift_id uuid not null,
  unique (employee_id, shift_id),
  foreign key (organization_id, employee_id) references public.employee_records (organization_id, id),
  foreign key (organization_id, shift_id) references public.shifts (organization_id, id));
create function public.guard_eligibility() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.employee_records e, public.shifts s where e.id = new.employee_id and s.id = new.shift_id
      and e.status <> 'ARCHIVED' and s.archived_at is null and (s.department_id is null or s.department_id = e.department_id)) then
    raise exception 'INELIGIBLE_ASSIGNMENT'; end if;
  return new;
end $$;
create function public.prune_eligibility() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.employee_shifts x using public.shifts s where x.employee_id = new.id and s.id = x.shift_id and s.department_id <> new.department_id;
  return null;
end $$;
create trigger guard before insert on public.employee_shifts for each row execute function public.guard_eligibility();
create trigger prune_shifts after update of department_id on public.employee_records for each row execute function public.prune_eligibility();
create trigger audit_change after insert or update on public.shifts for each row execute function public.audit_org_change();
create trigger audit_change after insert or delete on public.employee_shifts for each row execute function public.audit_org_change();
revoke execute on function public.guard_eligibility(), public.prune_eligibility() from public, anon, authenticated;
alter table public.shifts enable row level security;
alter table public.employee_shifts enable row level security;
revoke all on public.shifts, public.employee_shifts from anon, authenticated;
grant select on public.shifts, public.employee_shifts to authenticated;
grant insert (organization_id, department_id, code, name, start_time, end_time, break_minutes), update (code, name, start_time, end_time, break_minutes, archived_at) on public.shifts to authenticated;
grant insert (organization_id, employee_id, shift_id), delete on public.employee_shifts to authenticated;
create policy read_shifts on public.shifts for select to authenticated using (public.org_role(organization_id) is not null);
create policy write_shifts on public.shifts for all to authenticated
  using (public.org_role(organization_id) = 'ORG_ADMIN' or public.manages_department(organization_id, department_id))
  with check (public.org_role(organization_id) = 'ORG_ADMIN' or public.manages_department(organization_id, department_id));
-- The subquery obeys employee_records RLS, so visibility follows the employee.
create policy read_eligibility on public.employee_shifts for select to authenticated using (exists (select 1 from public.employee_records e where e.id = employee_id));
create policy write_eligibility on public.employee_shifts for all to authenticated
  using (exists (select 1 from public.employee_records e where e.id = employee_id and (public.org_role(e.organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(e.organization_id, e.department_id))))
  with check (exists (select 1 from public.employee_records e where e.id = employee_id and (public.org_role(e.organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(e.organization_id, e.department_id))));
commit;
