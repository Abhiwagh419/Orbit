# Supabase backend setup (not yet connected to the browser app)

The current deliverable runs in demo mode with browser-local persistence. `supabase/schema.sql` is a PostgreSQL starting schema with RLS policies and lifecycle guards; it is **not** an integrated backend and has not been executed against your Supabase project. Do not describe Supabase persistence or authentication as implemented until the integration is completed and tested.

## Setup steps

1. Create a new Supabase project. Use a fresh project, not a database containing unrelated data.
2. Open **SQL Editor → New query** and run `supabase/schema.sql`.
3. In **Authentication → Users**, create your manager user.
4. Copy that user's Auth UUID. In SQL Editor, insert a manager profile:

   ```sql
   insert into public.profiles (id, full_name, role)
   values ('YOUR_AUTH_USER_UUID', 'Operations Manager', 'MANAGER');
   ```

5. Verify that the profile row exists and has role `MANAGER`. Never expose the Supabase `service_role` key in frontend code.
6. For the real integration, add the Supabase JS client, implement email/password sign-in, and replace `localStorage` reads/writes with authenticated database operations. All writes must rely on RLS; do not trust a role value supplied by the browser.
7. Implement roster generation as a server-side/Edge Function operation or a trusted backend transaction. Persist the draft, assignments, and validation run atomically. Only then transition the roster to `PUBLISHED`.
8. Test at minimum: anonymous access denied; viewer cannot mutate; pod lead sees only permitted scope (the starter policies currently grant authenticated read access across the workspace and therefore need pod-scoped refinement before real multi-tenant use); manager can configure; invalid roster cannot publish; published assignments cannot be changed or deleted.

## Important security qualification

The SQL starter policies are manager-write / authenticated-read for a single-workspace assessment demo. They are not a complete multi-tenant policy model. Pod-scoped read restrictions, account invitation, password reset, rate limits, audit immutability, server-side validation, and deployment secret management must be completed before operational use.
