-- Apply after 026. Removes anon/PUBLIC execute from SECURITY DEFINER functions. Original grants are saved for rollback. Safe to re-run.
begin;
-- Structure check for orbit_private.acl_027. Identical in the migration and the rollback.
create or replace function pg_temp.acl_027_intact() returns boolean language plpgsql as $fn$
declare t oid := coalesce(to_regclass('orbit_private.acl_027')::oid, 0); me oid := (select oid from pg_roles where rolname = current_user);
begin
  return exists (select 1 from pg_class where oid = t and relkind = 'r' and relpersistence = 'p' and relowner = me and reloptions is null
      and not relrowsecurity and not relforcerowsecurity and not relhassubclass and not relispartition)
    and not exists (select 1 from pg_inherits where inhrelid = t or inhparent = t)
    and not exists (select 1 from pg_class c, aclexplode(c.relacl) a where c.oid = t and a.grantee <> me)
    and (select count(*) from pg_attribute where attrelid = t and attnum > 0) = 4
    and not exists (
      select attnum::int, attname::text, atttypid, atttypmod, attnotnull, atthasdef, attgenerated::text, attidentity::text, attacl is null,
          attcollation = (select typcollation from pg_type where oid = atttypid)
        from pg_attribute where attrelid = t and attnum > 0
      except values (1, 'fn', 'oid'::regtype::oid, -1, true, false, '', '', true, true), (2, 'signature', 'text'::regtype::oid, -1, true, false, '', '', true, true),
        (3, 'owner', 'oid'::regtype::oid, -1, true, false, '', '', true, true), (4, 'acl', 'aclitem[]'::regtype::oid, -1, true, false, '', '', true, true))
    -- PostgreSQL 18 also lists NOT NULL here (contype n); nullability is checked above.
    and (select count(*) from pg_constraint where conrelid = t and contype <> 'n') = 1
    and exists (select 1 from pg_constraint where conrelid = t and contype = 'p' and conname = 'acl_027_pkey' and conkey = '{1}'::smallint[] and not condeferrable)
    and not exists (select 1 from pg_constraint where (conrelid = t and not convalidated) or confrelid = t)
    and (select count(*) from pg_index where indrelid = t) = 1
    and exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid join pg_am am on am.oid = c.relam join pg_opclass o on o.oid = i.indclass[0]
      where i.indrelid = t and c.relname = 'acl_027_pkey' and am.amname = 'btree' and o.opcdefault and i.indisprimary and i.indisunique and i.indisvalid
        and i.indisready and i.indimmediate and i.indnatts = 1 and i.indkey[0] = 1 and i.indexprs is null and i.indpred is null)
    and not exists (select 1 from pg_trigger where tgrelid = t)
    and not exists (select 1 from pg_rewrite where ev_class = t)
    and not exists (select 1 from pg_policy where polrelid = t)
    and not exists (select 1 from pg_statistic_ext where stxrelid = t);
end $fn$;
-- Reuse orbit_private only if it is marked, owned by us and holds nothing but the snapshot table and that table's own objects.
do $$ declare s oid := to_regnamespace('orbit_private')::oid; t oid; me oid := (select oid from pg_roles where rolname = current_user);
  rels oid[]; types oid[]; begin
  if s is null then
    create schema orbit_private;
    comment on schema orbit_private is 'created by orbit migration 027';
    return;
  end if;
  if obj_description(s, 'pg_namespace') is distinct from 'created by orbit migration 027' or (select nspowner from pg_namespace where oid = s) <> me then
    raise exception 'ORBIT_PRIVATE_EXISTS: orbit_private is not marked and owned by migration 027'; end if;
  t := coalesce(to_regclass('orbit_private.acl_027')::oid, 0);
  if t <> 0 and not pg_temp.acl_027_intact() then
    raise exception 'ORBIT_PRIVATE_EXISTS: acl_027 does not match the structure this migration creates'; end if;
  rels := array(select t union all select indexrelid from pg_index where indrelid = t and indisprimary);
  types := array(select oid from pg_type where typrelid = t and t <> 0 union all select typarray from pg_type where typrelid = t and t <> 0);
  if exists (select 1 from pg_class where relnamespace = s and oid <> all (rels))
      or exists (select 1 from pg_proc where pronamespace = s)
      or exists (select 1 from pg_type where typnamespace = s and oid <> all (types))
      or exists (select 1 from pg_depend d where d.refclassid = 'pg_namespace'::regclass and d.refobjid = s and not (
        (d.classid = 'pg_class'::regclass and d.objid = any (rels)) or (d.classid = 'pg_type'::regclass and d.objid = any (types))
        or (d.classid = 'pg_constraint'::regclass and d.objid in (select oid from pg_constraint where conrelid = t)))) then
    raise exception 'ORBIT_PRIVATE_EXISTS: orbit_private holds other objects'; end if;
end $$;
revoke all on schema orbit_private from public;
create table if not exists orbit_private.acl_027 (fn oid primary key, signature text not null, owner oid not null, acl aclitem[] not null);
revoke all on orbit_private.acl_027 from public, anon, authenticated, service_role;
do $$ begin if not pg_temp.acl_027_intact() then raise exception 'SNAPSHOT_STRUCTURE: the snapshot table is not as expected'; end if; end $$;
do $$ declare f record; begin
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.pronamespace = 'public'::regnamespace and p.prosecdef and a.grantor <> p.proowner) then
    raise exception 'UNEXPECTED_GRANTOR: these grants could not be restored exactly'; end if;
  insert into orbit_private.acl_027 select oid, oid::regprocedure::text, proowner, coalesce(proacl, acldefault('f', proowner))
    from pg_proc where pronamespace = 'public'::regnamespace and prosecdef on conflict do nothing;
  for f in select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype as trg,
      has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('service_role', p.oid, 'execute') as svc
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    -- Keep only what each role already had, now as a direct grant. Triggers need none.
    if f.auth and not f.trg then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.svc and not f.trg then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and has_function_privilege('anon', oid, 'execute')) then
    raise exception 'ANON_STILL_EXECUTES: check function ownership'; end if;
end $$;
commit;
