# Orbit — Smart Roster Management System

A browser-based monthly workforce roster planner created for the Datastraw Technologies Full Stack AI Developer Intern assessment.

> **Honest delivery status:** this is a functional assessment demo, not a production multi-user service. The scheduling engine and UI run locally in the browser; current persistence is `localStorage`. A Supabase PostgreSQL schema starter is provided in `supabase/schema.sql`, but it is not connected to the app and has not been run against a live Supabase project. Authentication, server-side authorization and shared persistence are therefore not implemented.

## Run locally

Requirements: Node.js 20 or newer. No third-party runtime dependencies are required.

```bash
npm start
```

Open http://localhost:4173. Run automated tests with:

```bash
npm test
```

## Assessment coverage

- 33 rostered employees, 3 pod leads, 3 initial pods, 20 fictional brands and 5 process types.
- 16/20 brands use a single-resource staffing pattern; 4 use multi-resource patterns.
- Brand and process-level operating calendars: 365 days, no Sundays, no public holidays, or no Sundays/public holidays.
- Process-level minimum staffing, employee eligibility tiers and cross-trained relief resources.
- Employee-specific weekly offs, planned leave, unavailability and comp-off dates.
- Monthly roster generation for variable month lengths and leap years.
- Company, pod, brand, process and employee filters/views.
- Coverage health, dated coverage gaps and hard validation findings.
- Manual assignment add/remove with full revalidation.
- Employee and brand editing; add employees, brands, pods and brand processes; configure process calendars and minimum staffing; add/remove eligibility allocations.
- Record post-generation absence/unavailability and regenerate to evaluate replacement capacity.
- Publication gate, read-only published snapshots in the current browser, local activity history and CSV export.

## Scheduling design

### Data model

- **Employee:** belongs to a pod; has a weekly-off weekday, shift and employment dates.
- **Pod:** operational grouping with a designated pod lead.
- **Brand:** belongs to a pod and has active/inactive status.
- **Process:** brand-specific work with its own operating calendar and minimum staffing.
- **Bundle:** compatible processes that one person can handle concurrently during the same shift.
- **Eligibility:** employee-to-bundle/process relationship with PRIMARY or RELIEF tier.
- **Absence:** dated LEAVE, UNAVAILABLE or COMP_OFF event.
- **Assignment:** one employee, date and bundle; one full-shift assignment per employee/date.

### Generator

1. Enumerates every date in the selected month.
2. Calculates operating demand independently for each process using its calendar and public holidays.
3. Groups compatible processes into staffing bundles. Shared bundle demand uses the maximum active process requirement; independently staffed work must use separate bundles.
4. Expands bundle demand into slots and removes employees who are not active, rostered, available or eligible for every active process in that bundle.
5. Uses deterministic augmenting-path bipartite matching to maximize the number of filled slots for each day.
6. Reports remaining slots as coverage gaps; it does not claim a proof of global infeasibility.
7. Runs an independent validator that recomputes demand from configuration instead of trusting cached generator demand.

### Hard constraints enforced in the engine

- No employee receives more than one full-shift assignment per date.
- No assignment on an employee's configured weekly off, approved leave, unavailable date or comp-off.
- Employee must be eligible for every process in the bundle.
- Assignment must be within the selected month and active process calendar.
- Every operating process must meet minimum staffing.
- Publishing is blocked when hard validation findings remain.

## Known limitations — disclose these in the demo

1. Browser-local storage only; data does not synchronize across browsers or users.
2. No authentication, server-side authorization, or database-backed audit log.
3. Weekly offs are fixed per employee and are not automatically optimized across the month.
4. The daily matching approach is deterministic but not a globally optimal month-wide schedule. A matching failure is reported as uncovered demand, not a proof that no valid monthly plan exists.
5. All sample employees use one General shift (10:00–19:00 IST); shift compatibility is not yet configurable.
6. Comp-off is represented as an unavailable date; accrual and balance accounting are not implemented.
7. Bundle compatibility is a manager-configured business assumption. Incorrectly grouping independently staffed processes can understate demand.
8. Local activity history and published snapshots can be changed by someone with access to the browser profile; they are not a security boundary.
9. The Supabase schema in `supabase/schema.sql` is a starter artifact only. It has not been integrated or verified against a live project.

## Verification status

See [`docs/IMPLEMENTATION-STATUS.md`](docs/IMPLEMENTATION-STATUS.md) for the exact implemented/unverified breakdown and checks performed.

## Supabase backend starter

See [`docs/SUPABASE-SETUP.md`](docs/SUPABASE-SETUP.md). Never put a Supabase `service_role` key in browser code. Do not claim connected persistence or authentication until the app has been integrated and tested against a real Supabase project.

## Project structure

```text
index.html
server.mjs
src/
  app.js          UI, state, interactions and local demo persistence
  data.js         fictional assessment seed dataset
  engine.js       roster generator, validator and assignment operations
  styles.css      application styling
tests/
  engine.test.js  automated scheduling and validation tests
supabase/
  schema.sql      PostgreSQL/RLS starter schema (not connected)
docs/
  approach-note.md
  assumptions.md
  demo-script.md
  SUPABASE-SETUP.md
.env.example
```

## Assessment questions

1. **How are employees, brands, processes, pods and relationships modelled?** Employees belong to pods; brands belong to pods; each brand has processes; process bundles group compatible work; eligibility links employees to bundle/process pairs; requirements define calendars and minimum staffing.
2. **How does generation and validation work?** Daily demand becomes staffing slots; deterministic bipartite matching assigns eligible available employees. An independent validator recomputes demand and checks availability, eligibility, uniqueness, operating calendars and coverage.
3. **How are single-resource and multi-resource brands handled?** A single-resource brand can place compatible processes in one bundle. Multi-resource brands use separate bundles for independent work and multi-slot bundles where multiple people share a process.
4. **What if an employee managing every process for a brand becomes unavailable?** The generator excludes that employee and attempts eligible relief resources. If no eligible employee remains, a dated hard coverage gap is raised and publication is blocked.
5. **How are conflicts and insufficient staffing handled?** The validator reports dated findings with affected brand/process and actual versus required staffing. Managers must correct the configuration or draft; invalid rosters cannot be published through the UI workflow.
6. **What is automated and what remains under human control?** Slot matching, coverage calculation and validation are automated. Eligibility, bundle compatibility, holidays, approved absences and publication decisions remain manager-controlled.
7. **What changes if team and brand counts double?** Move state to normalized PostgreSQL, introduce authenticated server-side APIs and transaction-safe roster generation, add effective-dated configuration, scoped permissions, concurrency tests and solver-backed optimization if constraints warrant it.
8. **What would be improved with one additional week?** Complete Supabase authentication/persistence and server-side roster workflows first; then add automated weekly-off optimization, stronger fairness metrics, end-to-end tests and operational reporting.

## Deployment

The current application is static and can be hosted on Vercel or Netlify by publishing the repository root. Verify the public URL in a private/incognito browser after deployment. This deploys the browser demo only; it does not create shared persistence or authentication.
