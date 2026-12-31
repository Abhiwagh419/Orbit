-- SCRATCH plain PostgreSQL only; runs the 009-023 chain first.
\ir ledger_rls.sql
reset role;
\ir ../../supabase/migrations/024_leave_corrections.sql
\ir ../../supabase/migrations/031_reconciliation_duplicate_guard.sql
set role authenticated;
update leave_types set tracking = 'UNTRACKED';
update leave_requests set status = 'APPROVED' where start_date = '2031-04-01';
update leave_types set tracking = 'TRACKED';
select reconcile_leave(id, false) from leave_requests where start_date = '2031-04-01';
do $$ begin
  assert public.e2_balance() = 3, 'recorded without a second deduction';
  perform must_fail($q$select reconcile_leave(id, true) from leave_requests where start_date = '2031-04-01'$q$, '23505');
end $$;
update leave_requests set status = 'CANCELLED' where start_date = '2031-04-01';
update leave_policies set prorate = true;
insert into employee_records (organization_id, employee_code, full_name, work_email, employment_type, department_id, joined_on)
  values ('10000000-0000-0000-0000-000000000001','E4','Four','four@x.io','FULL_TIME','20000000-0000-0000-0000-000000000001','2026-01-16');
select run_leave_accrual('10000000-0000-0000-0000-000000000001', '2026-01-31');
do $$ begin assert (select l.amount from leave_ledger l join employee_records e on e.id = l.employee_id where e.employee_code = 'E4') = 1.03, 'prorated'; end $$;
