-- SCRATCH plain PostgreSQL only; runs the 009-022 chain first.
\ir rest_publication_rls.sql
\ir ../../supabase/migrations/023_leave_ledger.sql
insert into public.leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date)
  select e.organization_id, e.id, t.id, d.a, d.b from public.employee_records e, public.leave_types t, (values (date '2031-03-01', date '2031-03-02'), (date '2031-04-01', date '2031-04-05')) d(a, b) where e.employee_code = 'E2';
create function public.e2_balance() returns numeric language sql as $$ select coalesce(sum(l.amount), 0) from public.leave_ledger l join public.employee_records e on e.id = l.employee_id where e.employee_code = 'E2' $$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000004';
insert into leave_policies (organization_id, leave_type_id, name, frequency, amount, max_balance, starts_on) select organization_id, id, 'p', 'MONTHLY', 2, 3, '2026-01-01' from leave_types;
select run_leave_accrual('10000000-0000-0000-0000-000000000001', '2026-02-15');
select run_leave_accrual('10000000-0000-0000-0000-000000000001', '2026-02-15');
do $$ begin assert public.e2_balance() = 3, 'capped and not duplicated'; end $$;
update leave_requests set status = 'APPROVED' where start_date = '2031-03-01';
do $$ begin
  assert public.e2_balance() = 1, 'deducted';
  perform must_fail($q$update leave_requests set status = 'APPROVED' where start_date = '2031-04-01'$q$, 'P0001');
  assert (select status from leave_requests where start_date = '2031-04-01') = 'PENDING', 'failed approval leaves no trace';
end $$;
update leave_requests set status = 'CANCELLED' where start_date = '2031-03-01';
do $$ begin
  assert public.e2_balance() = 3, 'reversed';
  perform must_fail($q$delete from leave_ledger$q$, '42501');
end $$;
