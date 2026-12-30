-- Run with one structural change in place. Tries the migration, then the rollback. Each file is its own
-- transaction, so a refused one is rolled back before the next starts.
create table public.fx_bystander (x int);
insert into public.fx_bystander values (1);
create temp table held as select x::text as r from orbit_private.acl_027 x;
create temp table grants_held as select * from acls;

-- 1. Migration. A temporary anon grant is the sentinel: a successful run would revoke it.
\ir rollback_027_refuses.sql
do $$ begin
  assert to_regclass('orbit_private.acl_027') is not null, 'migration removed the snapshot';
  assert not exists ((select x::text from orbit_private.acl_027 x except all select r from held) union all (select r from held except all select x::text from orbit_private.acl_027 x)), 'migration changed the snapshot';
  assert not exists ((select * from acls except select * from grants_held) union all (select * from grants_held except select * from acls)), 'migration changed grants';
  assert (select count(*) from public.fx_bystander) = 1, 'migration removed an unrelated object';
end $$;

-- 2. Rollback, with an unrelated object beside the snapshot. A successful run would drop acl_027.
create table orbit_private.bystander (x int);
insert into orbit_private.bystander values (1);
\set ON_ERROR_STOP 0
\ir ../../supabase/rollback/027_definer_grants.down.sql
\set ON_ERROR_STOP 1
do $$ begin
  assert to_regclass('orbit_private.acl_027') is not null, 'rollback accepted a tampered snapshot';
  assert not exists ((select x::text from orbit_private.acl_027 x except all select r from held) union all (select r from held except all select x::text from orbit_private.acl_027 x)), 'rollback changed the snapshot';
  assert not exists ((select * from acls except select * from grants_held) union all (select * from grants_held except select * from acls)), 'rollback changed grants';
  assert (select count(*) from orbit_private.bystander) = 1 and (select count(*) from public.fx_bystander) = 1, 'rollback removed an unrelated object';
end $$;
drop table orbit_private.bystander, public.fx_bystander, held, grants_held;
