-- SCRATCH plain PostgreSQL only; runs the earlier access tests first.
\ir shifts_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/015_leave.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000004';
insert into leave_types (organization_id, code, name) values ('10000000-0000-0000-0000-000000000001','CL','Casual');
set test.uid = '00000000-0000-0000-0000-000000000003';
insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date) select e.organization_id, e.id, t.id, '2030-01-01', '2030-01-03' from employee_records e, leave_types t;
do $$ begin
  perform must_fail($q$insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date) select organization_id, employee_id, leave_type_id, '2030-01-03', '2030-01-04' from leave_requests$q$, '23P01');
  perform must_fail($q$update leave_requests set status = 'APPROVED'$q$, 'P0001');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000006';
do $$ begin assert (select count(*) from leave_requests) = 0, 'other department'; end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
update leave_requests set status = 'APPROVED';
do $$ begin assert (select status = 'APPROVED' and decided_by = auth.uid() from leave_requests), 'HR approves'; end $$;
