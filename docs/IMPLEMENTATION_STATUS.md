# Implementation status (27 December 2026)

## Implemented (not verified against PostgreSQL or a browser)
- Organizations, five roles, departments, teams, employees, shift definitions and eligibility (009–014).
- Leave types, requests, single-step approval (015); access corrections (016).
- Approved leave reaches the legacy roster automatically, matched by employee ID; publication is blocked on conflict (017).
- Consecutive-day limit (008).

## Compatibility layer
The roster still lives in the JSONB workspace with its own employees and shifts. Only approved leave crosses over. Leave refreshes on sign-in, view changes, generate and publish.

## Not implemented
Leave policies, balances, partial days, approval chains; attendance; scheduler use of employee and shift records; department and team rosters; dashboards; notifications; reports.
