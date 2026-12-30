-- SCRATCH plain PostgreSQL only; runs the 009-019 chain first.
\ir status_rls.sql
\ir ../../supabase/migrations/020_shift_link_and_status_order.sql
insert into public.shift_identity (organization_id, roster_shift_id, shift_id) select organization_id, 's1', id from public.shifts where code = 'N1';
do $$ begin perform public.must_fail(format('update public.workspace_state set payload = %L', jsonb_set(pg_temp.w('2030-01-16'), '{data,employees,0,shiftId}', '"s1"')), 'P0001'); end $$;
insert into public.employee_shifts (organization_id, employee_id, shift_id) select e.organization_id, e.id, s.id from public.employee_records e, public.shifts s where e.employee_code = 'E1' and s.code = 'N1';
update public.workspace_state set payload = jsonb_set(pg_temp.w('2030-01-17'), '{data,employees,0,shiftId}', '"s1"');
update public.employee_records set status = 'SUSPENDED', status_since = '2030-01-10' where employee_code = 'E1';
do $$ declare p uuid := (select id from public.employee_records where employee_code = 'E1'); begin
  assert public.employee_status_on(p, '2030-01-09') = 'ACTIVE' and public.employee_status_on(p, '2030-01-15') = 'SUSPENDED'
    and public.employee_status_on(p, '2030-02-02') = 'RESIGNED', 'effective date order';
end $$;
