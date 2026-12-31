# Phase 13 release report

**Status: VERIFIED — with documented limitations.**

## IMPLEMENTED

- Leave-year rules, capped carry-forward, expiry, late closing and closed-year protection (029).
- Concurrency locking for leave and year-end operations (030).
- Duplicate reconciliation protection with explicit SQLSTATE `23505` (031).
- Deadlock and serialization retry support in leave and ledger operations.
- SQL fixture-chain and legacy isolation corrections.
- Rollback scripts for migrations 029, 030 and 031.

## TESTED AND PASSED

- Node test suite: 107 tests, 105 passed, 0 failed, 2 skipped.
- Production build: `npm run build` passed.
- Bash syntax: `bash -n scripts/verify-db.sh` passed.
- PostgreSQL 17.12 disposable database release gate: **36 checks passed, 0 failed**.
- Upgrade from migration 024: passed.
- RLS, security-definer restrictions, rollback, carry-forward, locking, race conditions and concurrency checks: passed.

The two skipped Node tests require their configured database test URLs. The separate PostgreSQL release gate was executed successfully against a disposable PostgreSQL 17.12 cluster.

## NOT TESTED

- Browser workflows and end-to-end UI behaviour.
- Real Supabase Auth integration.
- Production Supabase deployment and production-data migration.
- Races asserting exact final balances; concurrency tests assert the defined invariants, record counts and refusals.
- No lint tool is configured.

## LIMITATIONS

- Direct API writes spanning several employees can deadlock; the transaction may abort and require retry. The application retry wrapper covers the leave and ledger paths, not every possible external API caller.
- Closed employee years cannot be reopened; use a later-dated adjustment where appropriate.
- Year-end closes the calendar year; the current screen offers the previous year.
- PostgreSQL 15 or later is required.

## VERIFY

Run against an empty disposable PostgreSQL server with a superuser account:

    ORBIT_DISPOSABLE_DB=yes PGHOST=localhost PGUSER=postgres PGPASSWORD=pw bash scripts/verify-db.sh

Then run:

    npm test
    npm run build

## MIGRATE AND ROLL BACK

Back up the database before applying migrations. Apply missing migrations in order through 031:

    029_carry_forward.sql
    030_leave_locking.sql
    031_reconciliation_duplicate_guard.sql

Rollback in reverse order:

    031_reconciliation_duplicate_guard.down.sql
    030_leave_locking.down.sql
    029_carry_forward.down.sql

Migration 029 refuses rollback once carry-forward records exist. Restore a backup rather than deleting ledger history.

## VERIFICATION RECORD

- PostgreSQL: 17.12, Windows x86-64.
- Database release gate: 36 passed, 0 failed, exit code 0.
- Node: 107 tests, 105 passed, 0 failed, 2 skipped.
- Production build: passed.
- Bash syntax validation: passed.

The verification establishes successful automated checks in the tested environment. It does not establish production deployment readiness or replace browser, authentication and production migration testing.