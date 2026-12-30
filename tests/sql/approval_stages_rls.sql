-- SCRATCH plain PostgreSQL only.
\ir ledger_policy_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/025_deduction_calendars.sql
\ir ../../supabase/migrations/026_policy_selection.sql
\ir ../../supabase/migrations/028_approval_stages.sql
insert into leave_approval_stages (organization_id, leave_type_id, step, approver) select organization_id, id, s.step, s.who from leave_types, (values (1, 'DEPARTMENT_MANAGER'), (2, 'HR_MANAGER')) s(step, who);
insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date, requested_by)
  select e.organization_id, e.id, t.id, '2032-06-01', '2032-06-01', e.user_id from employee_records e, leave_types t where e.employee_code = 'E1';
create function public.deductions() returns bigint language sql as $$ select count(*) from public.leave_ledger l join public.leave_requests r on r.id = l.request_id where r.start_date = '2032-06-01' $$;
create function public.act(ok boolean, note text) returns void language sql as $$ select public.decide_leave(id, ok, note) from public.leave_requests where start_date = '2032-06-01' $$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin perform must_fail('select public.act(true, '''')', 'P0001'); end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin
  perform must_fail('select public.act(true, '''')', 'P0001');
  perform must_fail($q$update leave_requests set status = 'APPROVED' where start_date = '2032-06-01'$q$, 'P0001');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000006';
select public.act(true, '');
do $$ begin
  assert (select status from leave_requests where start_date = '2032-06-01') = 'PENDING' and public.deductions() = 0, 'first step only';
  perform must_fail('select public.act(true, '''')', 'P0001');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin perform must_fail('select public.act(false, '' '')', 'P0001'); end $$;
select public.act(true, '');
do $$ begin
  assert (select status from leave_requests where start_date = '2032-06-01') = 'APPROVED' and public.deductions() = 1, 'approved and deducted once';
  perform must_fail('select public.act(true, '''')', 'P0001');
end $$;
