# Approach note — Orbit Smart Roster

## Problem framing

This is a constraint-based workforce scheduling problem, not a calendar-rendering exercise. The model separates employees, pods, brands, processes, process bundles, eligibility, operating requirements, dated absences and roster assignments.

## Scheduling approach

The generator expands each operating process bundle's demand into daily staffing slots and applies deterministic bipartite matching. Slots with fewer eligible candidates are considered first; augmenting paths seek a maximum-cardinality assignment for that date. An employee can receive at most one full-shift assignment per day. A separate validator recomputes operating demand from configuration and checks availability, eligibility, assignment uniqueness, calendar state and coverage.

The generator reports uncovered demand. It does not claim a proof of global infeasibility, because weekly-off placement is not jointly optimized across the month.

## Business assumptions

- All sample employees share one 10:00–19:00 IST shift.
- A process bundle groups processes that one employee can handle concurrently. Shared bundle demand uses the maximum requirement; independently staffed processes must be separate bundles.
- Weekly off is a fixed employee weekday in this version.
- Holidays, brands and employee records are fictional sample data.
- Relief eligibility is explicitly configured; the application does not infer skills.

## Human control

The manager maintains eligibility, calendar rules, staffing requirements and approved absences. The engine generates a draft and the independent validator blocks publication when hard findings remain. Human review remains necessary for bundle compatibility and staffing-policy decisions.

## Delivery status

Implemented: browser demo, sample data, deterministic generator, independent validator, roster and coverage views, manual assignment changes, employee/brand/process/pod creation or editing where exposed, local activity history, CSV export and automated engine tests.

Not implemented: connected Supabase persistence, authentication, server-side authorization, real multi-user concurrency, pod-scoped permissions, database-backed audit history, global weekly-off optimization, and production deployment. A Supabase schema starter and setup guide are included, but schema execution and integration must be performed and verified in the submitter's own project.
