# Departments (migration 009)

Run `supabase/migrations/009_departments_rbac.sql`, then create the first admin in the Supabase SQL editor:

```sql
with o as (insert into organizations (name) values ('Your organization') returning id)
insert into org_members (organization_id, user_id, role)
select id, 'AUTH_USER_UUID', 'ORG_ADMIN' from o;
```

| Role | Departments | Members and manager mappings | Audit |
|---|---|---|---|
| Org Admin | create, edit, archive | manage | read |
| HR Manager | read all | read | none |
| Department Manager | read assigned | own access only | none |
| Supervisor, Employee | none | own membership | none |

Run `010_departments_hardening.sql` after 009. It blocks changing your own membership, allows mappings only for active department managers and active departments, and removes mappings on demotion.

Accounts and roles are created in Supabase (Auth, `profiles`, `org_members`). Non-`MANAGER` profiles with an active membership see only the Departments page; Supervisor and Employee see a notice. The full roster app needs a legacy `MANAGER` profile and, once organizations exist, `ORG_ADMIN` in the organization that owns the roster (migration 011).

**Legacy data (011):** the existing roster is one workspace with one owner. Applying 011 while organizations exist closes it until you record the owner in the SQL editor: `insert into legacy_workspace_owner (organization_id) values ('ORG_UUID');`. Other organizations get no roster. Rows are not changed.

Security limits: database functions other than workspace save and publish were not reviewed for organization scope. The roster is not scoped by department. Database tests: `TEST_RLS_DATABASE_URL=... npm test` against an empty throwaway database.
