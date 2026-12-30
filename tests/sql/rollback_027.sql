-- SCRATCH only. Needs bootstrap + schema.sql + migrations through 026.
\set ON_ERROR_STOP 1
-- Fixtures with deliberately different privileges.
create function public.fx_default() returns int language sql security definer set search_path = '' as 'select 1';
create function public.fx_service() returns int language sql security definer set search_path = '' as 'select 1';
create function public.fx_owner() returns int language sql security definer set search_path = '' as 'select 1';
revoke all on function public.fx_service(), public.fx_owner() from public, anon, authenticated, service_role;
grant execute on function public.fx_service() to service_role with grant option;

create temp view privs as
  select p.oid::regprocedure::text as fn, p.proowner, p.prorettype = 'trigger'::regtype as trg, r.role,
    has_function_privilege(r.role, p.oid, 'execute') as can, has_function_privilege(r.role, p.oid, 'execute with grant option') as grantable
  from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(role)
  where p.pronamespace = 'public'::regnamespace and p.prosecdef
  union all
  select p.oid::regprocedure::text, p.proowner, p.prorettype = 'trigger'::regtype, 'PUBLIC',
    exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0), false
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef;
create temp view acls as
  select p.oid::regprocedure::text as fn, a.grantee, a.grantor, a.privilege_type, a.is_grantable
  from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = 'public'::regnamespace and p.prosecdef;
create temp table privs_before as select * from privs;
create temp table acls_before as select * from acls;

-- 1. An unrelated orbit_private must make the migration fail and stay as it was.
create schema orbit_private;
create table orbit_private.theirs (x int);
insert into orbit_private.theirs values (1);
\set ON_ERROR_STOP 0
\ir ../../supabase/migrations/027_definer_grants.sql
\set ON_ERROR_STOP 1
do $$ begin
  assert to_regclass('orbit_private.acl_027') is null and (select count(*) from orbit_private.theirs) = 1, 'foreign schema touched';
  assert obj_description(to_regnamespace('orbit_private')::oid, 'pg_namespace') is null, 'foreign schema marked';
  assert not exists (select * from privs except select * from privs_before), 'privileges changed by a refused migration';
end $$;
drop table orbit_private.theirs;
drop schema orbit_private;

-- 2. Absent schema: install, and re-run without changing the snapshot or any grant.
\ir ../../supabase/migrations/027_definer_grants.sql
create temp table first_snapshot as select fn, signature, owner, acl::text as acl from orbit_private.acl_027;
create temp table first_acls as select * from acls;
\ir ../../supabase/migrations/027_definer_grants.sql
do $$ begin
  assert not exists ((select fn, signature, owner, acl::text from orbit_private.acl_027 except select * from first_snapshot)
    union all (select * from first_snapshot except select fn, signature, owner, acl::text from orbit_private.acl_027)), 'snapshot changed on re-run';
  assert not exists ((select * from acls except select * from first_acls) union all (select * from first_acls except select * from acls)), 'grants changed on re-run';
end $$;
do $$ begin
  assert (select count(distinct fn) from privs_before) > 10, 'inventory is not empty';
  assert not exists (select 1 from privs where role in ('anon', 'PUBLIC') and can), 'anon or PUBLIC can still execute';
  assert not exists (select 1 from privs_before b join privs a using (fn, role) where b.can and not a.can and not b.trg and b.role in ('authenticated', 'service_role')), 'a signed-in role lost access';
  assert not exists (select 1 from privs a join privs_before b using (fn, role) where a.can and not b.can), 'access was broadened';
end $$;
-- 3. Anything unrelated inside makes a re-run refuse. Each object is tested alone.
create temp table privs_after as select * from privs;
create temp table saved as select * from orbit_private.acl_027;
-- Control: with nothing extra, the same probe must show the migration running.
grant execute on function public.fx_owner() to anon;
\ir ../../supabase/migrations/027_definer_grants.sql
do $$ begin assert not has_function_privilege('anon', 'public.fx_owner()', 'execute'), 'clean schema was refused'; end $$;
create table orbit_private.extra (x int);
\ir rollback_027_refuses.sql
drop table orbit_private.extra;
create view orbit_private.extra as select 1 as x;
\ir rollback_027_refuses.sql
drop view orbit_private.extra;
create sequence orbit_private.extra;
\ir rollback_027_refuses.sql
drop sequence orbit_private.extra;
create function orbit_private.extra() returns int language sql as 'select 1';
\ir rollback_027_refuses.sql
drop function orbit_private.extra();
create type orbit_private.extra as enum ('a');
\ir rollback_027_refuses.sql
drop type orbit_private.extra;
create index extra on orbit_private.acl_027 (owner);
\ir rollback_027_refuses.sql
drop index orbit_private.extra;
\ir rollback_027_refuses.sql
-- A changed marker or owner: both migration and rollback refuse, and the snapshot stays.
do $$ begin create role orbit_fx_other nologin; exception when duplicate_object then null; end $$;
comment on schema orbit_private is 'changed';
\ir rollback_027_refuses.sql
\set ON_ERROR_STOP 0
\ir ../../supabase/rollback/027_definer_grants.down.sql
\set ON_ERROR_STOP 1
do $$ begin assert to_regclass('orbit_private.acl_027') is not null, 'rollback accepted a changed schema'; end $$;
comment on schema orbit_private is 'created by orbit migration 027';
alter schema orbit_private owner to orbit_fx_other;
\ir rollback_027_refuses.sql
\set ON_ERROR_STOP 0
\ir ../../supabase/rollback/027_definer_grants.down.sql
\set ON_ERROR_STOP 1
do $$ begin assert to_regclass('orbit_private.acl_027') is not null, 'rollback accepted a changed schema'; end $$;
do $$ begin execute format('alter schema orbit_private owner to %I', current_user); end $$;
-- Structural tampering: migration and rollback both refuse; snapshot and grants stay.
create function public.fx_noop() returns trigger language plpgsql as 'begin return new; end';
alter table orbit_private.acl_027 alter column signature type varchar;
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 alter column signature type text;
alter table orbit_private.acl_027 alter column owner drop not null;
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 alter column owner set not null;
alter table orbit_private.acl_027 alter column signature set default 'x';
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 alter column signature drop default;
alter table orbit_private.acl_027 drop constraint acl_027_pkey;
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 add constraint acl_027_pkey primary key (fn);
alter table orbit_private.acl_027 drop constraint acl_027_pkey, add constraint acl_027_pkey primary key (fn, owner);
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 drop constraint acl_027_pkey, add constraint acl_027_pkey primary key (fn);
alter table orbit_private.acl_027 add constraint extra check (owner <> 0);
\ir rollback_027_tampered.sql
alter table orbit_private.acl_027 drop constraint extra;
create index extra on orbit_private.acl_027 (owner);
\ir rollback_027_tampered.sql
drop index orbit_private.extra;
create trigger extra before insert on orbit_private.acl_027 for each row execute function public.fx_noop();
\ir rollback_027_tampered.sql
drop trigger extra on orbit_private.acl_027;
create rule extra as on delete to orbit_private.acl_027 do also nothing;
\ir rollback_027_tampered.sql
drop rule extra on orbit_private.acl_027;
grant select on orbit_private.acl_027 to anon;
\ir rollback_027_tampered.sql
revoke select on orbit_private.acl_027 from anon;
-- Control: with nothing extra, the same probe must show the migration running.
grant execute on function public.fx_owner() to anon;
\ir ../../supabase/migrations/027_definer_grants.sql
do $$ begin assert not has_function_privilege('anon', 'public.fx_owner()', 'execute'), 'clean schema was refused'; end $$;
create table orbit_private.theirs (x int);
insert into orbit_private.theirs values (1);
\ir rollback_027_refuses.sql
\set ON_ERROR_STOP 0
-- 4. A rollback that fails part way keeps the snapshot and changes nothing.
do $$ begin create role orbit_fx_other nologin; exception when duplicate_object then null; end $$;
alter function public.fx_owner() owner to orbit_fx_other;
create temp table privs_changed as select * from privs;
\ir ../../supabase/rollback/027_definer_grants.down.sql
\set ON_ERROR_STOP 1
do $$ begin
  assert (select count(*) from orbit_private.acl_027) = (select count(*) from saved), 'snapshot lost';
  assert not exists (select fn, signature from (select fn, signature from saved except select fn, signature from orbit_private.acl_027) d(fn, signature)), 'snapshot altered';
  assert not exists ((select * from privs except select * from privs_changed) union all (select * from privs_changed except select * from privs)), 'failed rollback changed grants';
end $$;
do $$ begin execute format('alter function public.fx_owner() owner to %I', current_user); end $$;
do $$ begin assert not exists (select * from privs except select * from privs_after), 'owner restored'; end $$;

-- 5. Rollback restores grants and keeps the schema that holds someone else's table.
\ir ../../supabase/rollback/027_definer_grants.down.sql
do $$ begin
  assert not exists ((select * from privs except select * from privs_before) union all (select * from privs_before except select * from privs)), 'effective privileges or owners differ';
  assert not exists ((select * from acls except select * from acls_before) union all (select * from acls_before except select * from acls)), 'grant entries differ';
  assert to_regclass('orbit_private.acl_027') is null, 'snapshot removed';
end $$;
do $$ begin assert (select count(*) from orbit_private.theirs) = 1, 'unrelated object removed'; end $$;
drop table orbit_private.theirs;
drop schema orbit_private;

-- 6. With nothing else inside, rollback removes the schema it created.
\ir ../../supabase/migrations/027_definer_grants.sql
\ir ../../supabase/rollback/027_definer_grants.down.sql
do $$ begin
  assert to_regnamespace('orbit_private') is null, 'schema left behind';
  assert not exists ((select * from privs except select * from privs_before) union all (select * from privs_before except select * from privs)), 'second round differs';
end $$;
