-- Restores the grants saved by 027. Functions created or re-created afterwards are left alone.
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
do $$ declare f record; g record; who text; begin
  if to_regclass('orbit_private.acl_027') is null then raise exception 'NO_SNAPSHOT: nothing to restore'; end if;
  if obj_description(to_regnamespace('orbit_private')::oid, 'pg_namespace') is distinct from 'created by orbit migration 027'
     or (select nspowner from pg_namespace where nspname = 'orbit_private') <> (select oid from pg_roles where rolname = current_user) then
    raise exception 'NOT_OURS: orbit_private was not created by migration 027'; end if;
  if not pg_temp.acl_027_intact() then raise exception 'SNAPSHOT_TAMPERED: acl_027 was altered; nothing restored'; end if;
  for f in select s.*, p.oid as live, p.proacl, p.proowner from orbit_private.acl_027 s left join pg_proc p on p.oid = s.fn loop
    if f.live is null then raise notice 'skipped missing function %', f.signature; continue; end if;
    if f.proowner <> f.owner then raise exception 'OWNER_CHANGED: %', f.signature; end if;
    for g in select distinct grantee from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) loop
      who := case when g.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(g.grantee)) end;
      execute format('revoke all on function %s from %s', f.live::regprocedure, who);
    end loop;
    for g in select * from aclexplode(f.acl) loop
      who := case when g.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(g.grantee)) end;
      execute format('grant execute on function %s to %s%s', f.live::regprocedure, who, case when g.is_grantable then ' with grant option' else '' end);
    end loop;
  end loop;
end $$;
drop table orbit_private.acl_027;
-- The schema goes only if nothing else is in it. No CASCADE anywhere.
do $$ begin
  if exists (select 1 from pg_depend where refclassid = 'pg_namespace'::regclass and refobjid = to_regnamespace('orbit_private')::oid) then
    raise notice 'orbit_private holds other objects and was kept';
  else
    drop schema orbit_private;
  end if;
end $$;
commit;
