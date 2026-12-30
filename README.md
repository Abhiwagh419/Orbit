# Orbit — Smart Roster Management System

**Live application:** https://orbit-evaluator.vercel.app/
**GitHub repository:** https://github.com/Abhiwagh419/Orbit  
**Demo video:** https://drive.google.com/file/d/18_sWoTdj1zlgs8BeEuxz9ABl0ubF8MMx/view?usp=drive_link  
**LinkedIn:** https://www.linkedin.com/in/abhiwagh419/  
**Assessment:** Datastraw Tech — Smart Roster Management System

## 1. About Orbit

Orbit is a browser-based application for planning and managing monthly employee rosters across multiple brands, processes and operational pods.

I built it to solve the scheduling problem behind a roster, not just to display employees on a calendar. A process may need a certain number of eligible people on a particular day, while employees may have weekly offs, leave or other unavailable dates. Different processes can also follow different operating calendars. Orbit brings these rules together, generates a monthly draft, highlights coverage gaps and validates changes before a roster can be published.

The application is currently designed around a Manager workflow. A Manager can configure workforce and operating rules, generate and review a roster, make draft changes, inspect validation results and publish a valid roster.

## 2. Sample data and assumptions

The assessment asks for a realistic sample dataset with at least 30 employees. Orbit includes an optional fictional assessment dataset with the following size:

| Item | Sample data |
|---|---:|
| Employees | 33 |
| Brands | 20 |
| Operational pods | 3 |
| Process types | 5 |
| Single-primary-resource brands | 16 of 20 |
| Multi-resource brands | 4 of 20 |

The 16 out of 20 split represents the assessment's approximate 80% single-resource pattern. The other four brands demonstrate multi-resource arrangements, including separate process responsibilities and shared process coverage.

The sample employee names, brands, holidays and staffing rules are fictional. A new workspace starts empty; the Manager can load the assessment dataset for demonstration.

### Assumptions in this version

- Sample employees use one General shift from 10:00 AM to 7:00 PM IST.
- A work bundle groups processes that one employee can handle concurrently during that shift.
- Processes that need separate employees are represented by separate bundles.
- Each employee has a configured fixed weekday off. Orbit does not automatically choose or rotate weekly offs.
- Primary and relief eligibility are configured explicitly. Orbit does not infer an employee's skills.
- A comp-off is treated as an unavailable date. Comp-off balance and accrual tracking are not included.
- Sample data is for assessment demonstration only and is not real employee or client data.

## 3. Main features

### Workforce, brands and processes

- Maintain employee, pod, brand and process information.
- Configure employee eligibility for work bundles and processes.
- Represent primary and relief resources.
- Update workforce and allocation information through the application rather than changing source code.
- Review allocations and eligibility by pod, brand and employee.

### Process-specific operating calendars

Each process can have its own operating calendar. The current model supports:

- 365-day operations, including Sundays and public holidays.
- Daily operations with public holidays off.
- Sundays and public holidays off.
- Different calendars for different processes under the same brand.
- Date-specific changes to whether a process operates and to its minimum staffing requirement.

A brand's operating calendar and an employee's weekly off are separate rules. For example, a process can operate on Sunday even if a particular employee has Sunday configured as their weekly off.

### Monthly roster generation

The Manager selects a month and generates a roster for the workforce. The scheduler considers:

- Brand and process operating calendars.
- Minimum staffing requirements, including date-specific overrides.
- Employee eligibility and resource allocation.
- Employee weekly offs and public holidays.
- Planned leave, unavailable dates and comp-offs.
- Employees who are eligible to cover multiple brands or processes.
- Employee preferences where configured.

The roster shows assignments and non-working states. Coverage views compare required staffing with actual assignments for each operating process and date.

### Roster and operational views

The application includes:

- **Overview:** workforce and roster summary.
- **Monthly roster:** schedule view with filters and employee assignment details.
- **Coverage:** required staffing, assigned staffing and uncovered requirements.
- **Team & allocation:** employees, pods, brands, processes and eligibility.
- **Changes & validation:** absence impact, possible replacements and validation findings.

The roster can be inspected using available pod, brand, process and employee filters.

### Manual changes and validation

A Manager can edit a draft roster. Orbit validates the updated draft instead of assuming a manual change is valid.

The validator checks for issues including:

- An employee being assigned more than once on the same date.
- An employee being assigned during a weekly off, leave, unavailable date or comp-off.
- An employee not being eligible for the assigned bundle or its processes.
- An assignment outside the selected month.
- An assignment to a process that is closed on that date.
- A process not receiving its required number of eligible employees.

Hard validation findings prevent publication. The Manager must review and resolve them before publishing.

### Handling an availability change

Orbit includes a change-impact preview for an employee becoming unavailable on a working date.

The preview identifies affected assignments, recalculates validation findings and lists possible replacement employees who are eligible and available. Recommendations are ranked using factors such as eligibility, current workload and pod affinity. The preview does not silently change the roster: the Manager decides whether to apply a replacement.

After a replacement is applied, the draft is validated again. If no suitable replacement is available, Orbit reports the coverage gap rather than assigning an employee who is not eligible.

### Additional features

- Four scheduling strategy variants for comparing different policy weightings.
- Monthly workload fairness metrics.
- Coverage risk classification.
- CSV roster export.
- Supabase email/password authentication.
- Cloud workspace persistence with revision-checked saves.
- Database-side publication checks and audit event recording.

## 4. How roster generation works

Orbit uses a month-wide **min-cost maximum-flow** scheduling approach.

In simple terms, the scheduler first tries to fill as many required staffing positions as possible. When more than one valid assignment is possible, it uses costs to choose a solution that better follows the configured scheduling priorities.

The process is:

1. **Read the selected month.** Orbit creates all dates for the month, including months of different lengths and leap years.
2. **Calculate demand.** For each brand, process and date, it checks the operating calendar, public holidays and date-specific overrides, then reads the minimum staffing requirement.
3. **Build work bundles.** Processes one employee can handle together are grouped. For processes in a shared bundle, demand uses the highest active process requirement rather than counting the same shared work more than once. Work requiring separate employees is represented by separate bundles.
4. **Find eligible and available employees.** The scheduler excludes inactive employees, employees who are not eligible for every process in a bundle, and employees unavailable because of a weekly off, leave, unavailability or comp-off.
5. **Build the scheduling network.** Staffing slots are matched to employees across dates. Each employee/date combination has a capacity of one, preventing one employee from receiving two full-shift assignments on the same day.
6. **Solve the month together.** The min-cost maximum-flow solver maximizes the number of filled staffing slots. Among solutions with the same coverage, costs represent configured priorities such as eligibility tier, pod affinity, employee preference and monthly workload balancing.
7. **Validate independently.** A separate validator checks the assignments and recalculates demand rather than simply trusting the generator's result.
8. **Report remaining gaps.** If the available eligible employees cannot fill all required slots, Orbit reports the affected dates and processes with insufficient coverage.

The four strategy variants use different cost weights. Each result is optimal for its own encoded cost model. Comparing them helps a Manager understand trade-offs; it does not mean one strategy is universally best for every business preference.

**Where the logic runs:** roster generation and interactive validation currently run in the browser. PostgreSQL independently checks assignment integrity and recalculates calendar-based staffing coverage when a roster is published. Roster generation itself is not currently performed on the server.

## 5. Technology and architecture

| Area | Technology / approach |
|---|---|
| Frontend | HTML, CSS and JavaScript ES modules |
| Build tool | Vite |
| Authentication | Supabase Auth (email and password) |
| Database | Supabase PostgreSQL |
| Active workspace persistence | JSONB snapshot in `workspace_state` |
| Database access control | Supabase Row Level Security (RLS) |
| Scheduling | Browser-side min-cost maximum-flow |
| Testing | Node.js built-in test runner |
| Hosting | Vercel |

### Data model

The scheduling model separates the following concepts:

- **Employees:** people who can be assigned to work.
- **Pods:** operational groups to which employees belong.
- **Brands:** client accounts with operational requirements.
- **Processes:** work types such as Customer Support, ACC, NDR, retention and other operations.
- **Work bundles:** processes one employee can perform together during the same shift.
- **Eligibility:** the bundles and processes an employee can handle, including primary or relief capability.
- **Calendars and requirements:** operating dates and minimum staffing for each process.
- **Absences:** weekly offs, leave, unavailable dates and comp-offs.
- **Assignments:** the employee, date and work bundle placed in the roster.

The active browser application currently saves the Manager workspace as one JSONB snapshot in `workspace_state`. The database also contains a normalized relational schema foundation for operational records, but the browser application has **not yet been switched** to use those normalized tables as its active persistence layer.

### Authentication, saving and publication

A Manager signs in through Supabase Auth, and the application checks the corresponding Manager profile. Row Level Security restricts access to the active workspace snapshot to Manager accounts.

Workspace saves use a revision number. If an older browser session tries to save over a newer revision, the database rejects the stale write rather than silently overwriting the newer workspace. Concurrent edits are not automatically merged; the user must reload the latest workspace and reapply their change if necessary.

Publishing uses a separate Manager-only PostgreSQL function. It checks assignment integrity and calls the database-side coverage validator added in migration 007. The validator recalculates process operating dates, holidays, date-specific overrides, shared-bundle demand and required staffing. The publication update and audit event are handled in the same database transaction.

The normalized schema and pod-scoped role policies are foundations for a future data-layer change. The current browser interface is Manager-only. Pod Lead and Viewer workflows are not enabled in the application.

## 6. AI-assisted development

I used AI coding assistants, including ChatGPT and Claude, during development. I used them to help explore implementation options, generate and refine code, understand errors, debug issues, review parts of the implementation and improve technical documentation.

I did not treat generated output as automatically correct. I reviewed and integrated changes into the project, ran the application and tests, checked database behaviour and deployment results, and made the final decisions about what to keep. The scheduling approach is deterministic and constraint-based; the live roster generator does not depend on an AI model or an external AI API.

I have included this because the assessment explicitly permits AI-assisted development tools and is interested in how candidates use modern tools while understanding and explaining their solution.

## 7. Setup and running locally

### Requirements

- Node.js 20.19+ or 22.12+.
- A Supabase project.
- A Supabase Auth user with a matching Manager profile in `public.profiles`.

### Get the source code

```bash
git clone https://github.com/Abhiwagh419/Orbit.git
cd Orbit
npm ci
```

### Database setup

For a completely new Supabase project:

1. Run `supabase/schema.sql`.
2. Apply migrations `001_workspace_state.sql` through `007_server_side_coverage_validation.sql` in numerical order.
3. Create the Supabase Auth user and its matching Manager profile.

For an existing Orbit database, do not run the base schema or migrations that are already installed. Apply only missing migrations, in order. The production project used for this deployment has migrations 001–007 installed.

See [`docs/SUPABASE-SETUP.md`](docs/SUPABASE-SETUP.md) for the detailed database setup instructions. Do not rerun production migrations.

### Environment variables

Copy `.env.example` to `.env.local` and add your own Supabase project values:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY
```

The repository includes `.env.example` as a template. Use a Supabase publishable key or legacy anon public key. **Never put a Supabase service-role key or secret key in frontend code, `.env.local`, Vercel frontend variables or GitHub.**

### Run locally

```bash
npm run dev
```

### Run tests and build

```bash
npm test
npm run build
```

The Vite production build is written to `dist/`.

## 8. Testing and deployment

The project owner previously reported the following verification results for the source before the final authentication-loading fix:

- `npm test`: 59 tests passed, 0 failed.
- `npm run build`: Vite production build completed successfully.
- `node --check tests/security-contract.test.js`: passed.
- Migration 007 was applied to the production Supabase project.
- The production `publish_workspace_state` function was checked and confirmed to call `assert_workspace_roster_coverage`.
- The published November 2026 production workspace was checked after migration 007 and remained at revision 17, status `PUBLISHED`, with 796 assignments.

After those checks, the authentication-loading flash fix was pushed and deployed. The project owner confirmed that session restoration now works correctly in production. The 59-test and build results above refer to the source before that final UI fix; they should not be read as a fresh test run after it. Re-run the tests and build after any further source changes.

**Deployed application:** https://orbit-evaluator.vercel.app/
**Source code:** https://github.com/Abhiwagh419/Orbit

## 9. Current limitations and possible improvements

I have kept the following limitations explicit rather than presenting them as completed features:

1. The active application still uses a Manager-only JSONB workspace snapshot. The normalized relational tables are not yet the active persistence layer.
2. Roster generation and interactive validation run in the browser. The database independently checks coverage during publication, but server-side roster generation is not implemented.
3. Pod Lead and Viewer RLS foundations exist for normalized tables, but their workflows are not available in the current browser UI.
4. Weekly offs are configured as fixed weekdays. Orbit does not automatically optimize weekly-off placement.
5. Revision checks reject stale saves, but simultaneous edits are not automatically merged.
6. The sample model uses one full-shift schedule. Multiple shift patterns and shift-overlap rules are not modelled.
7. Comp-off is treated as an unavailable date; balance and accrual tracking are not included.
8. Work-bundle compatibility depends on correct Manager configuration.
9. The four scheduling strategies optimize their own encoded cost models; they do not represent every possible operational preference.

## 10. Answers to the eight assessment questions

### 1. How did you model employees, brands, processes, pods, and their relationships?

I separated the main parts of the scheduling problem so that each has a clear purpose.

An employee belongs to an operational pod. A brand contains one or more processes, and each process has its own operating calendar and minimum staffing requirement. Work bundles group processes that one employee can handle together during the same shift. Eligibility connects employees to the bundles and processes they can work on and identifies whether they are primary or relief resources.

For example, one employee may be eligible to handle Customer Support and NDR together for a brand, while another employee is assigned to a separate ACC bundle. If two people are required for a process, its bundle can require two eligible employees.

In the current application, this model is saved as a JSONB workspace snapshot. The database also contains normalized tables for a future relational implementation, but the active browser application has not yet moved to those tables.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?

The Manager selects a month. Orbit checks each date in that month and calculates which processes are operating and how many employees each needs. It then creates staffing slots for the work bundles.

The month-wide min-cost maximum-flow solver matches those slots with employees who are eligible and available. Each employee/date combination has a capacity of one, preventing the same person from being assigned to two full-shift bundles on the same day. The solver first tries to fill the maximum number of slots. It then uses costs to apply configured priorities such as eligibility tier, pod affinity, employee preference and monthly workload balancing.

After generation, a separate validator checks the roster again. It checks availability, eligibility, duplicate assignments, process calendars, dates and minimum coverage. If a required slot cannot be filled, the application reports the gap with its date, process and required-versus-assigned count.

Generation and interactive validation run in the browser. During publication, PostgreSQL independently recalculates calendar-based demand and coverage before accepting the roster.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?

For a single-resource brand, processes that one dedicated employee can perform together are grouped into one work bundle. That employee must be eligible for every process in the bundle.

For a brand with multiple employees, work that needs separate people is represented by separate bundles. For example, Customer Support can be one bundle and ACC another. If more than one employee is needed for a process, its bundle can require multiple employees.

Some processes can share one bundle when one person can handle them together. In that case, the shared bundle uses the highest active process staffing requirement rather than adding the same shared employee demand more than once. The assessment dataset demonstrates both single-resource and multi-resource cases.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

Orbit excludes that employee from assignments on the unavailable date. It then checks whether another employee is explicitly eligible for the required bundle and is available on that date.

The change-impact preview shows affected assignments, validation findings and possible replacement employees. Suggestions are ranked using eligibility, workload and pod affinity. The Manager decides whether to apply a replacement.

If no eligible and available employee can cover the work, Orbit reports a coverage gap with the required and assigned staffing. It does not silently assign an employee who lacks the required eligibility. The roster must be corrected before it can be published.

### 5. How does your system handle conflicting requirements or insufficient staffing?

Orbit treats employee availability, eligibility, one full-shift assignment per day and minimum process coverage as hard constraints. Preferences are represented as softer scheduling costs and cannot override hard rules.

The validator identifies problems such as double-booking, assignments during leave or weekly offs, ineligible assignments, work on a closed process date and insufficient staffing. A coverage finding shows the date, brand, process or bundle, required number of employees and assigned number.

If the available eligible employees cannot meet the requirement, Orbit leaves the gap visible and blocks publication while hard findings remain. The Manager can review eligibility or staffing rules, make a draft change or choose another valid plan. The application does not hide the problem just to produce a complete-looking calendar.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?

I automated the repetitive parts that can be checked using clear rules: calculating monthly demand, matching employees to staffing slots, checking availability and eligibility, measuring coverage, finding validation problems, previewing the impact of an absence and ranking possible replacements.

I left business decisions under Manager control. These include deciding which processes can be grouped into one bundle, setting minimum staffing, configuring employee eligibility and weekly offs, approving absences, making manual draft changes and publishing the final roster.

These decisions need operational knowledge. For example, the application should not assume that an employee can handle a process just because that employee has spare capacity. A Manager must configure that eligibility. This keeps the automation useful without allowing it to make unsupported business assumptions.

### 7. If the company doubled its team and brand count, what would you change about your solution?

I would first test the scheduler with a dataset containing twice as many employees, brands, processes and staffing requirements. I would measure generation time, validation time and memory use across different month lengths.

The current model separates employees, processes, bundles, eligibility and staffing demand, so it can represent a larger operation. However, the active application still saves the whole workspace as one JSONB snapshot. For a larger team with multiple managers, I would move the application to the normalized relational tables and replace the single workspace snapshot with smaller, scoped database operations.

I would also consider moving roster generation to a trusted server-side job if browser performance became a problem. I would add pagination, filtered database queries, job progress, monitoring and tests with multiple users. Pod Lead and Viewer workflows should be enabled only after the normalized data layer and role permissions are connected and tested.

### 8. If you had one additional week to work on this, what would you improve first?

My first priority would be completing the move from the JSONB workspace snapshot to the normalized relational tables. The normalized schema and role policies are already a foundation, but the active browser application still uses the snapshot. I would migrate the data carefully, test the new repository layer and prepare a rollback plan.

After that, I would move scheduling and full validation to a trusted server-side service and test the system with separate Manager, Pod Lead and Viewer accounts. I would also test simultaneous edits with multiple browser sessions. I would do this before adding more optional features because reliable data handling and correct permissions are more important than adding extra screens or notifications.

## 11. Submission links

- **Application:** https://orbit-evaluator.vercel.app/
- **GitHub repository:** https://github.com/Abhiwagh419/Orbit
- **Demo video:** https://drive.google.com/file/d/18_sWoTdj1zlgs8BeEuxz9ABl0ubF8MMx/view?usp=drive_link
- **LinkedIn:** https://www.linkedin.com/in/abhiwagh419/
- **Approach note:** [`docs/approach-note.md`](docs/approach-note.md)

The assessment also asks for a short 2–3 sentence approach note in the submission email. The separate approach note in the repository provides more detail about the model, scheduling method, assumptions and implementation trade-offs.

## Consecutive working-day limit

Set **Max days in a row** (1–31, blank for no limit) beside the roster month. Run `supabase/migrations/008_consecutive_day_limit.sql` after 007 so publication enforces it in the database. The limit is counted within one month. When it applies, the schedule is a heuristic, not a proven optimum.

SQL test (scratch database only): `TEST_DATABASE_URL=... npm test`. Rollback: `supabase/rollback/008_consecutive_day_limit.down.sql`.

Organization roles, sign-in and migrations 009–010: see docs/DEPARTMENTS.md (it supersedes earlier manager-only statements).

Teams: see docs/TEAMS.md.

Employees: see docs/EMPLOYEES.md.
