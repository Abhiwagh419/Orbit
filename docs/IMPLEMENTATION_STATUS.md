# Implementation status (26 December 2026)

## Implemented
- Scheduling fixes, consecutive-day limit (008), CSV and archived-roster hardening.
- Departments: schema, five role values, multi-department manager mapping, RLS and audit triggers (009).
- Department security hardening (010), including membership-change protection and manager-mapping cleanup on demotion or deactivation.
- Multi-organization membership selection in the Departments UI.

## Partial
- Departments UI: list, search, filter, create, edit, archive, restore, manager assignment. Not tried in a browser.
Sign-in for the five organization roles; only the Departments page exists for them.

## Not implemented
Teams, employee management, account provisioning, role dashboards, supervisor and employee scope, roster scoping, CSV employee import, remaining Phase 3 documents.

## Not verified
Migrations 008, 009 and 010, both SQL tests, production build, live Supabase.
