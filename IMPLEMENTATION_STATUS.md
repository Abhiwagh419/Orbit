# Implementation status (26 December 2026)

## Completed
- CSV formula-injection protection; archived rosters are immutable.
- Weekly-off conflicts are reported once.
- Configurable consecutive working-day limit: scheduler, validator, manual edit, replacements, UI and publication trigger (migration 008).

## Not verified
- Migration 008 and `tests/sql/day_limit.sql` have not been run against PostgreSQL or Supabase. Re-run 008 if the earlier version was applied.
- A published roster already over the limit stays until the roster or limit changes.
- No production build or browser check (dependencies unavailable offline).

## Known limitations
- The limit does not carry across month boundaries.
- Under the limit, coverage may be lower than the best achievable.
- Normalized tables are not the active persistence layer (not re-reviewed).

## Phase 2 work remaining
Departments, teams, employee management, five-role access control with RLS, role-specific interfaces.
