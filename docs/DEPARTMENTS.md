# Departments and Organization Access

## Database setup

Run `supabase/migrations/009_departments_rbac.sql`, then create the first organization administrator in the Supabase SQL editor:

```sql
with o as (
  insert into organizations (name)
  values ('Your organization')
  returning id
)
insert into org_members (organization_id, user_id, role)
select id, 'AUTH_USER_UUID', 'ORG_ADMIN'
from o;
```

Replace `AUTH_USER_UUID` with the UUID of the user's Supabase Auth account.

Run `supabase/migrations/010_departments_hardening.sql` after migration 009.

## Organization roles and permissions

| Role | Departments | Members and manager mappings | Audit |
|---|---|---|---|
| Org Admin | Create, edit, archive and restore | Manage | Read |
| HR Manager | Read all departments | Read | None |
| Department Manager | Read assigned departments | Own access only | None |
| Supervisor | No department access | Own membership | None |
| Employee | No department access | Own membership | None |

Department Manager access is limited to departments assigned through `manager_departments`.

## Security hardening (migration 010)

Migration 010 adds database-level protections:

- Prevents users from changing their own organization membership role or active status.
- Allows manager mappings only for active users with the `DEPARTMENT_MANAGER` role.
- Prevents manager mappings from being created for archived departments.
- Automatically removes a department manager's mappings when their role is changed or their membership is deactivated.

## Application behavior

Accounts and organization roles are managed through Supabase Auth, `profiles`, and `org_members`.

After sign-in:

- Non-`MANAGER` profiles with active organization memberships are shown the Departments page.
- Users with multiple active organization memberships can select the organization they want to manage or view.
- Department data and manager mappings are loaded within the selected organization.
- `ORG_ADMIN` users can manage departments and manager assignments.
- `HR_MANAGER` users can view all departments in their selected organization.
- `DEPARTMENT_MANAGER` users can view their assigned departments.
- `SUPERVISOR` and `EMPLOYEE` users see a notice because their department-specific application views are not implemented yet.
- Legacy `MANAGER` profiles continue to use the full roster application. Their access is governed by the legacy profile role rather than the selected organization role.

## Security limitations

The existing roster tables are not organization-scoped. Some roster data may be readable by any signed-in account.

The roster is also not scoped by department. Organization and department access controls currently apply to the Departments module, not the entire roster application.

Teams, employee management, account provisioning, role-specific dashboards, supervisor and employee views, and employee CSV import are not implemented.

## Database testing

The SQL integration tests require an empty, disposable PostgreSQL database. Do not run them against production data.

Set `TEST_RLS_DATABASE_URL` to the connection string for the throwaway test database, then run:

```bash
npm test
```

The database integration tests have not been verified unless they have been run successfully against that disposable database.