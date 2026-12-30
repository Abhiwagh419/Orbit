-- Additive. Rollback: supabase/rollback/009_departments_rbac.down.sql
begin;
create table public.organizations (id uuid primary key default gen_random_uuid(), name text not null check (btrim(name) <> ''));
create table public.org_members (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references public.profiles(id),
  role text not null check (role in ('ORG_ADMIN','HR_MANAGER','DEPARTMENT_MANAGER','SUPERVISOR','EMPLOYEE')),
  active boolean not null default true,
  primary key (organization_id, user_id));
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  code text not null check (code ~ '^[A-Z0-9_-]{2,12}$'),
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  archived_at timestamptz,
  unique (organization_id, code), unique (organization_id, id));
create table public.manager_departments (
  organization_id uuid not null,
  user_id uuid not null,
  department_id uuid not null,
  primary key (user_id, department_id),
  foreign key (organization_id, user_id) references public.org_members (organization_id, user_id),
  foreign key (organization_id, department_id) references public.departments (organization_id, id));
create index on public.org_members (user_id);
create table public.org_audit_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null, actor_id uuid, action text not null, entity_type text not null,
  entity_id text, before_data jsonb, after_data jsonb, created_at timestamptz not null default now());

create function public.org_role(p_org uuid) returns text language sql stable security definer set search_path = '' as $$
  select role from public.org_members where organization_id = p_org and user_id = auth.uid() and active $$;
create function public.manages_department(p_org uuid, p_dept uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.org_role(p_org) = 'DEPARTMENT_MANAGER', false) and exists (
    select 1 from public.manager_departments where user_id = auth.uid() and department_id = p_dept and organization_id = p_org) $$;

create function public.audit_org_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  insert into public.org_audit_events (organization_id, actor_id, action, entity_type, entity_id, before_data, after_data)
  values ((r->>'organization_id')::uuid, auth.uid(), tg_op, tg_table_name,
    coalesce(r->>'id', concat_ws(':', r->>'user_id', r->>'department_id')), o, n);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['organizations','org_members','departments','manager_departments','org_audit_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['org_members','departments','manager_departments'] loop
    execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function public.audit_org_change()', t);
  end loop;
end $$;
grant insert on public.org_members, public.departments, public.manager_departments to authenticated;
grant update (role, active) on public.org_members to authenticated;
grant update (code, name, description, archived_at) on public.departments to authenticated;
grant delete on public.manager_departments to authenticated;

create policy read_org on public.organizations for select to authenticated using (public.org_role(id) is not null);
create policy read_members on public.org_members for select to authenticated
  using ((user_id = auth.uid() and active) or public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy admin_members on public.org_members for all to authenticated
  using (public.org_role(organization_id) = 'ORG_ADMIN') with check (public.org_role(organization_id) = 'ORG_ADMIN');
create policy read_departments on public.departments for select to authenticated
  using (public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER') or public.manages_department(organization_id, id));
create policy admin_departments on public.departments for all to authenticated
  using (public.org_role(organization_id) = 'ORG_ADMIN') with check (public.org_role(organization_id) = 'ORG_ADMIN');
create policy read_mappings on public.manager_departments for select to authenticated
  using (public.manages_department(organization_id, department_id) or public.org_role(organization_id) in ('ORG_ADMIN','HR_MANAGER'));
create policy admin_mappings on public.manager_departments for all to authenticated
  using (public.org_role(organization_id) = 'ORG_ADMIN') with check (public.org_role(organization_id) = 'ORG_ADMIN');
create policy read_audit on public.org_audit_events for select to authenticated using (public.org_role(organization_id) = 'ORG_ADMIN');
commit;
