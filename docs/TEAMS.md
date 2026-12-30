# Teams (migration 012, apply after 011)

Tables: `teams` (belongs to one department), `team_members` (one active team per person per organization; adding elsewhere transfers), `team_supervisors` (many to many). Assignments are ended, never deleted. Members, leads and supervisors are organization accounts (`org_members`); employee records will link to these.

| Role | See | Edit teams and members | Assign supervisors |
|---|---|---|---|
| Org Admin | all | yes | yes |
| HR Manager | all | yes | no |
| Department Manager | assigned departments | yes | yes |
| Supervisor | assigned active teams | no | no |
| Employee | own active team, own memberships | no | no |

Department Managers can list their organization's account IDs and roles to pick members. Limits: people appear as account IDs; no roster integration; migration and `tests/sql/teams_rls.sql` not yet run.
