-- SCRATCH plain PostgreSQL only; runs the 009-025 chain first. 2031-03-01 is a Saturday.
\ir leave_days_rls.sql
\ir ../../supabase/migrations/026_policy_selection.sql
\ir ../../supabase/migrations/026_policy_selection.sql
create function public.days(a date, b date) returns numeric language sql as $$ select public.leave_days(e.organization_id, e.id, t.id, a, b) from public.employee_records e, public.leave_types t where e.employee_code = 'E2' $$;
-- Published roster has E2 on 03-01 and 03-04. A later current roster overrides an older version of the same month.
do $$ begin
  assert public.days('2031-03-01', '2031-03-04') = 2, 'scheduled';
  assert public.days('2031-03-02', '2031-03-03') = 0, 'no assignments';
  perform must_fail($q$select public.days('2031-03-31', '2031-04-01')$q$, 'P0001');
end $$;
update public.workspace_state set payload = jsonb_set(payload, '{versions}', '[{"month":"2031-04","status":"PUBLISHED","assignments":[{"employeeId":"r2","date":"2031-04-01"}]},{"month":"2031-03","status":"PUBLISHED","assignments":[]}]');
do $$ begin assert public.days('2031-03-01', '2031-04-01') = 3, 'two months, current beats version'; end $$;
-- Policy window and activity.
update public.leave_policies set ends_on = '2031-03-31';
do $$ begin perform must_fail($q$select public.days('2031-03-31', '2031-04-01')$q$, 'P0001'); end $$;
update public.leave_policies set ends_on = null, active = false;
do $$ begin perform must_fail($q$select public.days('2031-03-01', '2031-03-04')$q$, 'P0001'); end $$;
update public.leave_policies set active = true, deduction = 'CALENDAR_DAYS', exclude_holidays = true;
update public.org_holidays set active = false;
do $$ begin assert public.days('2031-03-01', '2031-03-04') = 4, 'inactive holiday ignored'; end $$;
insert into public.org_holidays (organization_id, holiday_date, name, department_id)
  select organization_id, date '2031-03-02', 'Other', id from public.departments where code = 'TA'
  union all select organization_id, date '2031-03-04', 'Own', department_id from public.employee_records where employee_code = 'E2';
do $$ begin assert public.days('2031-03-01', '2031-03-04') = 3, 'only own department holiday'; end $$;
-- Ordinary employees cannot write, and cannot call the calculation.
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin
  perform must_fail($q$insert into org_holidays (organization_id, holiday_date, name) values ('10000000-0000-0000-0000-000000000001', '2031-05-01', 'x')$q$, '42501');
  update leave_policies set amount = 99;
  assert not exists (select 1 from leave_policies where amount = 99), 'employee cannot edit policy';
  perform must_fail($q$select public.leave_days('10000000-0000-0000-0000-000000000001', gen_random_uuid(), gen_random_uuid(), '2031-01-01', '2031-01-01')$q$, '42501');
end $$;
reset role;
-- Approval, overdraft refusal, allowed negative balance and reversal.
insert into public.leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date)
  select e.organization_id, e.id, t.id, date '2031-05-05', date '2031-05-30' from public.employee_records e, public.leave_types t where e.employee_code = 'E2';
create temp table start_balance as select public.e2_balance() as n;
grant select on start_balance to authenticated;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$ begin perform must_fail($q$update leave_requests set status = 'APPROVED' where start_date = '2031-05-05'$q$, 'P0001'); end $$;
update leave_policies set allow_negative = true;
update leave_requests set status = 'APPROVED' where start_date = '2031-05-05';
do $$ begin assert public.e2_balance() = (select n from start_balance) - 26, 'negative allowed'; end $$;
update leave_requests set status = 'CANCELLED' where start_date = '2031-05-05';
do $$ begin assert public.e2_balance() = (select n from start_balance), 'reversed'; end $$;
reset role;
-- Rollbacks keep ledger history.
create temp table before_rollback as select count(*) as n from public.leave_ledger;
\ir ../../supabase/rollback/026_policy_selection.down.sql
\ir ../../supabase/rollback/025_deduction_calendars.down.sql
do $$ begin assert (select count(*) from public.leave_ledger) = (select n from before_rollback), 'ledger preserved'; end $$;
