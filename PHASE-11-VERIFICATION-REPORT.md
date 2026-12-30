# Phase 11 verification report (27 December 2026)

**Decision: BLOCKED BY ENVIRONMENT.** No SQL has run. No PostgreSQL server or client here.

| Category | Status |
|---|---|
| Clean migration, upgrade from 024, policy selection, deductions, ledger, RLS, rollback (including 027 privilege restore), concurrency | Not tested |
| Node tests (101: 99 passed, 0 failed, 2 skipped) | Passed |
| Script syntax (`bash -n`) and harness tests with fake client tools | Passed |
| Production build (`vite: not found`; `npm ci` crashed in the previous pass) | Failed |
| Browser workflows | Not tested |

## Still not covered by the script
Behavioural row access for schema.sql and 001-008 tables (catalogue checks only); views are checked by catalogue; real Supabase Auth; upgrade on the real base schema (it uses the test stub); rollback of 023 or earlier.

## 027 rollback
Grants are saved in `orbit_private.acl_027` before changes and restored from it. Effective privileges match; a function that had no explicit grant list gets an equivalent explicit one. Functions dropped or re-created after 027 are skipped with a notice. 027 refuses to run if a grant was made by someone other than the owner. Functions created after 027 are not protected automatically.
`service_role`: no code in this repository calls a function with it, so 027 only preserves what it already had on non-trigger functions.

## 027 schema safety
027 creates `orbit_private`, marks it, and refuses any existing schema that lacks the mark, has another owner or holds anything besides its snapshot. Rollback checks the mark, uses no CASCADE, and keeps the schema if other objects are in it. The check relies on `pg_depend` listing a schema's objects, which has not been confirmed on a running server. SQL: **Not tested**. Node 99 passed, 0 failed, 2 skipped. Build: failed (`vite: not found` here; a permission error was reported in an independent run). Decision unchanged: BLOCKED BY ENVIRONMENT.

## 027 contents check (V5)
The check lists relations, functions, types and namespace dependencies, allowing only acl_027, its primary key, row types and constraints, so it does not depend on which of those PostgreSQL records against the schema. The V4 test did not prove that a re-run was refused; refusal is now detected by a temporary anon grant that a successful run would remove. Repeatability, refusal and rollback: **Not tested** (no PostgreSQL). Decision: BLOCKED BY ENVIRONMENT.

## 027 snapshot structure (V6)
Migration and rollback require the exact table: owner and kind, four columns (type, order, nullability, no default), only the primary key on `fn`, one index, no other grants, triggers, rules, policies or inheritance. A table once given an extra column stays rejected, even after the column is dropped. Row **contents** are not protected: whoever owns the table can edit saved grants and the rollback would apply them. SQL: **Not tested**. Node: 102 tests, 100 passed, 0 failed, 2 skipped. `bash -n`: passed. Build: failed. Decision: BLOCKED BY ENVIRONMENT.

## 027 tampering tests (V7)
For each of the ten changes the helper now runs the migration and then the rollback, and after each checks that the snapshot exists with the same rows, grants are unchanged and unrelated objects remain. V6 already ran the migration (through `rollback_027_refuses.sql`) but captured the snapshot only afterwards. SQL: **Not tested**.
Test duration: `engine.test.js` runs full roster generations and takes most of a minute on one CPU; it exits normally.
