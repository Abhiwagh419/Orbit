-- SCRATCH DATABASE ONLY. Fails if workspace_state already exists; rolls everything back.
begin;
create table public.workspace_state (id text primary key, payload jsonb not null);
\ir ../../supabase/migrations/008_consecutive_day_limit.sql
create function pg_temp.doc(lim jsonb, days int, note text default '') returns jsonb language sql as $$
  select jsonb_build_object('note', note,
    'data', jsonb_build_object('settings', jsonb_build_object('maxConsecutiveDays', lim)),
    'roster', jsonb_build_object('status', 'PUBLISHED', 'assignments', (select jsonb_agg(jsonb_build_object(
      'employeeId', 'e1', 'date', '2026-12-' || lpad(d::text, 2, '0'))) from generate_series(1, days) d))) $$;
create function pg_temp.expect(p jsonb, err text) returns void language plpgsql as $$
begin
  begin update public.workspace_state set payload = p;
  exception when raise_exception then
    if sqlerrm = err then return; end if; raise;
  end;
  if err is not null then raise exception 'expected %', err; end if;
end $$;
insert into public.workspace_state values ('w', pg_temp.doc('5', 5));
select pg_temp.expect(pg_temp.doc('5', 6), 'CONSECUTIVE_DAY_LIMIT_EXCEEDED'); -- over limit
select pg_temp.expect(pg_temp.doc('4', 5), 'CONSECUTIVE_DAY_LIMIT_EXCEEDED'); -- lowered only
select pg_temp.expect(pg_temp.doc('6', 5), null);        -- raised only
select pg_temp.expect(pg_temp.doc('6', 5, 'x'), null);   -- unrelated
select pg_temp.expect(pg_temp.doc('null', 5), null);     -- removed
select pg_temp.expect(pg_temp.doc('null', 9), null);
select pg_temp.expect(pg_temp.doc('8', 9), 'CONSECUTIVE_DAY_LIMIT_EXCEEDED');
select pg_temp.expect(pg_temp.doc(v::jsonb, 1), 'INVALID_CONSECUTIVE_DAY_LIMIT')
  from unnest(array['"5"', '0', '2.5', '32', 'true']) v;
select pg_temp.expect(p, 'INVALID_ASSIGNMENT_DATA') from (values
  (pg_temp.doc('20', 1) #- '{roster,assignments}'),
  (jsonb_set(pg_temp.doc('20', 1), '{roster,assignments}', '{}')),
  (jsonb_set(pg_temp.doc('20', 1), '{roster,assignments}', '[{"date":"2026-12-01"}]'))) t(p);
-- A row already in violation can still take unrelated updates.
alter table public.workspace_state disable trigger workspace_day_limit;
update public.workspace_state set payload = pg_temp.doc('2', 5);
alter table public.workspace_state enable trigger workspace_day_limit;
select pg_temp.expect(pg_temp.doc('2', 5, 'y'), null);
rollback;
