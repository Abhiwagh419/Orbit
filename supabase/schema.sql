-- Orbit / Datastraw Smart Roster - Supabase PostgreSQL starter schema
-- Apply in a NEW Supabase project using the SQL Editor. Review before production use.
create extension if not exists pgcrypto;

create type public.app_role as enum ('MANAGER','POD_LEAD','VIEWER');
create type public.roster_status as enum ('DRAFT','PUBLISHED','ARCHIVED');
create type public.absence_type as enum ('LEAVE','UNAVAILABLE','COMP_OFF');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'VIEWER',
  pod_id uuid,
  created_at timestamptz not null default now()
);
create table public.pods (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  lead_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.profiles add constraint profiles_pod_fk foreign key (pod_id) references public.pods(id) on delete set null;
create table public.employees (
  id uuid primary key default gen_random_uuid(), employee_code text not null unique,
  full_name text not null, pod_id uuid not null references public.pods(id),
  is_rostered boolean not null default true, weekly_off_day smallint not null check (weekly_off_day between 0 and 6),
  shift_name text not null default 'General', joined_on date, exited_on date,
  created_at timestamptz not null default now(), check (exited_on is null or joined_on is null or exited_on >= joined_on)
);
create table public.brands (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  pod_id uuid not null references public.pods(id), is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.processes (
  id uuid primary key default gen_random_uuid(), brand_id uuid not null references public.brands(id) on delete cascade,
  name text not null, calendar_mode text not null check(calendar_mode in ('365','no_sundays','no_public_holidays','no_sundays_holidays')),
  min_staff integer not null default 1 check(min_staff between 1 and 50), is_active boolean not null default true,
  unique(brand_id,name)
);
create table public.resource_allocations (
  id uuid primary key default gen_random_uuid(), employee_id uuid not null references public.employees(id) on delete cascade,
  process_id uuid not null references public.processes(id) on delete cascade,
  tier text not null default 'PRIMARY' check(tier in ('PRIMARY','BACKUP','RELIEF')),
  unique(employee_id,process_id)
);
create table public.holidays (
  holiday_date date primary key, name text not null
);
create table public.absences (
  id uuid primary key default gen_random_uuid(), employee_id uuid not null references public.employees(id),
  absence_date date not null, absence_type public.absence_type not null, reason text not null,
  approved_by uuid references public.profiles(id), created_at timestamptz not null default now(),
  unique(employee_id,absence_date)
);
create table public.rosters (
  id uuid primary key default gen_random_uuid(), month_start date not null,
  version integer not null default 1 check(version > 0), status public.roster_status not null default 'DRAFT',
  created_by uuid references public.profiles(id), published_by uuid references public.profiles(id),
  created_at timestamptz not null default now(), published_at timestamptz,
  unique(month_start,version), check(date_trunc('month',month_start)::date=month_start),
  check((status='PUBLISHED')=(published_at is not null))
);
create table public.roster_assignments (
  id uuid primary key default gen_random_uuid(), roster_id uuid not null references public.rosters(id) on delete cascade,
  employee_id uuid not null references public.employees(id), process_id uuid not null references public.processes(id),
  work_date date not null, source text not null default 'GENERATED' check(source in ('GENERATED','MANUAL')),
  unique(roster_id,employee_id,work_date)
);
create index roster_assignments_roster_date_idx on public.roster_assignments(roster_id,work_date);
create index roster_assignments_process_date_idx on public.roster_assignments(process_id,work_date);
create table public.roster_validation_runs (
  id uuid primary key default gen_random_uuid(), roster_id uuid not null references public.rosters(id) on delete cascade,
  is_valid boolean not null, hard_issue_count integer not null check(hard_issue_count>=0),
  findings jsonb not null default '[]'::jsonb, created_at timestamptz not null default now()
);
create table public.audit_events (
  id bigint generated always as identity primary key, actor_id uuid references public.profiles(id),
  action text not null, entity_type text not null, entity_id text, details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.current_role() returns public.app_role
language sql stable security definer set search_path=public,pg_temp as $$
  select role from public.profiles where id=auth.uid()
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(public.current_role()='MANAGER',false)
$$;

alter table public.profiles enable row level security;
alter table public.pods enable row level security;
alter table public.employees enable row level security;
alter table public.brands enable row level security;
alter table public.processes enable row level security;
alter table public.resource_allocations enable row level security;
alter table public.holidays enable row level security;
alter table public.absences enable row level security;
alter table public.rosters enable row level security;
alter table public.roster_assignments enable row level security;
alter table public.roster_validation_runs enable row level security;
alter table public.audit_events enable row level security;

-- Authenticated users can read the operational directory. Only managers can mutate master data.
create policy profiles_read on public.profiles for select to authenticated using (id=auth.uid() or public.is_manager());
create policy profiles_manager_write on public.profiles for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy pods_read on public.pods for select to authenticated using(true);
create policy pods_manager_write on public.pods for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy employees_read on public.employees for select to authenticated using(true);
create policy employees_manager_write on public.employees for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy brands_read on public.brands for select to authenticated using(true);
create policy brands_manager_write on public.brands for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy processes_read on public.processes for select to authenticated using(true);
create policy processes_manager_write on public.processes for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy allocations_read on public.resource_allocations for select to authenticated using(true);
create policy allocations_manager_write on public.resource_allocations for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy holidays_read on public.holidays for select to authenticated using(true);
create policy holidays_manager_write on public.holidays for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy absences_read on public.absences for select to authenticated using(true);
create policy absences_manager_write on public.absences for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy rosters_read on public.rosters for select to authenticated using(true);
create policy rosters_manager_write on public.rosters for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy assignments_read on public.roster_assignments for select to authenticated using(true);
create policy assignments_manager_write on public.roster_assignments for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy validation_read on public.roster_validation_runs for select to authenticated using(true);
create policy validation_manager_write on public.roster_validation_runs for all to authenticated using(public.is_manager()) with check(public.is_manager());
create policy audit_read on public.audit_events for select to authenticated using(public.is_manager() or actor_id=auth.uid());
create policy audit_insert on public.audit_events for insert to authenticated with check(actor_id=auth.uid());

-- Prevent direct edits to published roster rows. Application should validate in a server-side
-- transaction/RPC before status changes; RLS alone is not a substitute for that workflow.
create or replace function public.guard_published_roster_child() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_status public.roster_status; v_roster uuid;
begin
  v_roster := coalesce(new.roster_id,old.roster_id);
  select status into v_status from public.rosters where id=v_roster for update;
  if v_status in ('PUBLISHED','ARCHIVED') then raise exception 'Published roster versions are immutable'; end if;
  if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger roster_assignments_immutable before insert or update or delete on public.roster_assignments
for each row execute function public.guard_published_roster_child();

-- IMPORTANT: bootstrap the first MANAGER profile manually after creating the auth user.
-- Example (replace UUID): insert into public.profiles(id,full_name,role) values ('AUTH-USER-UUID','Operations Manager','MANAGER');
-- Never expose a service_role key in browser code.

create or replace function public.guard_roster_lifecycle() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_ok boolean;
begin
  if tg_op='DELETE' then
    if old.status in ('PUBLISHED','ARCHIVED') then raise exception 'Published roster versions cannot be deleted'; end if;
    return old;
  end if;
  if old.status in ('PUBLISHED','ARCHIVED') then
    raise exception 'Published roster versions are immutable';
  end if;
  if old.status='DRAFT' and new.status='PUBLISHED' then
    select exists(select 1 from public.roster_validation_runs vr
      where vr.roster_id=old.id and vr.is_valid=true and vr.hard_issue_count=0
      order by vr.created_at desc limit 1) into v_ok;
    if not coalesce(v_ok,false) then raise exception 'A successful zero-hard-issue validation run is required before publishing'; end if;
    new.published_at := now();
    new.published_by := auth.uid();
  elsif new.status <> old.status then
    raise exception 'Unsupported roster status transition';
  end if;
  return new;
end $$;
create trigger rosters_lifecycle_guard before update or delete on public.rosters
for each row execute function public.guard_roster_lifecycle();
