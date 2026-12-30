# Implementation status (26 December 2026)

## Implemented
- Scheduling fixes, consecutive-day limit (008), CSV and archived-roster hardening.
- Departments: schema, five role values, multi-department manager mapping, RLS, audit triggers (009).

## Partial
- Departments UI: list, search, create, archive, restore. No edit screen. Not tried in a browser.

## Not implemented
Teams, employee management, account provisioning, UI access and dashboards for the five roles, supervisor and employee scope, roster scoping, CSV employee import, remaining Phase 3 documents.

## Not verified
Migrations 008 and 009, both SQL tests, production build, live Supabase.
