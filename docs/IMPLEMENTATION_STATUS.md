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

## Identity mapping (018)
The roster owner's Org Admin confirms links on the Identity mapping page. A link wins over the employee ID; unlinked people still match by unique ID. Leave and inactive status flow through it. Shifts, department and team scope do not yet. Changing a link does not recheck an already published roster. Status applies to whichever month is being scheduled, including past months. Not run against PostgreSQL or a browser. Apply 018 before using this code.

## Status dates (019)
Eligibility follows the status effective date and joining date; every status except ACTIVE is ineligible. Status changes made before 019 are dated from when they were recorded, so earlier dates count as active. Mapping changes warn about the current roster only, not archived ones. Not run against PostgreSQL or a browser.

## Shift links and status order (020)
Set up on the Shifts page (roster owner's Org Admin). Once a roster shift is linked, its people need an employee record, eligibility and a matching department, or they are unavailable; times, breaks and paid minutes are copied onto the roster shift. Unlinked shifts behave as before. The scheduler is day-based: shift times do not affect optimization or overlap. Shifts have no team restriction. Removing a link keeps the copied times. A status correction moving an effective date later does not retract the earlier entry. Not run against PostgreSQL or a browser. Apply 020 before using this code.

## Paid-time balance and fixes (021)
Generation balances paid minutes for linked shifts; fairness figures and replacement ranking still count days. Removing a link restores roster times, except links already applied by the previous release (times stay, paid minutes are cleared). No minimum-rest rule. Apply 021 after 020.

## Rest and ranking
Minimum rest hours apply in the app (generation, manual edits, replacements, validation), not in the database publication guard, and not across months. Replacement ranking and a paid-hour range use linked shifts. Shift times copied by releases before Phase 6 are flagged for manual correction; ones Phase 6 already saved as originals cannot be detected. Overlap cannot occur with one shift under 24 h per person per day. Team-specific shifts are not implemented.

## 022 rest and team shifts
Rest is calculated from actual intervals, including neighbouring published months, in the app and at publication. Team restrictions use current membership and apply to linked shifts only. Supersedes the earlier rest and team notes. Not run against PostgreSQL or a browser. Apply 022 before using this code. Leave policies, ledger and multi-level approval are not implemented.

## 023 leave ledger
Policies, accrual and ledger: see docs/LEAVE.md. Unverified.

## 024 leave corrections
See docs/LEAVE.md. Unverified. Calendars, carry-forward, expiry, partial days, approval levels and notifications are not implemented.

## 025 calendars
See docs/LEAVE.md. Unverified. Carry-forward, expiry, partial days, approval chains and notifications are not implemented.
