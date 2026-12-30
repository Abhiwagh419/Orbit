-- SCRATCH plain PostgreSQL only; runs the earlier access tests first.
\ir employees_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/014_shifts.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000006';
insert into shifts (organization_id, department_id, code, name, start_time, end_time, break_minutes)
  values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','N1','Night','22:00','06:00',30);
insert into employee_shifts (organization_id, employee_id, shift_id) select e.organization_id, e.id, s.id from employee_records e, shifts s where e.employee_code = 'E1';
do $$ begin
  assert (select paid_minutes from shifts) = 450, 'overnight paid minutes';
  perform must_fail($q$insert into shifts (organization_id, department_id, code, name, start_time, end_time) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','N2','x','09:00','17:00')$q$, '42501');
  perform must_fail($q$insert into shifts (organization_id, code, name, start_time, end_time) values ('10000000-0000-0000-0000-000000000001','N3','x','09:00','17:00')$q$, '42501');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) from employee_shifts) = 1, 'own eligibility';
  delete from employee_shifts;
  assert (select count(*) from employee_shifts) = 1, 'employee cannot remove';
end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
update employee_records set department_id = '20000000-0000-0000-0000-000000000002' where employee_code = 'E1';
do $$ begin assert (select count(*) from employee_shifts) = 0, 'transfer prunes department shifts'; end $$;
