> **Historical note — superseded:** Historical review from an earlier implementation stage. Its scheduler, security and test descriptions predate later phases and are superseded by `IMPLEMENTATION-STATUS.md` and `FINAL-ENGINEERING-VERIFICATION.md`. Do not use this file as the current implementation statement.

# Engineering review notes

Reviewed source: the user's latest GitHub ZIP (`Orbit-main (1).zip`), with the previously prepared Supabase integration and policy migration retained.

## Improvements in this pass

- Added non-mutating change-impact simulation for proposed absences.
- Added feasible replacement candidate ranking using hard availability/eligibility filters, eligibility tier, monthly workload and pod affinity.
- Added a draft-only replacement operation that removes an unavailable assignment, inserts the chosen replacement and independently revalidates the entire roster.
- Added monthly workload fairness metrics (average, minimum, maximum, range and standard deviation) as diagnostics rather than overriding hard constraints.
- Corrected a validation defect: assignments that violate availability, eligibility, date or uniqueness constraints no longer count toward effective coverage. This is essential to prevent an absent employee from appearing to satisfy staffing demand.
- Added hard validation findings for an empty workforce or no active brands, preventing an empty roster from being published as valid.
- Added an explicit clean-workspace factory. New workspaces start without fictional workforce data; the Manager can explicitly load the 33-employee/20-brand assessment dataset and clear it when preparing the evaluation workspace.
- Added strict month input validation.
- Added regression tests for change impact, replacement recommendation/application, fairness metrics, clean workspace, empty-workspace publication prevention, invalid assignment coverage and month parsing.
- Retained the prior cloud-save serialization, save-before-logout behavior, Manager-only RLS migration and deployment configuration.

## Verification

- `npm test`: 21/21 passed.
- `node --check src/app.js`: passed.
- `node --check src/engine.js`: passed.
- `node --check src/data.js`: passed.
- `node --check src/supabase.js`: passed.
- `node --check server.mjs`: passed.
- Dependency installation timed out in this environment; a Vite production build could not be run here. The user must run `npm ci` and `npm run build` in their local environment before deployment.
- The user's live Manager login and basic manual cloud-persistence checks were reported successful earlier. No new live Supabase operations were performed during this review pass.

## Remaining architectural limitations

- Scheduling and validation remain browser-side; there is no trusted server-side generation, validation or atomic publication transaction.
- Workspace persistence is one JSONB snapshot, not normalized entity persistence.
- The browser app supports Managers only. Migration 006 adds pod-scoped policies for normalized tables, but Pod Lead and Viewer screens remain disabled until the repository cutover.
- Activity history and published snapshots are inside the editable JSONB payload, not a tamper-proof audit log.
- The daily matching strategy is deterministic and useful for this assessment scale but is not a global month-wide optimizer.
- Weekly-off weekdays are manager-configured and are not automatically optimized.
- Live multi-browser concurrency, non-Manager RLS denial and public deployment must be tested in the user's Supabase/hosting accounts.

## Final readiness pass

- Added migration `003_workspace_concurrency.sql` with revision-checked, Manager-only RPC writes. The RPC uses the authenticated user's RLS context and rejects stale revisions instead of silently overwriting a newer workspace snapshot.
- Updated the client to load the cloud revision, seed a missing cloud workspace with a clean workspace (never arbitrary stale browser cache), serialize writes and stop further cloud writes after a detected conflict until reload.
- Updated Supabase setup and README instructions to require migration 003.
- This is optimistic concurrency control, not automatic merge. A conflict requires reload and reapplication of the user's intended change.
