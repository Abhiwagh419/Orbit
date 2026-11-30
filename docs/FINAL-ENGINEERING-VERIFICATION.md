# Orbit engineering verification

Last reviewed: 30 November 2026.

## Source-package checks

The latest uploaded `Orbit-main` ZIP was inspected and tested directly.

- `npm test`: **57 tests passed, 0 failed**.
- `node --check`: all 10 JavaScript files passed.
- `node tests/benchmark.mjs`: 28-, 30- and 31-day months generated valid schedules for 33 employees and 20 brands, with zero hard findings.
- Static-server security contract tests passed as part of the test suite.
- SQL migrations 004–006 were inspected and covered by static contract tests. Static tests do not execute PostgreSQL policies or prove live database behavior.
- The applicant reports that `npm ci` and `npm run build` both passed locally after this package was prepared. The uploaded ZIP excludes `node_modules`, so this review did not independently rerun Vite's production build.

## Scheduling checks

- The generator uses month-wide min-cost maximum-flow.
- Maximum flow prioritizes filled demand slots; encoded costs then optimize eligibility tier, pod affinity, optional preferences when present, and convex monthly workload.
- Each employee has capacity for one full-shift assignment per date.
- Eligibility, weekly offs, employment dates and dated absences are enforced.
- The independent validator recalculates operating demand from configured calendars and minimum staffing.
- Invalid assignments do not count toward effective coverage.
- Repeated runs with identical inputs are deterministic.
- Insufficient eligible capacity is reported as dated coverage gaps. This is not represented as a formal proof of global infeasibility for every possible business model.

## Assessment fit

Implemented in the current browser application:
- 33 fictional employees, 20 brands, 3 pods and 3 named pod leads in the opt-in demo dataset.
- 16/20 single-primary-resource brand patterns and 4 multi-resource brand patterns.
- Five process types, per-process operating calendars, minimum staffing, and date-specific process exceptions.
- Employee weekly offs, leave, unavailability and comp-off dates.
- Monthly generation, company/pod/brand/process/employee filtering, coverage inspection, manual draft edits, validation, absence impact preview, replacement recommendations, workload diagnostics, plan comparison and CSV export.
- Supabase Manager authentication and revision-checked JSONB workspace persistence.

## Database and access boundary

- The active application data source remains one Manager-protected `workspace_state` JSONB snapshot. The normalized relational tables introduced by migration 004 are a schema foundation; the frontend has not cut over to them.
- Migration 005 adds a Manager-only publication RPC with independent checks for key assignment integrity constraints, optimistic revision control, an atomic publication audit event, and published-roster immutability.
- The publication RPC does **not** independently recalculate every process calendar, date-specific demand override or coverage requirement. The browser engine remains responsible for complete demand validation before publication.
- Migration 006 adds pod-scoped RLS foundations for normalized tables. The current browser application remains Manager-only; Pod Lead and Viewer UI workflows are not enabled.
- The activity history inside the JSONB workspace remains client-editable. Database publication audit events are append-only.
- Revision conflicts reject stale writes; the application does not automatically merge concurrent edits.

## Remaining live checks

These cannot be established by inspecting the ZIP or passing Node tests:

1. Confirm which migrations are already installed in the target Supabase project; apply only missing migrations, in order.
2. Verify Manager login, invalid-login rejection, session restoration and logout against the live project.
3. Use separate test accounts to verify Manager, Pod Lead and Viewer RLS on normalized tables. Do not enable Pod Lead/Viewer in the current app before repository cutover.
4. Test stale saves and simultaneous publication from two browser sessions.
5. Verify the published-roster immutability guard and publication audit event in the live database.
6. Deploy the exact verified Git commit and test login, refresh, persistence, demo loading, generation, validation and export on the public URL.
7. Record the required 3–5 minute demo and provide the application, repository, LinkedIn and approach-note links.

## Overall conclusion

The source package is internally consistent enough to run its automated scheduling and validation checks, and the applicant reports a successful local production build. It implements the central scheduling problem substantially. It is not yet evidence of a fully normalized, multi-role production system, and public deployment plus live Supabase security/concurrency verification remain release gates.
