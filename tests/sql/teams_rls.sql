-- SCRATCH plain PostgreSQL only. Runs the department checks first; changes persist.
\ir departments_rls.sql
\ir legacy_isolation.sql
set test.uid = '';
\ir ../../supabase/migrations/012_teams.sql
create function public.must_fail(q text, code text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlstate = code then return; end if; raise; end;
  raise exception 'allowed: %', q;
end $$;
insert into profiles values ('00000000-0000-0000-0000-000000000005'), ('00000000-0000-0000-0000-000000000006');
insert into org_members (organization_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','SUPERVISOR'),
  ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','DEPARTMENT_MANAGER');
insert into departments (id, organization_id, code, name) values
  ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','TA','A'),
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','TB','B');
insert into manager_departments values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000001');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';
insert into teams (organization_id, department_id, code, name) select organization_id, id, code, name from departments where code in ('TA','TB');
insert into team_supervisors (organization_id, team_id, user_id) select organization_id, id, '00000000-0000-0000-0000-000000000005' from teams where code = 'TA';
insert into team_members (organization_id, team_id, user_id) select organization_id, id, '00000000-0000-0000-0000-000000000003' from teams where code = 'TA';
set test.uid = '00000000-0000-0000-0000-000000000006';
do $$ begin
  assert (select count(*) from teams) = 1, 'manager scope';
  perform must_fail($q$insert into teams (organization_id, department_id, code, name) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','XX','x')$q$, '42501');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000005';
do $$ begin
  assert (select count(*) from teams) = 1, 'supervisor scope';
  update teams set name = 'hijack';
  assert (select name from teams) = 'A', 'supervisor cannot edit';
  perform must_fail($q$insert into team_members (organization_id, team_id, user_id) select organization_id, id, auth.uid() from teams$q$, '42501');
end $$;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from teams) = 1 and (select count(*) from team_members) = 1 and (select count(*) from team_supervisors) = 0, 'employee self access'; end $$;
set test.uid = '00000000-0000-0000-0000-000000000001';
insert into team_members (organization_id, team_id, user_id) select organization_id, id, '00000000-0000-0000-0000-000000000003' from teams where code = 'TB';
do $$ begin
  assert (select count(*) from team_members) = 2 and (select count(*) from team_members where ended_at is null) = 1, 'transfer keeps history';
  perform must_fail($q$update teams set lead_user_id = '00000000-0000-0000-0000-000000000003' where code = 'TA'$q$, 'P0001');
  perform must_fail($q$insert into teams (organization_id, department_id, code, name) select organization_id, department_id, code, name from teams where code = 'TA'$q$, '23505');
  perform must_fail($q$delete from team_members$q$, '42501');
  assert (select count(*) from org_audit_events where entity_type like 'team%') >= 5, 'audited';
end $$;
