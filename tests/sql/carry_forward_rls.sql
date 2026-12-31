-- SCRATCH plain PostgreSQL only.
\ir ledger_policy_rls.sql
reset role;
set test.uid = '';
\ir ../../supabase/migrations/025_deduction_calendars.sql
\ir ../../supabase/migrations/026_policy_selection.sql
\ir ../../supabase/migrations/028_approval_stages.sql
\ir ../../supabase/migrations/029_carry_forward.sql
-- One leave type per case, all for E2: opening 10 in 2024, then later activity.
create function public.setup(c text, later numeric[]) returns void language plpgsql as $$
declare o uuid := '10000000-0000-0000-0000-000000000001'; t uuid; e uuid := (select id from public.employee_records where employee_code = 'E2'); x numeric; d date := '2025-01-10';
begin
  insert into public.leave_types (organization_id, code, name) values (o, c, c) returning id into t;
  if c <> 'NORULE' then insert into public.leave_year_rules (organization_id, leave_type_id, year, carry_cap, expiry_months) values (o, t, 2024, 4, 3); end if;
  insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on) values (o, e, t, 'ADJUSTMENT', 10, '2024-06-01');
  foreach x in array later loop
    insert into public.leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on) values (o, e, t, 'ADJUSTMENT', x, d); d := d + 30;
  end loop;
end $$;
create function public.bal(c text) returns numeric language sql as $$ select coalesce(sum(l.amount), 0) from public.leave_ledger l join public.leave_types t on t.id = l.leave_type_id where t.code = c $$;
select setup('PLAIN', '{}'), setup('OVER', '{-8}'), setup('ACCR', '{5,-8}'), setup('SMALL', '{-3}'), setup('NORULE', '{}');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin perform must_fail($q$select run_carry_forward('10000000-0000-0000-0000-000000000001', 2024)$q$, 'P0001'); end $$;
set test.uid = '00000000-0000-0000-0000-000000000004';
select run_carry_forward('10000000-0000-0000-0000-000000000001', 2024);
do $$ begin
  assert bal('PLAIN') = 4 and bal('SMALL') = 1 and bal('ACCR') = 1, 'cap with later activity';
  assert bal('OVER') = 2 and bal('NORULE') = 10, 'skipped types untouched';
  assert (select count(*) from leave_carry_forwards where year = 2024 and carried = 4 and forfeited = 6) = 3, 'records';
  assert jsonb_array_length(run_carry_forward('10000000-0000-0000-0000-000000000001', 2024) -> 'processed') = 0, 'repeatable';
  perform must_fail($q$insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on) select organization_id, employee_id, leave_type_id, 'ADJUSTMENT', 1, '2024-07-01' from leave_carry_forwards limit 1$q$, 'P0001');
  perform must_fail($q$update leave_ledger set amount = 0$q$, '42501');
end $$;
select run_leave_expiry('10000000-0000-0000-0000-000000000001');
do $$ begin
  -- PLAIN loses all 4. SMALL used 3 in the window, loses 1. ACCR used more than 4, loses nothing.
  assert bal('PLAIN') = 0 and bal('SMALL') = 0 and bal('ACCR') = 1, 'expiry';
  assert jsonb_array_length(run_leave_expiry('10000000-0000-0000-0000-000000000001') -> 'processed') = 0, 'expiry repeatable';
end $$;
