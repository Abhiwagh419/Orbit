# Implementation and verification status

Last updated: 30 November 2026.

| Capability | Status | Evidence / qualification |
|---|---|---|
| Monthly deterministic roster generation | Implemented | Daily augmenting-path matching; monthly assignment-load balancing among equally eligible employees |
| Independent demand/assignment validator | Implemented | Recomputes demand from configuration; rejects empty workspaces and checks assignment constraints |
| Calendar, leave, weekly-off and comp-off handling | Implemented with stated assumptions | Fixed weekday off; comp-off is a dated absence; per-date process operating/minimum-staff overrides are supported |
| Single and multi-resource bundle staffing | Implemented with business assumption | Bundle membership must represent concurrently shareable work |
| Manual assignment add/remove | Implemented | Draft-only; triggers independent validation |
| Replacement candidate recommendations | Implemented | Hard feasibility filters first; ranking considers eligibility tier, monthly load and pod affinity |
| Change-impact preview | Implemented | Simulates an absence without mutating live state and identifies affected assignments, new findings and candidate replacements |
| Apply replacement to a draft | Implemented | Removes unavailable assignment, adds feasible replacement and revalidates the complete draft |
| Monthly workload fairness metrics | Implemented | Average, minimum, maximum, range and standard deviation; diagnostic, not a hard scheduling rule |
| Multi-strategy plan comparison | Implemented as heuristic variants | Four deterministic candidate plans are independently validated and compared by coverage, workload dispersion, cross-pod and relief use; not globally optimal and not four independent solvers |
| Operational risk classification | Implemented | Uncovered slots are ranked P1 (zero coverage), P2 (under 50% coverage), P3 (50%+ coverage); thresholds are configurable business policy, not a formal SLA |
| Employee, brand, pod, process and eligibility configuration | Implemented | Browser domain model persisted through workspace snapshot |
| Explicit assessment demo loading | Implemented | New workspaces start empty; Manager can load or clear the fictional assessment dataset |
| Date-specific process demand exceptions | Implemented | One-date exception is scoped to a brand process bundle and can force open/closed or override minimum staffing |
| CSV export | Implemented | Browser download |
| Supabase email/password authentication | Implemented in frontend | Manager-role check against `public.profiles`; requires configured project |
| Session persistence | Implemented | Supabase Auth persisted session |
| Cloud workspace persistence | Implemented, migrations required | Manager-only RLS JSONB snapshot in `workspace_state`; revision-checked security-definer RPC rejects stale concurrent writes; direct client DML is revoked; not normalized entity persistence |
| Local browser cache | Implemented | Cache; authenticated startup hydrates from cloud |
| Server-side scheduling / atomic publish | Not implemented | Generation and validation remain browser-side; publication is not a trusted server transaction |
| Normalized relational schema foundation | Implemented in Phase 1 | Migration 004 adds source keys, work bundles, bundle/process and bundle/employee relationships, date overrides, assignment/process relationships, manager-only RLS and integrity guards |
| Live normalized persistence / repository cutover | Not implemented | Browser still reads/writes the JSONB workspace snapshot; no production data has been migrated |
| Multi-tenant / pod-scoped access | Not implemented | Single shared workspace; Manager-only access |
| Tamper-proof audit history | Not implemented | Activity history is part of the editable JSONB snapshot |
| Global month-wide optimization | Not implemented | Deterministic daily matching; does not prove global optimality or infeasibility |
| Automatic weekly-off optimization | Not implemented | Weekly-off weekdays remain configured by Manager; fairness report measures assignments only |
| Public deployment and GitHub repository | Requires user action | Must be completed and verified using the user's accounts |

## Checks performed for this package

- `npm test`: 40 tests passed (including Phase 1 normalized-schema and security contract tests) (scheduling, validation, change impact, replacement selection/application, fairness metrics, clean workspace, date validation, date-specific override scoping and persistence security contract).
- `node --check src/app.js`: passed.
- Four-strategy comparison, strategy constraint preservation, and risk classification tests: passed.
- `node --check src/engine.js`: passed.
- `node --check src/supabase.js`: passed.
- `node --check src/data.js`: passed.
- `node --check server.mjs`: passed.
- `node --check src/engine.js`: passed.
- `node --check src/supabase.js`: passed.
- `node --check src/data.js`: passed.
- Phase 1 migration SQL was reviewed and covered by static contract tests; it was not executed against the user's live Supabase project in this environment.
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
- Limitation: this is a trusted publication gate over the current JSONB workspace, not yet normalized-table persistence. Coverage sufficiency and calendar-derived demand are still checked by the existing engine before the RPC; server-side recomputation of all demand rules is not claimed. Migration execution against the live Supabase project and two-session concurrency tests remain pending.
