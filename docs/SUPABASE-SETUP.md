# Supabase setup and deployment

Orbit uses Supabase Auth for manager sign-in and a manager-RLS-protected `workspace_state` row for durable workspace persistence.

## Existing project bootstrap

The base relational schema is `supabase/schema.sql`. The workspace persistence addition is `supabase/migrations/001_workspace_state.sql`.

If the base schema has already been applied and the Manager profile exists:

1. Open the existing Orbit project in Supabase.
2. Go to **SQL Editor → New query**.
3. Paste and run the complete contents of `supabase/migrations/001_workspace_state.sql`.
4. Confirm the `workspace_state` table exists under **Table Editor**.
5. Confirm the Manager account exists in **Authentication → Users** and has a matching `public.profiles` row with `role = 'MANAGER'`.

Do not rerun the base schema on a populated project. It creates enum types and tables that may already exist.

## Frontend environment

Create `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY
```

Use the project's publishable key (or legacy anon public key). Never use a `service_role` or secret key in browser code, Vercel, Netlify, or GitHub.

## Run locally

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. Sign in with the existing Manager email and password.

## Data persistence model and security boundary

The browser application keeps its scheduling engine and current domain model intact. To avoid destructive or lossy remapping of the existing string identifiers and bundle semantics, the current integration stores the complete workspace snapshot (master data, absences, roster, versions, overrides and activity history) as JSONB in one `workspace_state` row. RLS permits only authenticated profiles whose database role is `MANAGER` to read or write that row. The authenticated user ID is attached to each update.

This is a pragmatic single-workspace assessment implementation, not a normalized multi-tenant production architecture. The relational tables in `schema.sql` remain the planned normalized model, but the current browser app does not yet write each entity into those tables. The activity history is part of the workspace snapshot and is therefore not tamper-proof. Roster generation and validation still execute in the browser; publishing is a UI-level workflow, not yet a trusted server-side transaction.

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

A production multi-user release should normalize the JSON snapshot into the relational tables, enforce pod-scoped read policies, move generation/validation/publish into a trusted server-side transaction, add immutable server-side audit events, and implement conflict-safe concurrent editing/version checks.
