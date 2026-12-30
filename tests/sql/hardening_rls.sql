-- SCRATCH plain PostgreSQL only; runs the whole 009-015 chain first.
\ir leave_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/016_access_corrections.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';
do $$ begin
  perform must_fail($q$insert into team_members (organization_id, team_id, user_id) select organization_id, id, '00000000-0000-0000-0000-000000000003' from teams where code = 'TA'$q$, 'P0001');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
update employee_records set department_id = '20000000-0000-0000-0000-000000000001' where employee_code = 'E1';
do $$ begin assert (select count(*) from team_members where user_id = '00000000-0000-0000-0000-000000000003' and ended_at is null) = 0, 'transfer ends old team'; end $$;
insert into employee_records (organization_id, employee_code, full_name, work_email, employment_type, department_id, user_id)
  values ('10000000-0000-0000-0000-000000000001','E3','HR','hr@x.io','FULL_TIME','20000000-0000-0000-0000-000000000001',auth.uid());
insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date) select e.organization_id, e.id, t.id, '2031-01-01', '2031-01-01' from employee_records e, leave_types t where e.employee_code = 'E3';
update employee_records set user_id = null where employee_code = 'E3';
do $$ begin perform must_fail($q$update leave_requests set status = 'APPROVED' where start_date = '2031-01-01'$q$, 'P0001'); end $$;
