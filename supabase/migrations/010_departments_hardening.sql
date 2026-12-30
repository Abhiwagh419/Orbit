-- Additive. Rollback: supabase/rollback/010_departments_hardening.down.sql
begin;
create function public.guard_org_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = old.user_id and (new.role, new.active) is distinct from (old.role, old.active) then
    raise exception 'OWN_MEMBERSHIP_CHANGE'; end if;
  if old.role = 'DEPARTMENT_MANAGER'
     and (new.role <> old.role or not new.active) then
    delete from public.manager_departments
    where organization_id = old.organization_id
      and user_id = old.user_id;
  end if;
  return new;
end $$;
create function public.guard_manager_mapping() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.org_members where organization_id = new.organization_id and user_id = new.user_id
      and role = 'DEPARTMENT_MANAGER' and active) then raise exception 'NOT_A_DEPARTMENT_MANAGER'; end if;
  if exists (select 1 from public.departments where id = new.department_id and archived_at is not null) then
    raise exception 'DEPARTMENT_ARCHIVED'; end if;
  return new;
end $$;
create trigger guard_member before update on public.org_members for each row execute function public.guard_org_member();
create trigger guard_mapping before insert on public.manager_departments for each row execute function public.guard_manager_mapping();
revoke execute on function public.org_role(uuid), public.manages_department(uuid, uuid), public.audit_org_change(),
  public.guard_org_member(), public.guard_manager_mapping() from public, anon, authenticated;
grant execute on function public.org_role(uuid), public.manages_department(uuid, uuid) to authenticated;
create index on public.manager_departments (organization_id, department_id);
commit;
