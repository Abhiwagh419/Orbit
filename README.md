# Orbit — Smart Roster Management System

**Live application:** https://orbit-roster.vercel.app/  
**GitHub repository:** https://github.com/Abhiwagh419/Orbit  
**Project:** Datastraw Tech Internship Assessment

## 1. About the project

Orbit is a browser-based application for planning and managing monthly employee rosters across multiple brands, processes and operational pods.

The main problem I wanted to solve was not just displaying employees on a calendar. It was making sure that every brand and process has the required people on every working day, while also respecting employee availability, weekly offs, leaves, comp-offs and eligibility.

For example, if a brand needs two people for Customer Support on a particular day, Orbit checks whether two eligible employees are actually available. If only one person can be assigned, it reports the shortage instead of treating the roster as complete.

The application allows a Manager to configure the workforce and operating rules, generate a monthly roster, review coverage, make changes, validate the result and publish a roster.

## 2. Sample data and assumptions

The assessment asks for a realistic sample dataset of at least 30 employees. Orbit includes an optional fictional assessment dataset with:

| Item | Sample data |
|---|---:|
| Employees | 33 |
| Brands | 20 |
| Operational pods | 3 |
| Process types | 5 |
| Single-primary-resource brands | 16 of 20 |
| Multi-resource brands | 4 of 20 |

The 16/20 split represents the assessment's approximate 80% single-resource requirement. The other four brands demonstrate cases where two or more employees cover separate or shared process work.

The sample names, brands, holidays and staffing rules are fictional. A new workspace starts empty; a Manager can load the assessment dataset when it is needed for demonstration.

### Assumptions used in this version

- All sample employees use one General shift from 10:00 AM to 7:00 PM IST.
- A work bundle groups processes that one employee can handle at the same time during that shift.
- Processes that need separate employees are placed in separate bundles.
- Weekly off is configured as a fixed weekday for each employee. Orbit does not automatically choose the best weekly-off day.
- Primary and relief eligibility are configured explicitly. Orbit does not guess an employee's skills.
- A comp-off is treated as an unavailable date. Comp-off balance or accrual tracking is not included.
- The sample dataset is for demonstrating the system and is not real employee or client data.

## 3. Main features

### Team, brand and process management

- Maintain employee, pod, brand and process information.
- Configure which employees are eligible for each work bundle.
- Represent primary and relief resources.
- Add or update workforce and allocation information through the application rather than changing source code.
- View team and allocation information by pod, brand and employee.

### Different operating calendars

Each process can have its own operating calendar. The current model supports:

- Operating every day, including Sundays and public holidays.
- Operating every day except public holidays.
- Sundays and public holidays off.
- Different calendars for different processes under the same brand.

The system also supports date-specific process exceptions. A Manager can change whether a process is operating on a particular date or override its minimum staffing requirement for that date.

A brand's operating calendar and an employee's weekly off are separate rules. A process can be open on a Sunday even when a particular employee has Sunday as their weekly off.

### Monthly roster generation

The Manager selects a month and generates a roster for the workforce. Orbit considers:

- Process and brand operating calendars.
- Minimum staffing requirements.
- Employee eligibility and resource allocation.
- Employee weekly offs.
- Public holidays.
- Planned leave, unavailable dates and comp-offs.
- Employees who can cover more than one brand or process.
- Employee preferences where configured.

The roster shows working assignments and non-working states. Coverage views show whether the required staffing is available for each operating process and date.

### Roster views

The application provides:

- **Overview:** workforce and roster summary.
- **Monthly roster:** weekly schedule view with filters and employee assignment details.
- **Coverage:** required staffing, assigned staffing and uncovered requirements.
- **Team & allocation:** employees, pods, brands, processes and eligibility.
- **Changes & validation:** absence impact, replacement options and validation findings.

The current roster filters help inspect schedules by pod, brand, process and employee.

### Manual changes and validation

A Manager can make changes to a draft roster. Orbit checks the updated roster again instead of assuming that a manual edit is valid.

The validator checks issues such as:

- The same employee being assigned more than once on the same date.
- An employee being assigned while on a weekly off, leave, unavailable date or comp-off.
- An employee not being eligible for the assigned bundle or its processes.
- An assignment being outside the selected month.
- A process being closed on the assigned date.
- A process not receiving its required number of eligible employees.

Hard validation findings prevent publication. The Manager must review and resolve them first.

### Handling an employee absence

Orbit includes a change-impact preview for an employee becoming unavailable on a working date.

The preview does not immediately change the roster. It identifies affected assignments, recalculates validation findings and lists possible replacement employees who are eligible and available. Recommendations are ranked using factors such as eligibility, current workload and pod affinity.

The Manager decides whether to apply a replacement. After the change, Orbit validates the draft again. If no suitable replacement exists, it reports the coverage gap instead of assigning an unqualified employee.

### Other features

- Four scheduling strategy variants for comparing different policy weightings.
- Monthly workload fairness metrics.
- Coverage risk classification.
- CSV roster export.
- Supabase email/password authentication.
- Cloud workspace persistence with revision-checked saves.
- Database-side publication checks and audit event recording.

## 4. How the scheduling works

Orbit uses a month-wide **min-cost maximum-flow** scheduling approach.

In simple terms, the scheduler first tries to fill as many required staffing positions as possible. When more than one valid assignment is possible, it uses costs to prefer a better distribution based on the configured scheduling priorities.

The process works as follows:

1. **Read the selected month.** Orbit creates the dates for the complete month, including months with different lengths and leap years.
2. **Calculate demand.** For each brand, process and date, Orbit checks the operating calendar, public holidays and any date-specific override. It then reads the minimum staffing requirement.
3. **Build work bundles.** Processes that one employee can perform together are grouped. For processes in a shared bundle, demand uses the highest active process requirement rather than adding the same shared work multiple times. Work that needs separate employees is represented by separate bundles.
4. **Find possible employees.** Orbit excludes employees who are inactive, not eligible for every process in the bundle, or unavailable on that date because of a weekly off, leave, unavailability or comp-off.
5. **Build the scheduling network.** The network represents staffing slots, employees and dates. Each employee/date combination has a capacity of one, so one employee cannot receive two full-shift assignments on the same day.
6. **Solve the month together.** The min-cost maximum-flow solver maximizes the number of filled staffing slots. Among solutions with the same coverage, costs represent configured priorities such as eligibility tier, pod affinity, employee preference and monthly workload balancing.
7. **Validate independently.** A separate validator checks the resulting assignments and recalculates demand. It does not simply trust the generator's coverage result.
8. **Show unresolved gaps.** If the available eligible employees cannot fill all required slots, Orbit reports the dates and processes with insufficient coverage.

The four strategy variants use different cost weights. Each result is optimal for its own encoded cost model. Comparing the variants helps a Manager understand the trade-offs, but it does not mean one result is the best possible roster for every business preference.

**Important implementation detail:** roster generation and the interactive validator currently run in the browser. PostgreSQL independently checks assignment integrity and recomputes calendar-based staffing coverage when a roster is published. The application does not currently generate rosters on the server.

## 5. Technology and architecture

| Part | Technology / approach |
|---|---|
| Frontend | HTML, CSS and JavaScript ES modules |
| Build tool | Vite |
| Authentication | Supabase Auth (email and password) |
| Database | Supabase PostgreSQL |
| Current workspace persistence | JSONB snapshot in `workspace_state` |
| Database access control | Supabase Row Level Security (RLS) |
| Scheduling | Browser-side min-cost maximum-flow |
| Testing | Node.js built-in test runner |
| Hosting | Vercel |

### How data is organised

At the application level, the scheduling model separates:

- **Employees:** people who can be assigned to work.
- **Pods:** operational groups that employees belong to.
- **Brands:** client accounts with their own operational requirements.
- **Processes:** work types such as Customer Support, ACC, NDR, retention and other operations.
- **Work bundles:** groups of processes that one employee can perform together during the same shift.
- **Eligibility:** the bundles and processes an employee is allowed to handle, including primary or relief capability.
- **Calendars and requirements:** operating dates and minimum staffing for each process.
- **Absences:** weekly offs, leave, unavailable dates and comp-offs.
- **Assignments:** the employee, date and work bundle placed in the roster.

The current browser application saves the complete Manager workspace as one JSONB snapshot in `workspace_state`. The database also has a normalized relational schema foundation for operational records, but the browser application has **not yet been switched** to read and write those normalized tables.

### Authentication, saving and publication

A Manager signs in through Supabase Auth. The application checks the corresponding Manager profile. Row Level Security restricts access to the active workspace snapshot to Manager accounts.

Workspace saves use a revision number. If an older browser session tries to save over a newer revision, the database rejects the stale write instead of silently replacing the newer workspace. The application does not automatically merge concurrent edits; the user must reload the latest workspace and reapply their change if needed.

Publishing uses a separate Manager-only PostgreSQL function. The publication function checks assignment integrity and calls the database-side coverage validator added in migration 007. That validator recalculates process operating dates, holidays, date-specific overrides, shared-bundle demand and required staffing. The publication update and audit event are handled in the same database transaction.

The normalized schema and pod-scoped role policies are foundations for a future data-layer change. The current browser interface remains Manager-only. Pod Lead and Viewer workflows are not enabled in the application.

## 6. Setup and running locally

### Requirements

- Node.js 20.19+ or 22.12+.
- A Supabase project.
- A Manager account with a matching row in `public.profiles`.

### Database setup

For a completely new Supabase project:

1. Run `supabase/schema.sql`.
2. Run migrations `001_workspace_state.sql` through `007_server_side_coverage_validation.sql` in numerical order.
3. Create the Auth user and its matching Manager profile.

For an existing Orbit database, do not run the base schema or migrations that are already installed. Apply only the missing migrations, in order. The production project used for this deployment has migrations 001–007 installed.

Use the SQL files in `supabase/` and the detailed instructions in [`docs/SUPABASE-SETUP.md`](docs/SUPABASE-SETUP.md). Do not run production migrations a second time.

### Frontend environment

Create `.env.local` in the project root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_PUBLIC_KEY
```

Use the Supabase publishable key or legacy anon public key. **Never put a Supabase service-role key or secret key in frontend code, `.env.local`, Vercel frontend variables or GitHub.**

### Install and run

```bash
npm ci
npm run dev
```

### Run tests and build

```bash
npm test
npm run build
```

The Vite production build is written to `dist/`.

## 7. Testing and deployment

The project owner reports the following verification results for the latest source before the authentication flash fix:

- `npm test`: 59 tests passed, 0 failed.
- `npm run build`: Vite production build completed successfully.
- `node --check tests/security-contract.test.js`: passed.
- Migration 007 was applied to the production Supabase project.
- The production `publish_workspace_state` function was checked and confirmed to call `assert_workspace_roster_coverage`.
- The published November 2026 production workspace was checked after migration 007 and remained at revision 17, status `PUBLISHED`, with 796 assignments.

The owner subsequently reports that the authentication-loading flash fix was pushed and deployed, and that session restoration now works correctly in production. The test and build counts above refer to the source before that last UI fix; rerun `npm test` and `npm run build` after any further source changes.

**Live application:** https://orbit-roster.vercel.app/  
**GitHub repository:** https://github.com/Abhiwagh419/Orbit

## 8. Current limitations and possible improvements

I have kept the following limitations clear rather than describing them as completed features:

1. The active application still uses a Manager-only JSONB workspace snapshot. The normalized relational tables are not yet the active persistence layer.
2. Roster generation and interactive validation run in the browser. The database performs independent coverage checks during publication, but server-side roster generation is not implemented.
3. Pod Lead and Viewer RLS foundations exist for normalized tables, but their workflows are not available in the current browser UI.
4. Weekly offs are configured as fixed weekdays. Orbit does not automatically optimize weekly-off placement.
5. Revision checks reject stale saves, but there is no automatic merge of simultaneous edits.
6. The sample model uses one full-shift schedule. Multiple shift patterns and shift-overlap rules are not modelled.
7. Comp-off is treated as an unavailable date; balance and accrual tracking are not included.
8. Bundle compatibility depends on correct Manager configuration.
9. The four scheduling strategies optimize their own encoded cost models; they do not represent every possible operational preference.

## 9. Answers to the eight assessment questions

### 1. How did you model employees, brands, processes, pods, and their relationships?

I separated the main parts of the scheduling problem so that each one has a clear purpose.

An employee belongs to an operational pod. A brand belongs to a pod and contains one or more processes. Each process has its own operating calendar and minimum staffing requirement. Work bundles group processes that can be handled by one employee at the same time during a shift. Eligibility connects employees to the bundles they can work on and identifies whether they are primary or relief resources.

For example, one employee may be eligible to handle Customer Support and NDR together for a brand, while another employee may be assigned to a separate ACC bundle. If two people are required for the same process, the bundle's staffing requirement can require two eligible employees.

In the current application, this complete model is saved as a JSONB workspace snapshot. The database also contains normalized tables for the future relational version, but the active browser application has not yet moved to those tables.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?

The Manager selects a month. Orbit checks every date in that month and calculates which processes are operating and how many employees each one needs. It then creates staffing slots for the work bundles.

The month-wide min-cost maximum-flow solver matches those slots with employees who are eligible and available. It gives each employee/date combination a capacity of one, which prevents assigning the same person to two full-shift bundles on the same day. The solver first tries to fill the maximum number of slots. It then uses costs to balance workload and apply configured priorities such as eligibility tier, pod affinity and employee preference.

After generation, a separate validator checks the roster again. It checks employee availability, eligibility, duplicate assignments, process calendars, dates and minimum coverage. If a required slot cannot be filled, the application reports the gap with the date, process and required-versus-assigned count.

Generation and interactive validation run in the browser. During publication, the PostgreSQL function independently recalculates calendar-based demand and coverage before accepting the roster.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?

For a single-resource brand, the processes that one dedicated employee can perform together are grouped into one work bundle. That employee must be eligible for every process in the bundle.

For a brand with multiple employees, work that needs separate people is represented by separate bundles. For example, Customer Support can be one bundle and ACC another. If more than one employee is needed for a process, the bundle can require multiple employees.

Some processes can share one bundle when one person can handle them together. In that case, the shared bundle uses the maximum active process staffing requirement, rather than adding the same shared employee demand more than once. The assessment dataset demonstrates both single-resource and multi-resource cases.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

Orbit excludes that employee from assignments on the unavailable date. It then checks whether another employee is explicitly eligible for the required bundle and is available on that date.

The change-impact preview shows which assignments are affected, what validation findings appear and which replacement employees may be suitable. The suggestions are ranked using eligibility, workload and pod affinity. The Manager chooses whether to apply a replacement.

If no eligible and available employee can cover the work, Orbit reports a coverage gap with the required and assigned staffing. It does not silently assign an employee who lacks the required eligibility. The roster must be corrected before it can be published.

### 5. How does your system handle conflicting requirements or insufficient staffing?

Orbit treats rules such as employee availability, eligibility, one full-shift assignment per day and minimum process coverage as hard constraints. Preferences are treated as softer scheduling costs and cannot override hard rules.

The validator identifies problems such as double-booking, assignments on leave or weekly offs, ineligible assignments, work on a closed process date and insufficient staffing. A coverage finding shows the date, brand, process or bundle, required number of employees and assigned number.

If the available eligible employees cannot meet the requirement, Orbit leaves the gap visible and blocks publication while hard findings remain. The Manager can change the draft, review eligibility or staffing rules, or choose another valid solution. The application does not hide the problem just to produce a complete-looking calendar.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?

I automated the repetitive parts that can be checked using clear rules: calculating monthly demand, matching employees to staffing slots, checking availability and eligibility, measuring coverage, finding validation problems, previewing the impact of an absence and ranking possible replacements.

I left business decisions under Manager control. These include deciding which processes can be grouped into one bundle, setting minimum staffing, configuring employee eligibility and weekly offs, approving absences, making manual draft changes and publishing the final roster.

These decisions depend on real operational knowledge. For example, the application should not assume that an employee can handle a process just because that employee has spare capacity. A Manager must configure that eligibility. This keeps the automated scheduling useful without allowing it to make unsupported business assumptions.

### 7. If the company doubled its team and brand count, what would you change about your solution?

I would first test the scheduler with a dataset that has twice as many employees, brands, processes and staffing requirements. I would measure generation time, validation time and memory use across different month lengths.

The current model already separates employees, processes, bundles, eligibility and staffing demand, so the scheduling rules can represent a larger operation. However, the active application still saves the whole workspace as one JSONB snapshot. For a larger team with multiple managers, I would move the application to the normalized relational tables and replace the single workspace snapshot with smaller, scoped database operations.

I would also move roster generation to a trusted server-side job if browser performance became a problem. I would add pagination and filtered database queries, job progress, stronger monitoring and tests with multiple users. Pod Lead and Viewer workflows should be enabled only after the normalized data layer and role permissions are fully connected and tested.

### 8. If you had one additional week to work on this, what would you improve first?

My first priority would be completing the move from the JSONB workspace snapshot to the normalized relational tables. The normalized schema and role policies are already a foundation, but the active browser application still uses the snapshot. I would migrate the data carefully, test the new repository, and prepare a rollback plan.

After that, I would move scheduling and full validation to a trusted server-side service and test the system with separate Manager, Pod Lead and Viewer accounts. I would also test simultaneous edits with multiple browser sessions. I would do this before adding more optional features because reliable data handling and correct permissions are more important than adding extra screens or notifications.

## 10. Submission links

- **Application:** https://orbit-roster.vercel.app/
- **GitHub:** https://github.com/Abhiwagh419/Orbit
- **Demo video:** Add the recorded 3–5 minute video link here.
- **LinkedIn:** Add your accessible LinkedIn profile URL here.
- **Approach note:** [`docs/approach-note.md`](docs/approach-note.md)
