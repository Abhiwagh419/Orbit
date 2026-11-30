# Orbit — Smart Roster Management System

A browser-based monthly workforce roster planner created for the Datastraw Technologies Full Stack AI Developer Intern assessment.

> **Delivery status:** Orbit includes Supabase email/password authentication, Manager-role authorization, persisted sessions, and revision-checked cloud snapshot persistence. After `supabase/schema.sql`, apply migrations 001 through 006 in order on a new Supabase project. The app still stores its active workspace as a JSONB snapshot; migration 004 establishes normalized tables but does not yet switch the repository. Phase 2 adds a manager-only database publication RPC with independent assignment-conflict checks, optimistic revision control, an atomic audit event, and published-roster immutability. Full server-side recomputation of calendar demand/coverage, normalized repository cutover, activation of Pod Lead/Viewer UI workflows, and live database verification remain outstanding.

## Run locally

Requirements: Node.js 20.19+ or 22.12+. Configure `.env.local` using `.env.example`, then install dependencies and start Vite:

```bash
npm ci
npm run dev
```

Sign in using the existing Supabase Manager account. Run automated tests with:

```bash
npm test
```

## Assessment coverage

- Optional assessment dataset: 33 fictional employees, 3 pod leads, 3 pods, 20 fictional brands and 5 process types. New workspaces start empty; managers explicitly load the assessment demo when needed.
- 16/20 brands use a single-resource staffing pattern; 4 use multi-resource patterns.
- Brand and process-level operating calendars: 365 days, no Sundays, no public holidays, or no Sundays/public holidays.
- Date-specific process exceptions to force a process open/closed or override its minimum staffing for a selected date.
- Process-level minimum staffing, employee eligibility tiers and cross-trained relief resources.
- Employee-specific weekly offs, planned leave, unavailability and comp-off dates.
- Monthly roster generation for variable month lengths and leap years.
- Company, pod, brand, process and employee filters/views.
- Coverage health, dated coverage gaps and hard validation findings.
- Manual assignment add/remove with full revalidation.
- Employee and brand editing; add employees, brands, pods and brand processes; configure process calendars and minimum staffing; add/remove eligibility allocations.
- Record post-generation absence/unavailability, preview its impact, and receive ranked same-day replacement recommendations.
- Apply a replacement directly to a draft; the full roster is revalidated after the change.
- Review monthly workload fairness metrics (average, minimum, maximum, range and standard deviation).
- Explicitly load or clear the fictional assessment dataset; new workspaces start empty.
- Publication gate, read-only published snapshots, workspace activity history and CSV export.
- Manager-only Supabase sign-in and cloud persistence via the `workspace_state` JSONB snapshot.

## Authentication and persistence

- Supabase Auth handles email/password sign-in and persisted sessions.
- The app reads the authenticated user's `public.profiles` record and denies access unless the role is `MANAGER`.
- The complete workspace snapshot is saved to `public.workspace_state`; RLS restricts access to Manager profiles. Migration 003 adds revision-checked writes to reject stale concurrent updates. Migration 005 adds a Manager-only publication RPC that checks key assignment constraints, commits the new revision and publication audit event atomically, and prevents in-place edits to a published roster.
- Browser `localStorage` is retained as a cache, not the source of truth after cloud hydration.
- The JSONB snapshot remains the active compatibility bridge for the existing string-ID scheduling model. Phase 1 adds normalized relational tables, stable source-key columns, bundle/process relationships, process-date overrides, assignment/process relationships, manager-only RLS, and integrity guards. The browser app has not yet cut over to those tables. This migration is a safe schema foundation, not a claim that normalized persistence is already live.

See `docs/SUPABASE-SETUP.md` for setup and security limitations. Apply migrations 001 through 006 in order on a new Supabase project. Migrations 004, 005 and 006 are additive; the browser app still uses the JSONB snapshot while the normalized repository cutover and rollback path are developed and tested.

## Scheduling design

### Data model

- **Employee:** belongs to a pod; has a weekly-off weekday, shift and employment dates.
- **Pod:** operational grouping with a designated pod lead.
- **Brand:** belongs to a pod and has active/inactive status.
- **Process:** brand-specific work with its own operating calendar and minimum staffing.
- **Bundle:** compatible processes that one person can handle concurrently during the same shift.
- **Eligibility:** employee-to-bundle/process relationship with PRIMARY or RELIEF tier.
- **Absence:** dated LEAVE, UNAVAILABLE or COMP_OFF event.
- **Assignment:** one employee, date and bundle; one full-shift assignment per employee/date.

### Generator

1. Enumerates every date in the selected month.
2. Calculates operating demand independently for each process using its calendar and public holidays.
3. Groups compatible processes into staffing bundles. Shared bundle demand uses the maximum active process requirement; independently staffed work must use separate bundles.
4. Expands the entire month's bundle demand into staffing slots and removes employees who are not active, rostered, available or eligible for every active process in that bundle.
5. Solves a month-wide min-cost maximum-flow network. Employee-day capacity enforces one full-shift assignment per day; convex employee load-unit costs balance monthly workload.
6. Maximum flow prioritizes coverage; encoded edge costs then optimize eligibility tier, pod affinity, configured preference and convex monthly load. Each generated plan is optimal for its explicit encoded cost model.
7. Reports remaining slots as coverage gaps and independently validates the resulting roster by recomputing demand from configuration.

### Hard constraints enforced in the engine

- No employee receives more than one full-shift assignment per date.
- No assignment on an employee's configured weekly off, approved leave, unavailable date or comp-off.
- Employee must be eligible for every process in the bundle.
- Assignment must be within the selected month and active process calendar.
- Every operating process must meet minimum staffing.
- Publishing is blocked when hard validation findings remain.

## Known limitations — disclose these in the demo

1. Scheduling and validation execute in the browser; the month-wide solver is not yet a trusted server-side scheduling service. Phase 2 provides a trusted publication boundary, but full server-side recomputation of every demand rule remains outstanding.
2. Cloud persistence uses one Manager-protected JSONB workspace snapshot. Domain entities are not yet normalized into the relational starter tables.
3. The older activity history remains inside the workspace snapshot. Database audit events for publication and the normalized audit function are append-only.
4. The browser app currently supports only the Manager role. Migration 006 adds pod-scoped rules for normalized tables, but Pod Lead and Viewer screens stay disabled until the repository cutover.
5. Weekly offs are fixed per employee; the generator balances monthly assignment counts among equally eligible employees but does not optimize weekly-off placement. The fairness panel is diagnostic and does not override availability or eligibility constraints.
6. The four plan strategies are separate month-wide min-cost maximum-flow solves with different explicit policy weights. Each is optimal for its encoded linear cost model; the UI's recommendation among the four is a policy-weighted comparison, not proof of a universally best business roster. Unfilled demand means no additional slot can be matched under the current hard constraints and configured eligibility/availability model. Replacement recommendations still rank feasible same-day candidates rather than re-solving the whole month.
7. All sample employees use one General shift (10:00–19:00 IST); shift compatibility is not yet configurable.
8. Comp-off is represented as an unavailable date; accrual and balance accounting are not implemented.
9. Bundle compatibility is a Manager-configured business assumption. Incorrectly grouping independently staffed processes can understate demand.
10. Revision-checked writes reject stale multi-browser saves. The conflict path, live RLS rules and production deployment still need testing against the configured Supabase project. Conflicts require a reload and manual reapplication; there is no automatic merge.

## Verification status

The latest uploaded source package was independently checked during the final review:

- `npm test`: **57/57 tests passed**.
- `node --check`: **10/10 JavaScript files passed**.
- `node tests/benchmark.mjs`: all three sample months generated valid rosters with zero hard findings (33 employees, 20 brands).
- The applicant reports that a clean local `npm ci` and `npm run build` both completed successfully. The production build should be repeated after any later source changes and on the deployment commit.
- Live Supabase migration execution, role isolation, multi-session concurrency, and public deployment are separate environment checks; automated SQL contract tests do not replace them.

See [`docs/FINAL-ENGINEERING-VERIFICATION.md`](docs/FINAL-ENGINEERING-VERIFICATION.md) and [`docs/FINAL-READINESS-CHECKLIST.md`](docs/FINAL-READINESS-CHECKLIST.md) for the detailed boundary between verified source behavior and outstanding live checks.

## Supabase backend

See [`docs/SUPABASE-SETUP.md`](docs/SUPABASE-SETUP.md). The frontend uses Supabase Auth and the `workspace_state` table. Never put a Supabase `service_role` key in browser code. Live persistence and authorization must still be verified against the target Supabase project.

## Project structure

```text
index.html
server.mjs
src/
  app.js          UI, state, interactions and local demo persistence
  data.js         fictional assessment seed dataset
  engine.js       roster generator, validator and assignment operations
  styles.css      application styling
tests/
  engine.test.js              scheduling, validation and optimization tests
  roster-ui-contract.test.js  roster layout and interaction contracts
  security-contract.test.js   database and authorization contract checks
  server.test.js              static-server security checks
  benchmark.mjs               reproducible month-scale benchmark
supabase/
  schema.sql      PostgreSQL/RLS relational starter schema
  migrations/     workspace snapshot, Manager policy hardening, concurrency, normalized schema, publication and pod-scope foundations
docs/
  approach-note.md
  assumptions.md
  demo-script.md
  ASSESSMENT-TRACEABILITY.md
  IMPLEMENTATION-STATUS.md
  FINAL-ENGINEERING-VERIFICATION.md
  FINAL-READINESS-CHECKLIST.md
  SUPABASE-SETUP.md
.env.example
```

## Assessment questions

1. **How are employees, brands, processes, pods and relationships modelled?** Employees belong to pods; brands belong to pods; each brand has processes; process bundles group compatible work; eligibility links employees to bundle/process pairs; requirements define calendars and minimum staffing.
2. **How does generation and validation work?** Daily demand becomes staffing slots; the month-wide min-cost maximum-flow solver assigns eligible available employees. An independent validator recomputes demand and checks availability, eligibility, uniqueness, operating calendars and coverage.
3. **How are single-resource and multi-resource brands handled?** A single-resource brand can place compatible processes in one bundle. Multi-resource brands use separate bundles for independent work and multi-slot bundles where multiple people share a process.
4. **What if an employee managing every process for a brand becomes unavailable?** The generator excludes that employee and attempts eligible relief resources. If no eligible employee remains, a dated hard coverage gap is raised and publication is blocked.
5. **How are conflicts and insufficient staffing handled?** The validator reports dated findings with affected brand/process and actual versus required staffing. Managers must correct the configuration or draft; invalid rosters cannot be published through the UI workflow.
6. **What is automated and what remains under human control?** Slot matching, coverage calculation and validation are automated. Eligibility, bundle compatibility, holidays, approved absences and publication decisions remain manager-controlled.
7. **What changes if team and brand counts double?** Move state to normalized PostgreSQL, introduce authenticated server-side APIs and transaction-safe roster generation, add effective-dated configuration, scoped permissions, concurrency tests and solver-backed optimization if constraints warrant it.
8. **What would be improved with one additional week?** Replace the JSONB snapshot with normalized relational persistence, move validation and publication into trusted server-side transactions, add concurrency and end-to-end tests, then optimize weekly-off placement and operational reporting.

## Deployment

Build with `npm run build` and deploy the generated `dist/` directory. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting provider. Verify login, reload persistence, second-browser persistence and non-Manager denial on the deployed URL. The app uses Supabase for authentication and workspace snapshots; scheduling remains client-side.

### Role and audit governance (Phase 3)

Migration `006_role_scope_and_audit_governance.sql` establishes pod-scoped RLS for the normalized relational tables and a server-mediated append-only audit write function. The live browser app remains Manager-only while it still reads/writes a global JSONB workspace snapshot; enabling Pod Lead or Viewer UI access before normalized repository cutover would be an unsafe cross-pod data exposure.


## Reliability and performance checks

Run the automated suite with `npm test`. Run the deterministic month-scale benchmark with `node tests/benchmark.mjs`; it exercises the 33-employee, 20-brand sample workspace over February, a 30-day month, and a 31-day month. Benchmark numbers are environment-specific and are not production performance guarantees.
