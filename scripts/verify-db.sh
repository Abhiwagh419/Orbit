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
  local tables before after; tables=$(q up "select tablename from pg_tables where schemaname = 'public' order by 1" | tr -d '\r') || return 1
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
concurrent_year_end() {
  latest year && run year supabase/migrations/028_approval_stages.sql && run year supabase/migrations/029_carry_forward.sql && run year supabase/migrations/030_leave_locking.sql || return 1
  q year "insert into leave_year_rules (organization_id, leave_type_id, year, carry_cap, expiry_months) select organization_id, id, 2025, 0, 1 from leave_types;
    insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on) select e.organization_id, e.id, t.id, 'ADJUSTMENT', 5, date '2025-06-01' from employee_records e, leave_types t where e.employee_code = 'E2'" >>"$LOG" || return 1
  local c="select run_carry_forward('10000000-0000-0000-0000-000000000001', 2025)" x="select run_leave_expiry('10000000-0000-0000-0000-000000000001')"
  race year "$c" "$c" && [ $SECOND_CODE = 0 ] && race year "$x" "$x" && [ $SECOND_CODE = 0 ] || return 1
  [ "$(q year "select count(*) from leave_ledger where kind = 'EXPIRY' and effective_on = date '2025-12-31'")" = 1 ]
}
check concurrent-year-end concurrent_year_end
check carry-forward suite carry tests/sql/carry_forward_rls.sql
# Every pair runs in two real sessions, in both orders, on a fresh database.
HR="set role authenticated; set test.uid = '00000000-0000-0000-0000-000000000004';"
ORG="'10000000-0000-0000-0000-000000000001'"
E2="(select id from employee_records where employee_code = 'E2')"
status() { echo "update leave_requests set status = '$1' where start_date = '$2'"; }
ask() { echo "insert into leave_requests (organization_id, employee_id, leave_type_id, start_date, end_date) select organization_id, $E2, id, '$1', '$1' from leave_types"; }
accrue="select run_leave_accrual($ORG, '2025-12-31')"
close="select run_carry_forward($ORG, 2025)"; expire="select run_leave_expiry($ORG)"
debit() { echo "insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on) select organization_id, $E2, id, 'ADJUSTMENT', $1, '$2' from leave_types"; }
# Must hold after any order: records match the ledger, caps hold, expiry entries match, nothing negative.
BROKEN="select (select count(*) from leave_carry_forwards c where c.closing <> (select coalesce(sum(amount), 0) from leave_ledger_dated l
    where l.employee_id = c.employee_id and l.leave_type_id = c.leave_type_id and l.belongs_on <= make_date(c.year, 12, 31) and l.kind <> 'EXPIRY')
    or c.carried > 4 or coalesce(c.expired, 0) <> -(select coalesce(sum(amount), 0) from leave_ledger l where l.employee_id = c.employee_id and l.leave_type_id = c.leave_type_id and l.kind = 'EXPIRY' and l.effective_on = c.expires_on))
  + (select count(*) from (select 1 from leave_ledger group by employee_id, leave_type_id having sum(amount) < 0) n)"
# stage: "close" = year open, nothing pending; "pending" = one request from that year pending;
# "expiry" = year closed with a pending request in the carry window; "clean" = the same with none.
# records = year-end records expected afterwards; expired = how many of them have been through expiry.
pair() { # name stage first second expected-error-of-second records expired
  latest "$1" || return 1
  local f; for f in 028_approval_stages 029_carry_forward 030_leave_locking; do run "$1" supabase/migrations/$f.sql || return 1; done
  q "$1" "update leave_policies set starts_on = '2024-01-01', max_balance = null; insert into leave_year_rules (organization_id, leave_type_id, year, carry_cap, expiry_months) select organization_id, id, 2025, 4, 1 from leave_types; $(debit 10 2025-06-01); $(ask 2025-12-01); $(ask 2025-12-10)" >>"$LOG" || return 1
  q "$1" "$HR $(status APPROVED 2025-12-10)" >>"$LOG" || return 1
  if [ "$2" != pending ]; then q "$1" "$HR $(status CANCELLED 2025-12-01)" >>"$LOG" || return 1; fi
  if [ "$2" = expiry ] || [ "$2" = clean ]; then
    q "$1" "$HR $close; reset role; set test.uid = '00000000-0000-0000-0000-000000000003'; $(ask 2026-01-10); $(ask 2026-01-20); $HR $(status APPROVED 2026-01-10)" >>"$LOG" || return 1
    if [ "$2" = clean ]; then q "$1" "$HR $(status CANCELLED 2026-01-20)" >>"$LOG" || return 1; fi
  fi
  race "$1" "$3" "$4" || return 1
  if [ -n "$5" ]; then [[ $SECOND == *$5* ]] || return 1; else [ $SECOND_CODE = 0 ] || return 1; fi
  [ "$(q "$1" "$BROKEN")" = 0 ] || return 1
  [ "$(q "$1" "select count(*) || ',' || count(expired) from leave_carry_forwards where year = 2025 and employee_id = $E2")" = "$6,$7" ] || return 1
  dropdb "${P}_$1"
}
# Both sessions take the whole balance: whichever is second must be refused.
ALL="-(select sum(amount) from leave_ledger where employee_id = $E2)"
while IFS='|' read -r name stage a b want records expired; do
  check "race-$name" pair "${name//-/_}" "$stage" "$a" "$b" "$want" "$records" "$expired"
done <<PAIRS
adjust-close|close|$(debit -2 2025-07-01)|$close||1|0
close-adjust|close|$close|$(debit -2 2025-07-01)|YEAR_CLOSED|1|0
approve-close|pending|$(status APPROVED 2025-12-01)|$close||1|0
close-approve|pending|$close|$(status APPROVED 2025-12-01)||0|0
cancel-close|close|$(status CANCELLED 2025-12-10)|$close||1|0
close-cancel|close|$close|$(status CANCELLED 2025-12-10)|YEAR_CLOSED|1|0
close-close|close|$close|$close||1|0
adjust-adjust|close|$(debit "$ALL" 2026-03-01)|$(debit "$ALL" 2026-03-02)|INSUFFICIENT_BALANCE|0|0
approve-expiry|expiry|$(status APPROVED 2026-01-20)|$expire||1|1
expiry-approve|expiry|$expire|$(status APPROVED 2026-01-20)||1|0
cancel-expiry|clean|$(status CANCELLED 2026-01-10)|$expire||1|1
expiry-cancel|clean|$expire|$(status CANCELLED 2026-01-10)|YEAR_CLOSED|1|1
expiry-expiry|clean|$expire|$expire||1|1
accrual-close|close|$accrue|$close||1|0
close-accrual|close|$close|$accrue||1|0
close-expiry|close|$close|$expire||1|1
expiry-close|close|$expire|$close||1|0
PAIRS
year_chain() { latest "$1" || return 1; local f; for f in 028_approval_stages 029_carry_forward 030_leave_locking; do run "$1" supabase/migrations/$f.sql || return 1; done; }
# Two transactions touch two employees in opposite order: exactly one must abort, leaving nothing half written.
deadlock() {
  year_chain dead || return 1
  local one="insert into leave_ledger (organization_id, employee_id, leave_type_id, kind, amount, effective_on, note) select e.organization_id, e.id, t.id, 'ADJUSTMENT', 1, '2026-05-01', 'dl' from employee_records e, leave_types t where e.employee_code ="
  psql -X -v ON_ERROR_STOP=1 -d "${P}_dead" -c begin -c "$one 'E1'" -c 'select pg_sleep(3)' -c "$one 'E2'" -c commit >>"$LOG" 2>&1 & local a=$!
  sleep 1
  psql -X -v ON_ERROR_STOP=1 -d "${P}_dead" -c begin -c "$one 'E2'" -c "$one 'E1'" -c commit >>"$LOG" 2>&1; local second=$?
  wait $a; local first=$?
  grep -q 'deadlock detected' "$LOG" && [ $(( (first == 0) + (second == 0) )) = 1 ] && [ "$(q dead "select count(*) from leave_ledger where note = 'dl'")" = 2 ]
}
# Empty year-end data: rollback and reapply work. With data: rollback refuses.
year_rollback() {
  year_chain back || return 1
  local f; for f in rollback/031_reconciliation_duplicate_guard.down rollback/030_leave_locking.down rollback/029_carry_forward.down migrations/029_carry_forward migrations/030_leave_locking migrations/031_reconciliation_duplicate_guard; do run back supabase/$f.sql || return 1; done
  q back "insert into leave_carry_forwards (organization_id, employee_id, leave_type_id, year, closing, carried, forfeited) select e.organization_id, e.id, t.id, 2020, 1, 1, 0 from employee_records e, leave_types t limit 1" >>"$LOG" || return 1
  run back supabase/rollback/030_leave_locking.down.sql && ! run back supabase/rollback/029_carry_forward.down.sql && [ "$(q back 'select count(*) from leave_carry_forwards')" = 1 ]
}
check multi-employee-deadlock deadlock
check rollback-029-030 year_rollback
check day-limit suite day tests/sql/day_limit.sql
check upgrade-from-024 upgrade
check concurrent-approval concurrent_approval
check concurrent-accrual concurrent_accrual

if [ $fail = 0 ]; then
  for d in clean chain extra day up race accrue priv stages carry year dead back; do dropdb --if-exists "${P}_$d" >/dev/null 2>&1; done
else
  echo "Databases ${P}_* were kept for debugging." | tee -a "$SUMMARY"
fi
echo "Logs: $DIR"
exit $fail
