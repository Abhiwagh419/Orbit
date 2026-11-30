-- Add the tables needed for the normalized data model.
-- Run after migrations 001, 002 and 003.
-- This does not change or delete the current workspace snapshot.
-- The app will keep using the snapshot until the repository is changed and tested.

begin;

-- Keep the current app IDs so records can be mapped to database IDs.
alter table public.pods add column if not exists source_key text;
alter table public.employees add column if not exists source_key text;
alter table public.brands add column if not exists source_key text;
alter table public.processes add column if not exists source_key text;
alter table public.absences add column if not exists source_key text;

create unique index if not exists pods_source_key_uq on public.pods(source_key) where source_key is not null;
create unique index if not exists employees_source_key_uq on public.employees(source_key) where source_key is not null;
create unique index if not exists brands_source_key_uq on public.brands(source_key) where source_key is not null;
create unique index if not exists processes_source_key_uq on public.processes(source_key) where source_key is not null;
create unique index if not exists absences_source_key_uq on public.absences(source_key) where source_key is not null;

-- Store the calendar setting used by each brand.
alter table public.brands
  add column if not exists calendar_mode text not null default '365'
  check (calendar_mode in ('365','no_sundays','no_public_holidays','no_sundays_holidays'));

-- A bundle groups processes that one person can handle in the same shift.
create table if not exists public.work_bundles (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null,
  default_min_staff integer not null default 1 check (default_min_staff between 1 and 50),
  shared_staffing boolean not null default true,
  created_at timestamptz not null default now(),
  unique (brand_id, name)
);

create table if not exists public.bundle_processes (
  bundle_id uuid not null references public.work_bundles(id) on delete cascade,
  process_id uuid not null references public.processes(id) on delete cascade,
  primary key (bundle_id, process_id),
  unique (process_id)
);

-- Keep process staffing settings separate from bundle settings.
create table if not exists public.bundle_eligibility (
  bundle_id uuid not null references public.work_bundles(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  tier text not null default 'PRIMARY' check (tier in ('PRIMARY','RELIEF')),
  primary key (bundle_id, employee_id)
);

create table if not exists public.process_date_overrides (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  process_id uuid not null references public.processes(id) on delete cascade,
  override_date date not null,
  is_open boolean,
  min_staff integer check (min_staff between 0 and 50),
  reason text not null default '',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (is_open is not null or min_staff is not null),
  unique (process_id, override_date)
);

-- One assignment covers one employee and one bundle for a full shift.
alter table public.roster_assignments
  add column if not exists bundle_id uuid references public.work_bundles(id),
  add column if not exists source_key text;

create unique index if not exists roster_assignments_source_key_uq
  on public.roster_assignments(source_key) where source_key is not null;

create table if not exists public.assignment_processes (
  assignment_id uuid not null references public.roster_assignments(id) on delete cascade,
  process_id uuid not null references public.processes(id),
  primary key (assignment_id, process_id)
);

create index if not exists bundle_eligibility_employee_idx
  on public.bundle_eligibility(employee_id, bundle_id);
create index if not exists process_date_overrides_date_idx
  on public.process_date_overrides(override_date, process_id);
create index if not exists bundle_processes_process_idx
  on public.bundle_processes(process_id);
create index if not exists work_bundles_brand_idx
  on public.work_bundles(brand_id);
create index if not exists roster_assignments_employee_date_idx
  on public.roster_assignments(employee_id, work_date);
create index if not exists absences_employee_date_idx
  on public.absences(employee_id, absence_date);

-- Keep track of data migration runs.
create table if not exists public.data_migration_runs (
  id uuid primary key default gen_random_uuid(),
  migration_key text not null unique,
  source_revision bigint,
  status text not null check (status in ('STARTED','COMPLETED','FAILED')),
  details jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

-- Keep these tables Manager-only until pod access is tested.
alter table public.work_bundles enable row level security;
alter table public.bundle_processes enable row level security;
alter table public.bundle_eligibility enable row level security;
alter table public.process_date_overrides enable row level security;
alter table public.assignment_processes enable row level security;
alter table public.data_migration_runs enable row level security;

drop policy if exists work_bundles_manager_all on public.work_bundles;
create policy work_bundles_manager_all on public.work_bundles
  for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists bundle_processes_manager_all on public.bundle_processes;
create policy bundle_processes_manager_all on public.bundle_processes
  for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists bundle_eligibility_manager_all on public.bundle_eligibility;
create policy bundle_eligibility_manager_all on public.bundle_eligibility
  for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists process_date_overrides_manager_all on public.process_date_overrides;
create policy process_date_overrides_manager_all on public.process_date_overrides
  for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists assignment_processes_manager_all on public.assignment_processes;
create policy assignment_processes_manager_all on public.assignment_processes
  for all to authenticated using (public.is_manager()) with check (public.is_manager());
drop policy if exists data_migration_runs_manager_all on public.data_migration_runs;
create policy data_migration_runs_manager_all on public.data_migration_runs
  for all to authenticated using (public.is_manager()) with check (public.is_manager());

grant select, insert, update, delete on public.work_bundles, public.bundle_processes,
  public.bundle_eligibility, public.process_date_overrides, public.assignment_processes, public.data_migration_runs
  to authenticated;

-- A bundle can only contain processes from its own brand.
create or replace function public.guard_bundle_process_brand()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_bundle_brand uuid; v_process_brand uuid;
begin
  select brand_id into v_bundle_brand from public.work_bundles where id=new.bundle_id;
  select brand_id into v_process_brand from public.processes where id=new.process_id;
  if v_bundle_brand is null or v_process_brand is null or v_bundle_brand <> v_process_brand then
    raise exception 'BUNDLE_PROCESS_BRAND_MISMATCH';
  end if;
  return new;
end $$;

drop trigger if exists bundle_process_brand_guard on public.bundle_processes;
create trigger bundle_process_brand_guard before insert or update on public.bundle_processes
for each row execute function public.guard_bundle_process_brand();

-- Check that assigned processes belong to the selected bundle.
create or replace function public.guard_assignment_process_bundle()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_bundle uuid;
begin
  select bundle_id into v_bundle from public.roster_assignments where id=new.assignment_id;
  if v_bundle is null or not exists (
    select 1 from public.bundle_processes bp
    where bp.bundle_id=v_bundle and bp.process_id=new.process_id
  ) then
    raise exception 'ASSIGNMENT_PROCESS_OUTSIDE_BUNDLE';
  end if;
  return new;
end $$;

drop trigger if exists assignment_process_bundle_guard on public.assignment_processes;
create trigger assignment_process_bundle_guard before insert or update on public.assignment_processes
for each row execute function public.guard_assignment_process_bundle();

-- Do not allow existing audit records to be changed or deleted.
create or replace function public.reject_audit_event_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'AUDIT_EVENTS_ARE_APPEND_ONLY';
end $$;

drop trigger if exists audit_events_immutable on public.audit_events;
create trigger audit_events_immutable before update or delete on public.audit_events
for each row execute function public.reject_audit_event_mutation();

commit;
