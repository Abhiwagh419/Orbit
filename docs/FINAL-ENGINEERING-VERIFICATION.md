# Orbit engineering verification

## What was checked

This note records checks run on the source package. It does not mean the live Supabase project or public deployment has been tested.

- `npm test`: 57 tests passed.
- `node --check`: passed for the application, test and server JavaScript files.
- `node tests/benchmark.mjs`: generated and validated schedules for 28-, 30- and 31-day months using 33 employees and 20 brands.
- The SQL migrations were reviewed and covered by static contract tests. They were not run against the live Supabase project.
- The static server returned the app files successfully and blocked hidden files and project configuration paths.

## Scheduling checks

- The generator uses month-wide min-cost maximum-flow.
- Each employee can receive only one full-shift assignment per day.
- Eligibility, weekly offs, employment dates and absences are checked before assignment.
- The validator recalculates demand from the current settings.
- Invalid assignments do not count toward coverage.
- Repeated runs with the same inputs produce the same assignments.
- If there are not enough eligible employees, the roster reports coverage gaps.

## Database and access checks

- Workspace saves use a revision-checked database function.
- Publishing uses a separate Manager-only database function. It checks key assignment conflicts, updates the workspace revision and writes an audit event in one transaction.
- Normal saves cannot edit the same published roster in place.
- Migration 006 adds pod-scoped policies to the normalized tables.
- The current app still uses the Manager-only JSONB workspace. Pod Lead and Viewer login remain disabled until the app switches to pod-scoped relational data.
- Migration 007 adds independent PostgreSQL recomputation of process calendars, holidays, date overrides, shared-bundle demand and per-process coverage before publication. Server-side roster generation remains outside scope.

## Build and live testing

A clean dependency install did not finish in this environment. The available `node_modules` folder was incomplete, so `npm run build` failed because Vite was not available. Do not describe this package as production-build verified yet.

The following checks still need to be run with the actual Supabase project and hosting account:

1. Apply any missing migrations in a test Supabase project.
2. Test Manager, Pod Lead and Viewer policies with separate accounts.
3. Test stale saves and publication from two browser sessions.
4. Verify that a published roster cannot be edited in place.
5. Run `npm ci`, `npm test` and `npm run build` on a machine with package registry access.
6. Deploy and test login, refresh, saving, publishing and the demo-data loader on the public URL.

## Current limits

1. The app still stores its active workspace in one JSONB snapshot.
2. The normalized tables are not yet the app's live data source.
3. Scheduling and complete coverage validation still run in the browser.
4. Weekly offs are configured by weekday; the app does not optimize weekly-off placement.
5. Concurrent edits are rejected when the revision is stale. There is no automatic merge.
6. Pod Lead and Viewer database policies exist for normalized data, but their UI workflows are not enabled.
