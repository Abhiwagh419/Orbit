-- Stand-in for the workspace table of migration 001, then migration 011 and its isolation checks.
-- Moved out of departments_rls.sql, which no longer carries them. Runs after it, as superuser.
set test.uid = '';
create table public.workspace_state (id text primary key);
alter table public.workspace_state enable row level security;
create policy open_all on public.workspace_state for all to authenticated using (true) with check (true);
grant all on public.workspace_state to authenticated;
insert into workspace_state values ('w');
\ir ../../supabase/migrations/011_legacy_roster_isolation.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';
do $$ begin assert (select count(*) from workspace_state) = 0, 'unclaimed roster is closed'; end $$;
reset role;
insert into legacy_workspace_owner (organization_id) values ('10000000-0000-0000-0000-000000000001');
set role authenticated;
do $$ begin assert (select count(*) from workspace_state) = 1, 'owner admin reads'; end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin assert (select count(*) from workspace_state) = 0, 'HR is blocked'; end $$;
reset role;
do $$ begin update workspace_state set id = id; raise exception 'bypass';
  exception when raise_exception then assert sqlerrm = 'LEGACY_ACCESS_DENIED', sqlerrm; end $$;
