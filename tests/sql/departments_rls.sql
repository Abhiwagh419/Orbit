-- SCRATCH plain PostgreSQL only (stubs the auth schema). Use a throwaway database: changes persist.
\set ON_ERROR_STOP 1
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to authenticated;
create table public.profiles (id uuid primary key);
\ir ../../supabase/migrations/009_departments_rbac.sql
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
