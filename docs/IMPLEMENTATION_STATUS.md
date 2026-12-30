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
