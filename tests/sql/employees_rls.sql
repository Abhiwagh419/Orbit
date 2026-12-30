-- SCRATCH plain PostgreSQL only; runs the earlier access tests first.
\ir teams_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/013_employees.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000004';
insert into employee_records (organization_id, employee_code, full_name, work_email, employment_type, department_id, user_id) values
  ('10000000-0000-0000-0000-000000000001','E1','One','one@x.io','INTERN','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003'),
  ('10000000-0000-0000-0000-000000000001','E2','Two','two@x.io','INTERN','20000000-0000-0000-0000-000000000002',null);
update employee_records set designation = 'Lead' where employee_code = 'E1';
do $$ begin
  assert (select count(*) from employee_records) = 2 and (select count(*) from employee_history) = 3, 'HR access and history';
  perform must_fail($q$insert into employee_records (organization_id, employee_code, full_name, work_email, employment_type, department_id) select organization_id, employee_code, 'x', 'z@x.io', 'INTERN', department_id from employee_records where employee_code = 'E1'$q$, '23505');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000006';
do $$ begin
  assert (select count(*) from employee_records) = 1, 'department scope';
  update employee_records set full_name = 'x';
  assert (select full_name from employee_records) = 'One', 'manager cannot edit';
end $$;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from employee_records) = 1 and (select count(*) from employee_history) = 0, 'self only'; end $$;
set test.uid = '00000000-0000-0000-0000-000000000005';
do $$ begin assert (select count(*) from employee_records) = 0, 'supervisor of another team sees nobody'; end $$;
