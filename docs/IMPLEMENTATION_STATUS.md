# Implementation status (26 December 2026)

## Implemented
- Scheduling fixes, consecutive-day limit (008), CSV and archived-roster hardening.
- Departments: schema, five role values, multi-department manager mapping, RLS, audit triggers (009).

## Partial
- Departments UI: list, search, filter, create, edit, archive, restore, manager assignment. Not tried in a browser.
Sign-in for the five organization roles; only the Departments page exists for them.

## Not implemented
Teams, employee management, account provisioning, role dashboards, supervisor and employee scope, roster scoping, CSV employee import, remaining Phase 3 documents.

## Not verified
Migrations 008, 009 and 010, both SQL tests, production build, live Supabase.

## Access context (migration 011)
Organization selector and roster ownership implemented; not run against PostgreSQL or in a browser. Teams, employees, account linking and team or department scoped rosters are not implemented.

## Teams (012)
Implemented in code, not run against PostgreSQL or a browser. Roster integration needs employee records.

## Employees (013)
Implemented in code, unverified. Phase 4 shifts, attendance, leave, roster integration, dashboards, notifications and reports are not implemented.

## Shifts (014)
Definitions, overnight hours and eligibility, implemented but not run against PostgreSQL or a browser. Not used by the roster scheduler. No dated shift assignments or team-specific shifts. Apply after 013.

## Leave (015, apply after 014)
Leave types, requests, single-step approval (supervisor, department manager, HR or admin), overlap prevention, no self-approval. No balances, policies, partial days or approval chains. Approved leave does NOT reach the roster scheduler. Unverified against PostgreSQL and a browser.

## 016 and roster leave sync
016 closes a self-approval hole and a cross-department team exposure. The roster manager applies approved leave with a button on the Leave page (matched by employee ID); it is not automatic, and the database does not check leave requests at publication. 016 and its SQL test have not run.
