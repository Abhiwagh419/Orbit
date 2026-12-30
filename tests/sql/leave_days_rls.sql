-- SCRATCH plain PostgreSQL only; runs the 009-024 chain first. 2031-03-01 is a Saturday.
\ir ledger_policy_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/025_deduction_calendars.sql
create function public.e2_days() returns numeric language sql as $$ select public.leave_days(e.organization_id, e.id, t.id, '2031-03-01', '2031-03-04') from public.employee_records e, public.leave_types t where e.employee_code = 'E2' $$;
do $$ begin assert public.e2_days() = 4, 'calendar'; end $$;
update public.leave_policies set deduction = 'WORKING_DAYS', work_days = '{1,2,3,4,5}';
do $$ begin assert public.e2_days() = 2, 'working'; end $$;
insert into public.org_holidays (organization_id, holiday_date, name) select organization_id, '2031-03-03', 'H' from public.leave_types;
update public.leave_policies set exclude_holidays = true;
do $$ begin assert public.e2_days() = 1, 'holiday'; end $$;
update public.leave_policies set deduction = 'SCHEDULED_WORKDAYS';
do $$ begin perform public.must_fail('select public.e2_days()', 'P0001'); end $$;
update public.leave_policies set unscheduled_fallback = 'WORKING_DAYS';
do $$ begin assert public.e2_days() = 1, 'fallback'; end $$;
update public.leave_policies set unscheduled_fallback = 'REJECT';
update public.workspace_state set payload = '{"data":{"employees":[{"id":"r2","code":"E2"}]},"roster":{"month":"2031-03","status":"PUBLISHED","assignments":[{"employeeId":"r2","date":"2031-03-01"},{"employeeId":"r2","date":"2031-03-04"}]}}';
do $$ begin assert public.e2_days() = 2, 'scheduled weekend shift counts'; end $$;
