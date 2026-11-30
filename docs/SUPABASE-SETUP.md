# Supabase setup and deployment

Orbit uses Supabase Auth for manager sign-in and a manager-RLS-protected `workspace_state` row for durable workspace persistence.

## Existing project bootstrap

The base relational schema is `supabase/schema.sql`. Workspace persistence and security migrations are `supabase/migrations/001_workspace_state.sql`, `002_manager_policy_hardening.sql`, `003_workspace_concurrency.sql`, `004_normalized_operational_foundation.sql`, `005_server_side_publication.sql`, and `006_role_scope_and_audit_governance.sql`.

If the base schema has already been applied and the Manager profile exists:

1. Open the existing Orbit project in Supabase.
2. Go to **SQL Editor → New query**.
3. Paste and run `supabase/migrations/001_workspace_state.sql`.
4. Run `supabase/migrations/002_manager_policy_hardening.sql` to restrict the unused relational starter tables to Manager profiles.
5. Run `supabase/migrations/003_workspace_concurrency.sql` to enable revision-checked cloud saves. This migration is required by the current app version.
6. Run migration `004_normalized_operational_foundation.sql` to add the normalized operational schema.
7. Run migration `005_server_side_publication.sql` to install the trusted publication RPC and published-roster immutability guard.
8. Run migration `006_role_scope_and_audit_governance.sql` to establish pod-scoped normalized-data policies and trusted audit writes.
9. Confirm the Manager account exists in **Authentication → Users** and has a matching `public.profiles` row with `role = 'MANAGER'`.
10. Confirm `workspace_state` has a `revision` column and `save_workspace_state`, `publish_workspace_state`, and `record_audit_event` are listed under **Database → Functions**.

For the already-configured Orbit project that has migrations 001, 002 and 003 applied, run migrations **004, 005, and 006**, in that order, once each. Do not rerun migrations 001/002/003 or the base schema on a populated project; the base schema creates enum types and tables that may already exist.

## Frontend environment

Create `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY
```

Use the project's publishable key (or legacy anon public key). Never use a `service_role` or secret key in browser code, Vercel, Netlify, or GitHub.

## Run locally

Use Node.js 20.19+ or 22.12+.

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. Sign in with the existing Manager email and password.

## Data persistence model and security boundary

The browser application keeps its scheduling engine and current domain model intact. To avoid destructive or lossy remapping of the existing string identifiers and bundle semantics, the current integration stores the complete workspace snapshot (master data, absences, roster, versions, overrides and activity history) as JSONB in one `workspace_state` row. RLS permits only authenticated profiles whose database role is `MANAGER` to read or write that row. The authenticated user ID is attached to each update. When two sessions edit concurrently, stale writes are rejected by revision checks. Publishing uses the dedicated `publish_workspace_state` RPC, which independently checks key assignment conflicts, commits the snapshot revision and an audit event atomically, and blocks in-place edits to the published roster.

This is a pragmatic single-workspace assessment implementation, not a normalized multi-tenant production architecture. The relational tables in `schema.sql`, extended by migration 004, form the normalized model foundation. The current browser app does not yet write each entity into those tables. The activity history in the snapshot remains client-editable; the database `audit_events` entry for publication is append-only. The publication RPC independently checks month boundaries, active employee/brand/bundle references, employment dates, weekly offs, absences, process membership, eligibility and double-booking. Migration 007 additionally recomputes process operating calendars, holidays, date-specific overrides, shared-bundle demand and per-process coverage in PostgreSQL; publication no longer relies solely on the browser-supplied coverage result. Server-side roster generation is still not implemented.

## Deployment

Set the same two environment variables in the hosting provider's project settings. For Vercel, use the Vite framework preset and `npm run build`; output directory is `dist`. Do not commit `.env.local`.

Before submitting, verify:
- Manager login succeeds and survives refresh.
- Invalid credentials are rejected.
- A non-manager profile is denied.
- A change survives refresh and a second browser session after the cloud save completes.
- A signed-out visitor cannot see the workspace.
- The browser console has no uncaught errors.

## Remaining production hardening

Phase 1 now adds the normalized schema foundation but does not yet migrate live workspace records or switch the app's repository. A production multi-user release still needs a tested snapshot import, repository cutover and rollback; pod-scoped policies; trusted server-side roster generation; Revision-checked snapshot writes are implemented, but conflicts require a reload and manual reapplication; there is no automatic merge.


## Phase 2 migration

After the Phase 1 migration 004 is installed, run `supabase/migrations/005_server_side_publication.sql` once in the Supabase SQL Editor. It replaces the normal snapshot-save function with an additional published-roster immutability guard and adds the manager-only `publish_workspace_state(jsonb,bigint)` RPC. Do not expose the Supabase service-role key in the browser. The migration is additive and does not remove `workspace_state`.

### Phase 3 — role governance migration

After migrations 001–005, run `supabase/migrations/006_role_scope_and_audit_governance.sql`.

Provision roles through `public.profiles` as a trusted Manager/admin operation. A Pod Lead profile must have its `pod_id` set to the pod it owns; a Viewer profile must have its `pod_id` set to the pod it may inspect. Do not grant these accounts access to the current browser app yet: the active `workspace_state` snapshot and current frontend remain Manager-only until the normalized repository cutover. Existing roster versions with `pod_id IS NULL` are intentionally Manager-only.

Audit writes for Pod Leads must use `public.record_audit_event(action, entity_type, entity_id, details, pod_id)`; direct table inserts are revoked. Viewers cannot write audit events. Verify policies using separate Manager, Pod Lead, and Viewer test accounts in a non-production Supabase environment before rollout.


## Before deployment

Copy `.env.example` to `.env.local` and enter the Supabase project URL and publishable key. The publishable key is intended for browser use; never use a service-role or secret key in this file. Run `npm ci`, `npm test` and `npm run build` before deploying. Test role policies and publication with separate accounts in a test Supabase project first.


### Phase 4 — independent server-side coverage validation

After migrations 001–006, run `supabase/migrations/007_server_side_coverage_validation.sql` in the staging Supabase SQL Editor. This migration adds a private helper called only by the Manager-only publication RPC. It recomputes each active bundle's process operating dates from process/brand calendars, holidays and date overrides; derives shared-bundle demand using the maximum active-process minimum; requires each assignment to contain exactly the processes operating for that bundle/date; and rejects any process whose assigned eligible staff count is below the derived demand. The helper's direct execution is revoked from `PUBLIC`, `anon` and `authenticated`.

Run this migration in staging first. Test a fully covered month, a month with a known absence/coverage gap, a closed-process override, an open-process override, a minimum-staff override, and a deliberately falsified client validation result. Do not run it against production until these staging tests pass. This migration does not move the app to normalized-table persistence and does not implement server-side roster generation.
