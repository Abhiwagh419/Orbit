# Approach note — Orbit Smart Roster

## Problem framing

This is a constraint-based workforce scheduling problem, not a calendar-rendering exercise. The model separates employees, pods, brands, processes, process bundles, eligibility, operating requirements, dated absences and roster assignments.

## Scheduling approach

The generator expands the selected month's operating bundle demand into staffing slots and solves a min-cost maximum-flow network across the entire month. Each employee/date pair has a capacity of one, preventing double-booking. Employee monthly load is represented by convex-cost capacity units, so later assignments to the same employee carry progressively higher marginal cost. Candidate edge costs encode eligibility tier, pod affinity and optional employee preference.

The solver first maximizes the number of filled slots, then minimizes the encoded costs. It is optimal for that explicit network objective, not for every possible business preference or unmodelled rule. Remaining unfilled slots indicate that the current eligibility/availability graph cannot support more assignments. A separate validator independently recomputes operating demand and checks availability, eligibility, assignment uniqueness, calendar state and coverage.

## Business assumptions

- All sample employees share one 10:00–19:00 IST shift.
- A process bundle groups processes that one employee can handle concurrently. Shared bundle demand uses the maximum requirement; independently staffed processes must be separate bundles.
- Weekly off is a fixed employee weekday in this version.
- Holidays, brands and employee records are fictional sample data.
- Relief eligibility is explicitly configured; the application does not infer skills.

## Human control

The manager maintains eligibility, calendar rules, baseline staffing requirements, date-specific process exceptions and approved absences. The engine generates a draft and the independent validator blocks publication when hard findings remain. Human review remains necessary for bundle compatibility and staffing-policy decisions.

## Delivery status

Implemented: browser application, deterministic generator, independent validator, roster and coverage views, manual assignment changes, master-data configuration, Supabase email/password authentication, Manager-role authorization, persisted sessions, manager-RLS-protected JSONB workspace snapshot with revision-checked RPC writes, date-specific process demand overrides, CSV export and automated tests.

Not implemented: normalized writes to every relational domain table, trusted server-side roster generation and full server-side demand recomputation, automatic merge of concurrent edits, normalized entity persistence, production-enabled Pod Lead/Viewer UI, global weekly-off placement optimization, and verified public deployment. The workspace snapshot migration must be applied and live authentication/persistence must be tested in the submitter's Supabase project.
