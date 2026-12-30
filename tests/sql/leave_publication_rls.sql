-- SCRATCH plain PostgreSQL only; runs the 009-016 chain first.
\ir hardening_rls.sql
reset role;
set test.uid = '';
alter table public.workspace_state add column payload jsonb;
\ir ../../supabase/migrations/017_leave_publication_guard.sql
create function pg_temp.w(d text) returns jsonb language sql as $$
  select jsonb_build_object('data', jsonb_build_object('employees', jsonb_build_array(jsonb_build_object('id','r1','code','e1'))),
    'roster', jsonb_build_object('status','PUBLISHED','assignments', jsonb_build_array(jsonb_build_object('employeeId','r1','date',d)))) $$;
do $$ begin perform public.must_fail(format('update public.workspace_state set payload = %L', pg_temp.w('2030-01-02')), 'P0001'); end $$;
update public.workspace_state set payload = pg_temp.w('2030-01-04');
