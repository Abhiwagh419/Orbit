# Implementation status (26 December 2026)

## Completed
- CSV roster export now neutralises spreadsheet formula injection (`src/csv.js`, `src/app.js`).
- `removeAssignment` now rejects archived rosters, not only published ones (`src/engine.js`).
- Regression tests: `tests/hardening.test.js`.

## Test results
`node --test`: 61 passed, 0 failed. `vite build` and browser/Supabase checks were not run (dependencies unavailable offline).

## Remaining, in suggested order
1. Roles and database policies for the six requested roles.
2. Departments and employee management.
3. Shift definitions (including overnight) in the scheduler.
4. Leave approval, then attendance.
5. Notifications, analytics, reports, UI redesign and documentation.

## Known issues (not fixed)
- A weekly-off conflict is counted twice by `validateRoster`.
- The scheduler has no explicit consecutive-working-day limit.

## Next step
Design the migration for roles and departments.
