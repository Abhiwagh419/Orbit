> **Historical note — superseded:** Historical review from an earlier implementation stage. Its test counts, architecture gaps and recommendations are superseded by `IMPLEMENTATION-STATUS.md` and `FINAL-ENGINEERING-VERIFICATION.md`. Do not use this file as the current implementation statement.

# Orbit competitive engineering review

## Delivered in this iteration

- Four selectable deterministic plan-ranking strategies: Balanced SLA, Eligibility Preference First, Fairness First, and Lowest Operational Risk.
- Side-by-side comparison metrics: coverage rate, unfilled slots, workload standard deviation, cross-pod assignments, and relief assignments.
- Every candidate plan is independently passed through the existing roster validator before it is presented.
- A strategy can be selected as the current draft only when it has zero hard validation findings.
- An operational risk register surfaces uncovered requirements using P1/P2/P3 labels.
- The weekly roster UI exposes strategy selection and a plan-comparison action.

## Important algorithmic qualification

These are deterministic scoring variants over the same daily augmenting-path matching engine. They are not independent optimization solvers and do not establish a globally optimal monthly roster. The current score prioritizes coverage and hard validation above soft objectives. `PREFERENCE_FIRST` can use optional `preferredBundleIds` and `preferredBrandIds` fields when supplied, but the current employee editor does not yet expose preference configuration. The P1/P2/P3 thresholds are product-defined operational categories, not Datastraw contractual SLA definitions.

## Remaining architecture gaps

1. Scheduling and validation still execute in the browser.
2. Workspace persistence remains a Manager-protected JSONB snapshot rather than normalized operational records.
3. There is no trusted server-side roster generation/validation/publish transaction.
4. There is no complete pod-lead identity, sign-off workflow, or pod-scoped authorization.
5. The activity trail remains inside the workspace snapshot and is not tamper-evident.
6. Multi-browser revision conflicts reject stale writes but require reload/manual reapplication; there is no merge workflow.
7. No solver-based month-wide optimization or proof of infeasibility is implemented.

## Verification

- `npm test`: 30 passing tests.
- `node --check src/app.js`: passed.
- `node --check src/engine.js`: passed.
- Production build not verified: dependency installation timed out in the isolated environment, and Vite was not available for `vite build`.
- Live Supabase/RLS/concurrency tests and browser visual QA remain environment-dependent and have not been claimed as passed.

## Recommended next architecture phase

If Orbit is to become an operational production system rather than a focused internship assessment, migrate to normalized relational persistence, move generation/validation/publication into trusted server-side transactions, implement authenticated pod-lead roles and immutable audit records, and add multi-user end-to-end tests. Do not deploy those capabilities as frontend-only simulations.
