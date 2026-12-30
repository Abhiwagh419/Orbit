-- Rollback: supabase/rollback/011_legacy_roster_isolation.down.sql
-- Once any organization exists, roster data is closed until an owner is recorded (see docs/DEPARTMENTS.md).
begin;
create table public.legacy_workspace_owner (
  id boolean primary key default true check (id),
  organization_id uuid not null references public.organizations(id));
alter table public.legacy_workspace_owner enable row level security;
revoke all on public.legacy_workspace_owner from anon, authenticated;

create function public.legacy_access_allowed() returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.organizations)
    or coalesce((select public.org_role(organization_id) = 'ORG_ADMIN' from public.legacy_workspace_owner), false) $$;
create function public.legacy_access(p_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.legacy_access_allowed() and (not exists (select 1 from public.organizations)
    or exists (select 1 from public.legacy_workspace_owner where organization_id = p_org)) $$;
-- SECURITY DEFINER save and publish functions bypass RLS, so the workspace also needs a trigger.
create function public.guard_legacy_workspace() returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and not public.legacy_access_allowed() then raise exception 'LEGACY_ACCESS_DENIED'; end if;
  return new;
end $$;
revoke execute on function public.legacy_access_allowed(), public.legacy_access(uuid), public.guard_legacy_workspace() from public, anon;
grant execute on function public.legacy_access_allowed(), public.legacy_access(uuid) to authenticated;
create trigger guard_legacy before insert or update on public.workspace_state for each row execute function public.guard_legacy_workspace();

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity and tablename not in
    ('profiles','organizations','org_members','departments','manager_departments','org_audit_events','legacy_workspace_owner') loop
    execute format('create policy legacy_owner_only on public.%I as restrictive for all to authenticated using (public.legacy_access_allowed()) with check (public.legacy_access_allowed())', t);
  end loop;
end $$;
create policy legacy_read on public.profiles as restrictive for select to authenticated using (id = auth.uid() or public.legacy_access_allowed());
create policy legacy_insert on public.profiles as restrictive for insert to authenticated with check (public.legacy_access_allowed());
create policy legacy_update on public.profiles as restrictive for update to authenticated using (public.legacy_access_allowed());
create policy legacy_delete on public.profiles as restrictive for delete to authenticated using (public.legacy_access_allowed());
commit;
