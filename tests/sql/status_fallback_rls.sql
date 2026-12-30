-- SCRATCH plain PostgreSQL only; runs the 009-020 chain first.
\ir shift_publication_rls.sql
\ir ../../supabase/migrations/021_status_fallback.sql
update public.employee_records set status = 'SUSPENDED' where employee_code = 'E3';
delete from public.employee_history where employee_id = (select id from public.employee_records where employee_code = 'E3');
do $$ begin assert public.employee_status_on((select id from public.employee_records where employee_code = 'E3'), '2030-01-01') = 'SUSPENDED', 'no history fallback'; end $$;
