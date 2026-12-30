#!/usr/bin/env bash
# Database release gate. DISPOSABLE servers only: it creates cluster-wide roles and databases.
#   ORBIT_DISPOSABLE_DB=yes PGHOST=localhost PGUSER=postgres PGPASSWORD=... bash scripts/verify-db.sh
set -u -o pipefail
cd "$(dirname "$0")/.."
refuse() { echo "REFUSED: $1" >&2; exit 2; }
[ "${ORBIT_DISPOSABLE_DB:-}" = yes ] || refuse "set ORBIT_DISPOSABLE_DB=yes to confirm this server is disposable"
unset PGSERVICE PGHOSTADDR PGDATABASE PGOPTIONS
case "${PGHOST:-}" in
  '') refuse "set PGHOST explicitly" ;;
  *supabase*) refuse "Supabase hosts are never allowed" ;;
  localhost|127.0.0.1|::1|/*) ;;
  *) [ "${ORBIT_ALLOW_REMOTE:-}" = yes ] || refuse "remote host $PGHOST needs ORBIT_ALLOW_REMOTE=yes" ;;
esac
command -v psql >/dev/null && command -v createdb >/dev/null || { echo "BLOCKED: PostgreSQL client tools not found"; exit 2; }
others=$(psql -X -At -d postgres -c "select count(*) from pg_database where not datistemplate and datname <> 'postgres' and datname not like 'orbit_verify_%'") || { echo "BLOCKED: cannot connect"; exit 2; }
[ "$others" = 0 ] || refuse "server has other databases, so it is not disposable"
auth=$(psql -X -At -d postgres -c "select 1 from pg_namespace where nspname = 'auth'") || { echo "BLOCKED: cannot connect"; exit 2; }
[ -z "$auth" ] || refuse "an auth schema exists; this looks like a real project"

P=orbit_verify_$$; DIR=verification-logs/$(date +%Y%m%d-%H%M%S)-$$; mkdir -p "$DIR" || exit 2
SUMMARY=$DIR/summary.log; LOG=$SUMMARY; fail=0
psql -X -At -d postgres -c 'select version()' | tee "$SUMMARY"
new() { createdb "${P}_$1" >>"$LOG" 2>&1; }
run() { psql -X -v ON_ERROR_STOP=1 -d "${P}_$1" -f "$2" >>"$LOG" 2>&1; }
q() { psql -X -v ON_ERROR_STOP=1 -At -d "${P}_$1" -c "$2" 2>>"$LOG"; }
check() { LOG="$DIR/$1.log"; local r=PASS; "${@:2}" || { r=FAIL; fail=1; }; echo "$r $1" | tee -a "$SUMMARY"; }

installed=0
clean_install() {
  new clean && run clean tests/sql/supabase_bootstrap.sql && run clean supabase/schema.sql || return 1
  local f; for f in supabase/migrations/*.sql; do run clean "$f" || { echo "failed at $f" >>"$LOG"; return 1; }; done
  installed=1
}
# Security queries are meaningless on a partial install, so they fail there.
empty() { [ $installed = 1 ] || return 1; local out; out=$(q clean "$1") || return 1; [ -z "$out" ] || { echo "$out" >>"$LOG"; return 1; }; }
grants() { [ $installed = 1 ] && run clean tests/sql/definer_grants.sql; }
suite() { new "$1" && run "$1" "$2"; }
latest() { new "$1" && run "$1" tests/sql/ledger_policy_rls.sql && run "$1" supabase/migrations/025_deduction_calendars.sql && run "$1" supabase/migrations/026_policy_selection.sql; }

snapshot() { local t; for t in $1; do echo "$t $(q up "select count(*), md5(coalesce(string_agg(j, '|' order by j), '')) from (select (to_jsonb(x) - '{deduction,unscheduled_fallback,work_days,exclude_holidays}'::text[])::text j from public.\"$t\" x) s")" || return 1; done; }
upgrade() {
  new up && run up tests/sql/ledger_policy_rls.sql || return 1
  [ "$(q up "select to_regclass('public.org_holidays') is null and to_regclass('public.leave_ledger') is not null")" = t ] || return 1
  local tables before after; tables=$(q up "select tablename from pg_tables where schemaname = 'public' order by 1") || return 1
  before=$(snapshot "$tables") || return 1
  local t; for t in employee_records leave_policies leave_requests leave_ledger workspace_state; do grep -Eq "^$t [1-9]" <<<"$before" || { echo "no rows in $t" >>"$LOG"; return 1; }; done
  run up supabase/migrations/025_deduction_calendars.sql && run up supabase/migrations/026_policy_selection.sql || return 1
  after=$(snapshot "$tables") || return 1
  diff <(echo "$before") <(echo "$after") >>"$LOG"
}

# Session 1 runs $2 and holds its transaction open; session 2 runs $3 while it is still open.
race() {
  local db=$1 as="set test.uid = '00000000-0000-0000-0000-000000000004'" first second code i seen=0
  PGAPPNAME=orbit_first psql -X -v ON_ERROR_STOP=1 -d "${P}_$db" -c begin -c 'set role authenticated' -c "$as" -c "$2" -c 'select pg_sleep(5)' -c commit >>"$LOG" 2>&1 &
  first=$!
  for i in $(seq 50); do
    [ "$(q "$db" "select count(*) from pg_stat_activity where application_name = 'orbit_first' and datname = current_database() and wait_event = 'PgSleep'")" = 1 ] && { seen=1; break; }
    sleep 0.1
  done
  second=$(psql -X -v ON_ERROR_STOP=1 -At -d "${P}_$db" -c 'set role authenticated' -c "$as" -c "$3" 2>&1); code=$?
  echo "$second" >>"$LOG"
  wait $first || return 1
  [ $seen = 1 ] || return 1
  SECOND=$second; SECOND_CODE=$code
}
concurrent_approval() {
  latest race || return 1
  q race "insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date) select e.organization_id, e.id, t.id, d, d + 1
    from employee_records e, leave_types t, unnest(array[date '2032-01-01', date '2032-02-01']) d where e.employee_code = 'E2'" >>"$LOG" || return 1
  local u="update leave_requests set status = 'APPROVED' where start_date ="
  race race "$u '2032-01-01'" "$u '2032-02-01'" || return 1
  [ $SECOND_CODE != 0 ] && [[ $SECOND == *INSUFFICIENT_BALANCE* ]]
}
concurrent_accrual() {
  latest accrue || return 1
  local a="select run_leave_accrual('10000000-0000-0000-0000-000000000001', '2026-04-15')"
  race accrue "$a" "$a" || return 1
  [ $SECOND_CODE = 0 ] && [ "$(tail -n1 <<<"$SECOND")" = 0 ] &&
  [ "$(q accrue "select count(*) from (select 1 from leave_ledger where kind = 'ACCRUAL' group by employee_id, leave_type_id, effective_on having count(*) > 1) d")" = 0 ]
}

privilege_rollback() {
  new priv && run priv tests/sql/supabase_bootstrap.sql && run priv supabase/schema.sql || return 1
  local f; for f in supabase/migrations/*.sql; do [[ $f == */027_* ]] && break; run priv "$f" || return 1; done
  run priv tests/sql/rollback_027.sql
}

check clean-install clean_install
check rls-on-all-tables empty "select oid::regclass from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relrowsecurity"
# Views bypass table RLS unless security_invoker; materialized and foreign tables have no RLS at all.
check views-not-exposed empty "select oid::regclass from pg_class where relnamespace = 'public'::regnamespace and (relkind in ('m','f') or (relkind = 'v' and coalesce(array_to_string(reloptions, ','), '') !~ 'security_invoker=(true|on)'))
  and (has_table_privilege('anon', oid, 'select,insert,update,delete') or has_table_privilege('authenticated', oid, 'select,insert,update,delete'))"
check no-open-anon-policy empty "select tablename, policyname from pg_policies where schemaname = 'public' and roles && '{anon,public}'::name[] and coalesce(qual, with_check) = 'true'"
check definer-search-path empty "select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and coalesce(array_to_string(proconfig, ','), '') not like '%search_path%'"
check definer-anon-denied empty "select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and has_function_privilege('anon', oid, 'execute')"
check definer-execution grants
check definer-rollback-027 privilege_rollback
check behaviour-rls-rollback suite chain tests/sql/policy_selection_rls.sql
check isolation-and-denials suite extra tests/sql/gate_extra.sql
check approval-stages suite stages tests/sql/approval_stages_rls.sql
check day-limit suite day tests/sql/day_limit.sql
check upgrade-from-024 upgrade
check concurrent-approval concurrent_approval
check concurrent-accrual concurrent_accrual

if [ $fail = 0 ]; then
  for d in clean chain extra day up race accrue priv stages; do dropdb --if-exists "${P}_$d" >/dev/null 2>&1; done
else
  echo "Databases ${P}_* were kept for debugging." | tee -a "$SUMMARY"
fi
echo "Logs: $DIR"
exit $fail
