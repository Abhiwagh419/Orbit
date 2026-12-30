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

Limits: the app still admits only the legacy `MANAGER` profile role, so the other roles are enforced in the database but cannot use the UI. Manager mappings are set in SQL. The existing roster is not scoped by department.
