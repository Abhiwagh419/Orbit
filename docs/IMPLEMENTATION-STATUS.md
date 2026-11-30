# Implementation and verification status

Last updated: 30 November 2026.

| Capability | Status | Evidence / qualification |
|---|---|---|
| Month-wide roster generation | Implemented | Min-cost maximum-flow over all monthly staffing slots; employee/date capacity enforces one full shift per day; convex load-unit costs balance monthly assignments |
| Independent demand/assignment validator | Implemented | Recomputes demand from configuration; rejects empty workspaces and checks assignment constraints |
| Calendar, leave, weekly-off and comp-off handling | Implemented with stated assumptions | Fixed weekday off; comp-off is a dated absence; per-date process operating/minimum-staff overrides are supported |
| Single and multi-resource bundle staffing | Implemented with business assumption | Bundle membership must represent concurrently shareable work |
| Manual assignment add/remove | Implemented | Draft-only; triggers independent validation |
| Replacement candidate recommendations | Implemented | Hard feasibility filters first; ranking considers eligibility tier, monthly load and pod affinity |
| Change-impact preview | Implemented | Simulates an absence without mutating live state and identifies affected assignments, new findings and candidate replacements |
| Apply replacement to a draft | Implemented | Removes unavailable assignment, adds feasible replacement and revalidates the complete draft |
| Monthly workload fairness metrics | Implemented | Average, minimum, maximum, range and standard deviation; diagnostic, not a hard scheduling rule |
| Multi-strategy plan comparison | Implemented | Four month-wide min-cost maximum-flow solves use different policy weights; each is optimal for its encoded linear cost model; recommendation across policy variants is a weighted comparison, not a universal business optimum |
| Operational risk classification | Implemented | Uncovered slots are ranked P1 (zero coverage), P2 (under 50% coverage), P3 (50%+ coverage); thresholds are configurable business policy, not a formal SLA |
| Employee, brand, pod, process and eligibility configuration | Implemented | Browser domain model persisted through workspace snapshot |
| Explicit assessment demo loading | Implemented | New workspaces start empty; Manager can load or clear the fictional assessment dataset |
| Date-specific process demand exceptions | Implemented | One-date exception is scoped to a brand process bundle and can force open/closed or override minimum staffing |
| CSV export | Implemented | Browser download |
| Supabase email/password authentication | Implemented in frontend | Manager-role check against `public.profiles`; requires configured project |
| Session persistence | Implemented | Supabase Auth persisted session |
| Cloud workspace persistence | Implemented, migrations required | Manager-only RLS JSONB snapshot in `workspace_state`; revision-checked security-definer RPC rejects stale concurrent writes; direct client DML is revoked; not normalized entity persistence |
| Local browser cache | Implemented | Cache; authenticated startup hydrates from cloud |
| Server-side scheduling / atomic publish | Partial | Scheduling and full coverage validation remain browser-side; Phase 2 adds a trusted, revision-checked atomic publication RPC |
| Normalized relational schema foundation | Implemented in Phase 1 | Migration 004 adds source keys, work bundles, bundle/process and bundle/employee relationships, date overrides, assignment/process relationships, manager-only RLS and integrity guards |
| Live normalized persistence / repository cutover | Not implemented | Browser still reads/writes the JSONB workspace snapshot; no production data has been migrated |
| Multi-tenant / pod-scoped access | Partial foundation | Phase 3 adds pod-scoped RLS to normalized tables; current JSONB workspace and browser UI intentionally remain Manager-only until repository cutover |
| Tamper-proof audit history | Partial | Publication and server-mediated normalized audit writes are append-only; legacy activity history remains in editable JSONB snapshot |
| Global month-wide optimization | Implemented for encoded objective | Maximum coverage, employee/day uniqueness, eligibility/pod/preference costs and convex monthly load are solved jointly; unmodelled business objectives and automatic weekly-off placement remain out of scope |
| Automatic weekly-off optimization | Not implemented | Weekly-off weekdays remain configured by Manager; fairness report measures assignments only |
| Public deployment and GitHub repository | Requires user action | Must be completed and verified using the user's accounts |

## Checks performed for this package

- `npm test`: 56 tests passed, including scheduling, validation, change-impact, replacement, fairness, month-boundary and employment-date edge cases, deterministic generation, 12 perturbation scenarios, persistence, publication, normalized-schema, role-scope and audit-governance contract tests.
- `node --check src/app.js`: passed.
- Month-wide min-cost maximum-flow, four strategy objective, strategy constraint preservation, deterministic output and risk classification tests: passed.
- `node --check server.mjs`: passed.
- Migrations 004–006 were reviewed and covered by static contract tests; none was executed against the user's live Supabase project in this environment.
- `npm ci` did not complete in this isolated environment; `npm run build` could not run because Vite was unavailable. Re-run install and build in the project environment before deployment.

The user reports that Manager login and basic manual persistence tests work in their configured Supabase project. Those live operations were not repeated during this code package build. Multi-browser concurrency, non-Manager RLS denial, and public deployment still require verification.

## Roster interface update

The roster page now opens in a weekly-first schedule view to avoid compressing an entire month into narrow day columns. A calendar-aligned monthly coverage overview and employee assignment detail panel are available as complementary views. Existing filters, editing, validation, publishing, and export actions are retained. See `docs/ROSTER-UI-REDESIGN.md`.


## Phase 2 — trusted publication boundary (implemented in source; live DB verification pending)

- Added migration 005 with a manager-only `publish_workspace_state` RPC.
- Publication checks are executed in PostgreSQL, not only in the browser: roster/month structure, employee roster status and employment dates, weekly-off and absence conflicts, active brand/bundle consistency, process membership, employee eligibility, duplicate processes, and same-day double-booking.
- The RPC uses the expected workspace revision, updates the JSONB snapshot, increments the revision, and appends `ROSTER_PUBLISHED` to `audit_events` within one database transaction.
- Ordinary saves reject in-place mutation of the currently published roster.
- The app now calls the dedicated publication RPC for the publish transition and restores the draft locally if the RPC rejects or conflicts.
- Limitation: this is a trusted publication gate over the current JSONB workspace, not yet normalized-table persistence. Migration 007 adds PostgreSQL-side recomputation of process calendars, holidays, date overrides, shared-bundle demand and per-process coverage before publication. Server-side roster generation is not implemented. Migration execution against the live Supabase project and two-session concurrency tests remain pending.

## Phase 3 — role governance and audit controls

- Added migration `006_role_scope_and_audit_governance.sql` with `current_pod_id`, `is_pod_lead`, and `can_access_pod` security-definer helpers.
- Added pod-scoped read policies for normalized employees, brands, processes, absences, rosters, assignments, bundles, eligibility, and related records.
- Managers retain global access and exclusive write access to normalized master data and roster records. Pod Leads can manage absences for employees in their own pod and draft roster versions/assignments explicitly assigned to their pod; publication remains Manager-only. Viewers remain read-only.
- Audit events are now readable by Managers globally and by pod-scoped roles only for their own pod. Direct client inserts/updates/deletes are revoked; `record_audit_event` is the authenticated server-mediated write path. The existing append-only trigger remains active.
- `rosters.pod_id` is introduced so new normalized roster versions can be scoped explicitly. Existing NULL-scoped versions remain Manager-only.
- **Important rollout boundary:** `workspace_state` remains Manager-only and the current browser app still uses that global JSONB snapshot. The UI therefore continues to admit Managers only. Pod Lead/Viewer login must not be enabled until the normalized repository cutover replaces snapshot reads/writes with pod-scoped relational operations.
- Migration 006 has static contract tests only; it has not been executed against the live Supabase project. RLS behavior and grants require live role-based verification before enabling non-Manager accounts.

## Phase 4 — month-wide scheduling optimization

- Replaced day-by-day greedy matching with a month-wide min-cost maximum-flow network. The graph represents every demand slot across the selected month, employee/date capacity, and convex employee monthly-load units.
- The flow maximizes filled slots first. Among maximum-coverage solutions, encoded costs express eligibility tier, same-pod preference, optional employee preference and progressively increasing marginal monthly workload.
- Added explicit solver metadata to each generated roster: algorithm, requested/filled/unfilled slots, objective cost and optimality scope. Four strategy variants solve the same monthly constraint graph with different cost weights.
- Each plan is optimal for its encoded linear cost model. Comparing the four plans remains a policy-weighted recommendation, not a proof of a universally best schedule. Fixed weekly-off rules remain hard constraints; automatic weekly-off placement is not part of this phase.
- The solver still runs in the browser. Trusted server-side generation and complete server-side recomputation remain future work.


## Phase 5 — automated reliability and scale checks

- Expanded the automated suite from 50 to 56 tests.
- Added explicit tests for out-of-month assignments, join/exit date boundaries, leave and comp-off conflicts, deterministic generation, impossible workforce handling, and 12 deterministic workforce/absence perturbation scenarios across all four strategy variants.
- Perturbation tests distinguish integrity violations from legitimate staffing shortages: uncovered demand is allowed to be reported as a hard coverage finding, but invalid assignments are never accepted as coverage.
- Added `tests/benchmark.mjs` for reproducible 33-employee / 20-brand month-scale timing across 28-, 30- and 31-day months.
- Benchmark observation in this container: generation 555–663 ms; independent validation 7.1–8.0 ms. Treat as a baseline only; repeat on the target deployment runtime.
- All 56 automated tests and all JavaScript syntax checks pass. Vite production build, live Supabase integration, browser-level E2E, and multi-session concurrency tests remain outstanding because dependencies and a live project session were unavailable in this environment.


## Phase 6 — deployment preparation and source cleanup

- Updated code comments to short explanations of the logic, using straightforward wording and removing long generated-sounding descriptions.
- Added `.env.example` with placeholders for the Supabase URL and publishable key. No real credentials are included.
- Added basic browser security headers for Vercel and Netlify.
- Restricted the included static server so it does not serve hidden files, project configuration, SQL migrations or documentation.
- Updated setup, assessment and engineering notes so they match the current implementation and remaining limits.
- `npm test`: 57 tests passed.
- `node --check`: passed for all 10 JavaScript files.
- Static-server HTTP smoke test: app entry point and source files returned 200; `.env.example`, `package.json` and SQL schema paths returned 404.
- `npm ci` did not finish before the environment timeout. The available dependency folder was incomplete, so `npm run build` could not run (`vite: not found`). A clean install and production build still need to be completed on the user's machine or a build runner with registry access.
- Live Supabase migrations, role tests, two-session concurrency and public deployment were not run here.
