-- SCRATCH plain PostgreSQL only; runs the 009-017 chain first.
\ir leave_publication_rls.sql
\ir ../../supabase/migrations/018_roster_identity.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';
insert into roster_identity (organization_id, roster_employee_id, employee_id) select organization_id, 'r1', id from employee_records where employee_code = 'E1';
do $$ begin perform public.must_fail($q$insert into roster_identity (organization_id, roster_employee_id, employee_id) select organization_id, 'r2', id from employee_records where employee_code = 'E1'$q$, '23505'); end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin perform public.must_fail($q$insert into roster_identity (organization_id, roster_employee_id, employee_id) select organization_id, 'r3', id from employee_records where employee_code = 'E3'$q$, '42501'); end $$;
reset role;
set test.uid = '';
do $$ begin perform public.must_fail(format('update public.workspace_state set payload = %L', jsonb_set(pg_temp.w('2030-01-02'), '{data,employees,0,code}', '"zzz"')), 'P0001'); end $$;
