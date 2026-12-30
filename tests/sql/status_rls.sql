-- SCRATCH plain PostgreSQL only; runs the 009-018 chain first.
\ir identity_rls.sql
\ir ../../supabase/migrations/019_status_dates.sql
update public.employee_records set status = 'RESIGNED', status_since = '2030-02-01' where employee_code = 'E1';
update public.workspace_state set payload = pg_temp.w('2030-01-15');
do $$ begin perform public.must_fail(format('update public.workspace_state set payload = %L', pg_temp.w('2030-02-02')), 'P0001'); end $$;
