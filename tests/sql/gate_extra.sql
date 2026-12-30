-- SCRATCH plain PostgreSQL only.
\ir ledger_policy_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/025_deduction_calendars.sql
\ir ../../supabase/migrations/026_policy_selection.sql
do $$ begin
  perform must_fail($q$insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, request_id)
    select organization_id, employee_id, leave_type_id, kind, amount, request_id from leave_ledger where kind = 'REVERSAL' limit 1$q$, '23505');
end $$;
-- Working days across months and on holiday boundaries. 2031-03-28 is a Friday.
update leave_policies set deduction = 'WORKING_DAYS', work_days = '{1,2,3,4,5}', exclude_holidays = true, ends_on = null, active = true;
create function public.span() returns numeric language sql as $$ select public.leave_days(e.organization_id, e.id, t.id, '2031-03-28', '2031-04-02') from employee_records e, leave_types t where e.employee_code = 'E2' $$;
do $$ begin assert public.span() = 4, 'across months'; end $$;
insert into org_holidays (organization_id, holiday_date, name) select '10000000-0000-0000-0000-000000000001', d, 'h' from unnest(array[date '2031-03-27', date '2031-04-03']) d;
do $$ begin assert public.span() = 4, 'outside the range'; end $$;
insert into org_holidays (organization_id, holiday_date, name) select '10000000-0000-0000-0000-000000000001', d, 'h' from unnest(array[date '2031-03-28', date '2031-04-02']) d;
do $$ begin assert public.span() = 2, 'first and last day'; end $$;
-- Another organization's administrator.
insert into profiles values ('00000000-0000-0000-0000-000000000007');
insert into org_members (organization_id, user_id, role) values ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000007','ORG_ADMIN');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000007';
do $$ begin
  assert (select count(*) from leave_policies) = 0 and (select count(*) from leave_ledger) = 0 and (select count(*) from org_holidays) = 0, 'cross-org read';
  perform must_fail($q$insert into org_holidays (organization_id, holiday_date, name) values ('10000000-0000-0000-0000-000000000001', '2031-09-01', 'x')$q$, '42501');
  update org_holidays set name = 'hijack'; update leave_policies set amount = 99;
end $$;
-- An ordinary employee against each sensitive operation.
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin
  perform must_fail($q$insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount) values ('10000000-0000-0000-0000-000000000001', gen_random_uuid(), gen_random_uuid(), 'ADJUSTMENT', 5)$q$, '42501');
  perform must_fail($q$delete from leave_ledger$q$, '42501');
  perform must_fail($q$select run_leave_accrual('10000000-0000-0000-0000-000000000001', current_date)$q$, 'P0001');
  perform must_fail($q$select reconcile_leave(gen_random_uuid(), true)$q$, 'P0001');
  update leave_types set tracking = 'UNTRACKED';
end $$;
reset role;
do $$ begin assert not exists (select 1 from org_holidays where name = 'hijack') and not exists (select 1 from leave_policies where amount = 99)
  and not exists (select 1 from leave_types where tracking = 'UNTRACKED'), 'unauthorized write'; end $$;
set role anon;
do $$ begin perform public.must_fail('select 1 from public.leave_ledger', '42501'); end $$;
