# Verification and deployment

On an empty, disposable PostgreSQL server (no other databases) with contrib and client tools:

    ORBIT_DISPOSABLE_DB=yes PGHOST=localhost PGUSER=postgres PGPASSWORD=pw bash scripts/verify-db.sh
    npm ci && npm test && npm run build

Logs stay in `verification-logs/`, one per check; databases are kept if anything fails. The script creates the roles anon, authenticated and service_role, which remain on the server.

Deploy to staging only after every line says PASS: back up, then apply missing migrations in order through 027 (new database: `supabase/schema.sql` first). Then check in a browser: policy create/edit/toggle, holidays, request, approve, cancel, insufficient balance, missing policy, unpublished roster, reconciliation.
Roll back 027 first (it needs `orbit_private.acl_027`; do not delete that table), then 026 before 025. 025 rollback deletes holidays; 023 rollback destroys the ledger.
