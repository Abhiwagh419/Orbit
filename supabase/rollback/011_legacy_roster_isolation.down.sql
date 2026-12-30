-- WARNING: reopens roster data to the old, non organization-scoped policies.
begin;
do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public'
    and policyname in ('legacy_owner_only','legacy_read','legacy_insert','legacy_update','legacy_delete') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop trigger guard_legacy on public.workspace_state;
drop function public.guard_legacy_workspace(), public.legacy_access(uuid), public.legacy_access_allowed();
drop table public.legacy_workspace_owner;
commit;
