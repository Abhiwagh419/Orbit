-- Additive, apply after 012. Legacy public.employees is pod-based roster data and is left untouched.
begin;
create table public.employee_records (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
  employee_code text not null check (employee_code ~ '^[A-Z0-9_-]{2,20}$'), full_name text not null check (btrim(full_name) <> ''),
  work_email text not null check (work_email = lower(work_email) and work_email like '%_@_%'), designation text not null default '',
  employment_type text not null check (employment_type in ('FULL_TIME','PART_TIME','CONTRACT','TEMPORARY','INTERN')),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE','ON_LEAVE','SUSPENDED','RESIGNED','ARCHIVED')),
  joined_on date, department_id uuid not null, manager_id uuid, user_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (organization_id, id), unique (organization_id, employee_code), unique (organization_id, work_email), unique (organization_id, user_id),
  check (manager_id <> id),
  foreign key (organization_id, department_id) references public.departments (organization_id, id),
  foreign key (organization_id, manager_id) references public.employee_records (organization_id, id),
  foreign key (organization_id, user_id) references public.org_members (organization_id, user_id));
create index on public.employee_records (organization_id, department_id);
create table public.employee_history (
  id bigint generated always as identity primary key, organization_id uuid not null, employee_id uuid not null references public.employee_records(id),
  department_id uuid not null, designation text not null, status text not null, manager_id uuid, changed_by uuid, changed_at timestamptz not null default now());

create function public.guard_employee() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.department_id <> old.department_id) and exists (select 1 from public.departments where id = new.department_id and archived_at is not null) then
    raise exception 'DEPARTMENT_ARCHIVED'; end if;
  new.updated_at := now(); return new;
end $$;
create function public.record_employee_history() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (new.department_id, new.designation, new.status, new.manager_id) is distinct from (old.department_id, old.designation, old.status, old.manager_id) then
    insert into public.employee_history (organization_id, employee_id, department_id, designation, status, manager_id, changed_by)
    values (new.organization_id, new.id, new.department_id, new.designation, new.status, new.manager_id, auth.uid());
  end if;
  return null;
end $$;
create trigger guard_employee before insert or update on public.employee_records for each row execute function public.guard_employee();
create trigger history after insert or update on public.employee_records for each row execute function public.record_employee_history();
create trigger audit_change after insert or update on public.employee_records for each row execute function public.audit_org_change();
revoke execute on function public.guard_employee(), public.record_employee_history() from public, anon, authenticated;

alter table public.employee_records enable row level security;
alter table public.employee_history enable row level security;
revoke all on public.employee_records, public.employee_history from anon, authenticated;
grant select on public.employee_records, public.employee_history to authenticated;
grant insert (organization_id, employee_code, full_name, work_email, designation, employment_type, status, joined_on, department_id, manager_id, user_id),
  update (employee_code, full_name, work_email, designation, employment_type, status, joined_on, department_id, manager_id, user_id) on public.employee_records to authenticated;
create policy read_employees on public.employee_records for select to authenticated using (
  public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(organization_id, department_id)
  or (user_id = auth.uid() and public.org_role(organization_id) is not null)
  or exists (select 1 from public.team_members m where m.organization_id = employee_records.organization_id and m.user_id = employee_records.user_id and m.ended_at is null and public.supervises_team(m.team_id)));
create policy add_employees on public.employee_records for insert to authenticated with check (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy edit_employees on public.employee_records for update to authenticated using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy read_history on public.employee_history for select to authenticated using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
commit;
