-- SCRATCH plain PostgreSQL only (stubs the auth schema). Use a throwaway database: changes persist.
\set ON_ERROR_STOP 1
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to authenticated;
create table public.profiles (id uuid primary key);
\ir ../../supabase/migrations/009_departments_rbac.sql
\ir ../../supabase/migrations/010_departments_hardening.sql
insert into profiles select ('00000000-0000-0000-0000-00000000000' || i)::uuid from generate_series(1, 3) i;
insert into organizations values ('10000000-0000-0000-0000-000000000001','A'), ('10000000-0000-0000-0000-000000000002','B');
insert into org_members (organization_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','ORG_ADMIN'),
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','DEPARTMENT_MANAGER'),
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','EMPLOYEE');
insert into departments (organization_id, code, name) values
  ('10000000-0000-0000-0000-000000000001','D1','One'), ('10000000-0000-0000-0000-000000000001','D2','Two'),
  ('10000000-0000-0000-0000-000000000001','D3','Three'), ('10000000-0000-0000-0000-000000000002','D4','Other org');
insert into manager_departments select organization_id, '00000000-0000-0000-0000-000000000002', id from departments where code in ('D1','D2');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000002';
do $$ begin
  assert (select count(*) from departments) = 2, 'manager sees only mapped departments';
  begin insert into departments (organization_id, code, name) values ('10000000-0000-0000-0000-000000000001','D5','x');
    raise exception 'manager insert allowed'; exception when insufficient_privilege then null; end;
  update org_members set role = 'ORG_ADMIN' where user_id = auth.uid();
  assert public.org_role('10000000-0000-0000-0000-000000000001') = 'DEPARTMENT_MANAGER', 'no self-promotion';
end $$;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from departments) = 0, 'employee sees no departments'; end $$;
set test.uid = '00000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from departments) = 3, 'admin is limited to own organization';
  assert (select count(*) from org_audit_events) > 0, 'changes are audited';
  begin delete from org_audit_events; raise exception 'audit delete allowed'; exception when insufficient_privilege then null; end;
end $$;
do $$ begin
  begin update org_members set role = 'EMPLOYEE' where user_id = auth.uid(); raise exception 'own role changed';
    exception when raise_exception then assert sqlerrm = 'OWN_MEMBERSHIP_CHANGE', sqlerrm; end;
  begin insert into manager_departments select organization_id, '00000000-0000-0000-0000-000000000003', id from departments where code = 'D3';
    raise exception 'non-manager mapped'; exception when raise_exception then assert sqlerrm = 'NOT_A_DEPARTMENT_MANAGER', sqlerrm; end;
  begin update departments set code = 'D2' where code = 'D1'; raise exception 'duplicate allowed'; exception when unique_violation then null; end;
  update departments set name = 'Uno' where code = 'D1';
  update departments set archived_at = now() where code = 'D1';
  update departments set archived_at = null where code = 'D1';
  update departments set name = 'hijack' where code = 'D4';
  assert (select count(*) from org_audit_events where entity_type = 'departments' and action = 'UPDATE' and actor_id = auth.uid()) = 3, 'edit, archive, restore audited';
end $$;
reset role;
do $$ begin assert (select name from departments where code = 'D4') = 'Other org', 'cross-organization write'; end $$;
insert into profiles values ('00000000-0000-0000-0000-000000000004');
insert into org_members (organization_id, user_id, role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','HR_MANAGER');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin
  assert (select count(*) from departments) = 3, 'HR reads own organization';
  update departments set name = 'hr' where code = 'D2';
  delete from manager_departments;
  assert (select name from departments where code = 'D2') = 'Two' and (select count(*) from manager_departments) = 2, 'HR cannot write';
end $$;
set test.uid = '00000000-0000-0000-0000-000000000002';
do $$ begin
  update departments set archived_at = now();
  delete from manager_departments;
  assert (select count(*) from departments where archived_at is null) = 2 and (select count(*) from manager_departments) = 2, 'manager cannot write';
end $$;
reset role;
set role anon;
do $$ begin perform public.org_role('10000000-0000-0000-0000-000000000001'); raise exception 'anon executed helper';
  exception when insufficient_privilege then null; end $$;
reset role;
set test.uid = '';
update org_members set role = 'EMPLOYEE' where user_id = '00000000-0000-0000-0000-000000000002';
do $$ begin assert (select count(*) from manager_departments) = 0, 'demotion removes mappings'; end $$;

-- Deactivating a department manager must also remove their mappings.
update org_members
set role = 'DEPARTMENT_MANAGER', active = true
where user_id = '00000000-0000-0000-0000-000000000002';

insert into manager_departments
select organization_id, '00000000-0000-0000-0000-000000000002', id
from departments
where organization_id = '10000000-0000-0000-0000-000000000001'
  and code in ('D1', 'D2');

update org_members
set active = false
where user_id = '00000000-0000-0000-0000-000000000002';

do $$ begin
  assert (select count(*) from manager_departments
    where user_id = '00000000-0000-0000-0000-000000000002') = 0,
    'deactivation removes manager mappings';
end $$;

-- Additional security regression tests.
-- Run as the organization administrator.
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';

-- An archived department must not receive a new manager mapping.
do $$
begin
  update org_members
  set active = true
  where organization_id = '10000000-0000-0000-0000-000000000001'
    and user_id = '00000000-0000-0000-0000-000000000002';

  update departments
  set archived_at = now()
  where organization_id = '10000000-0000-0000-0000-000000000001'
    and code = 'D3';

  begin
    insert into manager_departments
    values (
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      (select id from departments
       where organization_id = '10000000-0000-0000-0000-000000000001'
         and code = 'D3')
    );
    raise exception 'ARCHIVED_DEPARTMENT_MAPPING_WAS_ALLOWED';
  exception when raise_exception then
    if sqlerrm <> 'DEPARTMENT_ARCHIVED' then
      raise;
    end if;
  end;
end $$;

-- An inactive manager must not receive a new mapping.
do $$
begin
  update org_members
  set active = false
  where organization_id = '10000000-0000-0000-0000-000000000001'
    and user_id = '00000000-0000-0000-0000-000000000002';

  begin
    insert into manager_departments
    select organization_id, '00000000-0000-0000-0000-000000000002', id
    from departments
    where organization_id = '10000000-0000-0000-0000-000000000001'
      and code = 'D2';

    raise exception 'INACTIVE_MANAGER_MAPPING_WAS_ALLOWED';
  exception when raise_exception then
    if sqlerrm <> 'NOT_A_DEPARTMENT_MANAGER' then
      raise;
    end if;
  end;
end $$;

-- A mapping cannot combine an organization-A membership with an organization-B department.
-- Run outside the authenticated role so RLS does not hide the foreign department.
reset role;

set test.uid = '';

update org_members
set role = 'DEPARTMENT_MANAGER',
    active = true
where organization_id = '10000000-0000-0000-0000-000000000001'
  and user_id = '00000000-0000-0000-0000-000000000002';

do $$
begin
  begin
    insert into manager_departments
    select
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002',
      id
    from departments
    where organization_id = '10000000-0000-0000-0000-000000000002'
      and code = 'D4';

    raise exception 'CROSS_ORGANIZATION_MAPPING_WAS_ALLOWED';
  exception
    when foreign_key_violation then
      null;
  end;
end
$$;
