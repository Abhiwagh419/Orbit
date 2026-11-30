# Orbit final engineering verification record

## Scope reviewed

This record describes the source package as delivered. It is not a claim that the configured Supabase project or public deployment has been penetration-tested.

## Local checks performed in the package environment

- `npm test`: 37 tests passed, including four validator regression tests for incomplete bundles, inactive brands, non-rostered employees and duplicate process identifiers, plus a publish-persistence failure-path contract test.
- `node --check src/app.js`: passed.
- `node --check src/engine.js`: passed.
- `node --check src/data.js`: passed.
- SQL migration source reviewed for revision-checked writes and Manager authorization.

## Build limitation

`npm ci --ignore-scripts --no-audit --no-fund` did not complete before the execution timeout in the isolated environment. Consequently, `npm run build` was not run successfully here. The release must not be described as build-verified until the submitter runs `npm ci` and `npm run build` successfully on a machine with package registry access.

## Verified implementation properties

- The generator uses daily maximum matching to avoid assigning one employee to multiple full-shift slots on the same date.
- Hard eligibility and availability constraints are applied before strategy ranking.
- Generated plans are independently checked by `validateRoster`.
- The validator recomputes demand from configuration instead of trusting cached generator demand rows.
- Unavailable or otherwise invalid assignments do not count toward effective coverage.
- Strategy outputs are deterministic for identical configuration and inputs in the added regression test.
- Revision-checked workspace writes reject stale revisions instead of silently overwriting newer cloud snapshots.
- The publish workflow now waits for the cloud save to succeed; if persistence fails, it restores the local draft rather than reporting a successful publication.

## Known limitations that remain

1. Scheduling and validation run in the browser, not a trusted server-side service.
2. Operational entities are persisted as one Manager-protected JSONB snapshot; the normalized relational tables are not the live source of truth.
3. Publishing is currently a client-side workflow, not an atomic server-side transaction.
4. The application is a single shared Manager workspace; pod-lead authentication, sign-off and pod-scoped authorization are not implemented.
5. Audit history is stored inside the workspace snapshot and is not tamper-evident or append-only at the database layer.
6. Concurrent edits are rejected on stale revision; there is no automatic merge or conflict-resolution UI.
7. The four scheduling strategies are deterministic scoring variants of the same matching engine. They do not prove global monthly optimality or mathematical infeasibility.
8. Live RLS denial, concurrent-session behaviour, browser visual QA and public deployment require verification against the user's configured Supabase and hosting accounts.

## Release gate

Do not call the release production-ready until all of the following have been completed in the target environment:

- `npm ci`, `npm test`, and `npm run build` succeed.
- Manager and non-Manager authorization tests pass against Supabase.
- Two-browser stale-revision conflict behaviour is verified.
- Published roster immutability is verified.
- A production deployment is tested for login, refresh persistence, clean workspace and opt-in demo loading.

