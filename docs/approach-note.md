# Approach note — Orbit Smart Roster

## Problem framing

The assessment is a constraint-based workforce scheduling problem, not a calendar-rendering exercise. Orbit models employees, pods, brands, processes, work bundles, eligibility, operating calendars, staffing requirements, dated absences and roster assignments separately.

The core design decision is to calculate demand at the process level, then represent compatible processes as bundles when one employee can perform them concurrently during the same full shift. This distinguishes shared work from independently staffed work and avoids treating every process as an unrelated headcount requirement.

## Scheduling approach

For a selected month, the generator enumerates operating dates, calculates each process's demand from its calendar and staffing rules, and expands the resulting bundle demand into staffing slots. It builds a month-wide min-cost maximum-flow network:

- Employee/date capacity is one, preventing full-shift double-booking.
- Candidate edges exist only for employees who are active, available and eligible for every process in the bundle.
- Maximum flow prioritizes the number of covered staffing slots.
- Encoded edge costs then represent eligibility tier, pod affinity, optional employee preference and convex monthly workload balancing.

A separate validator recomputes demand from the configured rules and checks assignment uniqueness, eligibility, availability, calendar state and coverage. Unfilled demand is surfaced as a dated coverage finding rather than hidden by an invalid assignment.

The four strategy variants use different policy weights. Each is optimal for its own encoded cost model; the comparison is not a claim of a universally optimal business roster.

## Persistence and publication

Supabase Auth protects the Manager workspace. The active application persists its workspace as a revision-checked JSONB snapshot. The publication RPC performs database-side assignment integrity checks, recomputes process calendars, date overrides, shared-bundle demand and per-process coverage through migration 007, increments the revision and records the publication event atomically.

The normalized relational schema and pod-scoped RLS policies are foundations for a future repository cutover. The browser application has not yet switched from the JSONB snapshot to normalized entity persistence. The current UI is Manager-only; Pod Lead and Viewer workflows remain disabled. Roster generation and interactive validation still execute in the browser.

## Business assumptions and human control

- Sample employees share one 10:00–19:00 IST General shift.
- A bundle means its processes can be performed concurrently by one employee during the same shift.
- Shared bundle demand uses the maximum active process requirement; independent work must be represented by separate bundles.
- Weekly offs are fixed employee weekdays in this version.
- Holidays, brands and employee records in the assessment dataset are fictional.
- Relief eligibility is configured explicitly; the application does not infer skills.

The manager controls eligibility, bundle compatibility, calendars, staffing minimums, weekly offs, approved absences, manual draft changes and publication. These decisions require operational context and should remain reviewable by a human. The system automates repetitive matching, validation, impact analysis and recommendations, while refusing to silently violate hard constraints.

## Verification status

The project owner reports that the current source passes 59 automated tests and a Vite production build, migration 007 is applied in production, and the deployed application is available at https://orbit-roster.vercel.app/. The November 2026 production snapshot was verified at revision 17 with 796 assignments after migration verification. These are owner-reported results and should be rechecked if the source or database changes.
