# Datastraw assessment traceability

This matrix maps the supplied Smart Roster assessment brief to the current Orbit implementation. It distinguishes implemented behaviour from limitations; do not claim an unimplemented item in the demo.

| Assessment requirement | Orbit implementation | Status / qualification |
|---|---|---|
| At least 30 employees, multiple brands and pods | Assessment dataset: 33 fictional employees, 20 brands, 3 pods and 3 pod leads | Implemented; dataset is fictional |
| Approximately 80% single-resource brands | 16 of 20 brands use a single-primary-resource pattern; 4 use multi-resource patterns | Implemented in assessment data |
| Multiple processes per brand | Customer Support, ACC, NDR, retention and backend operations process types | Implemented |
| Multiple employees on one process and separate processes | Multi-resource brands use shared and separate bundles | Implemented through explicit bundle configuration |
| Employees across multiple brands/processes | Explicit primary and relief eligibility | Implemented; skills are not inferred |
| Pod leads | Pod lead data and pod-scoped RLS foundations | No Pod Lead login/workflow in current UI |
| Different brand/process calendars | 365-day, Sundays-off, public-holidays-off and combined calendars | Implemented per process |
| Date-specific minimum staffing | Date-specific process operating/minimum-staffing overrides | Implemented |
| Weekly offs, leave, comp-off and availability | Fixed employee weekday off plus dated LEAVE, UNAVAILABLE and COMP_OFF | Implemented; no automatic weekly-off optimization |
| Monthly roster generation | Month-wide min-cost maximum-flow | Implemented in browser for encoded objective |
| Company, pod, brand, process and employee views | Overview and roster filters/views | Implemented |
| Detect unavailable/overlapping/ineligible assignments | Independent validator | Implemented for the single full-shift model |
| Explain insufficient staffing | Dated process-level required-versus-assigned findings | Implemented; not a proof of infeasibility under unmodelled rules |
| Manual changes and revalidation | Manual draft assignment changes and full revalidation | Implemented |
| Demonstrate change impact | Non-mutating absence impact preview and ranked feasible replacements | Implemented; Manager chooses whether to apply |
| Backup resource recommendations | Feasibility filtering and ranking | Implemented for same-day candidates |
| Fair distribution of weekly offs | Fixed weekly-off configuration and monthly workload diagnostics | Partial; weekly-off placement is not optimized |
| Alternative roster comparison | Four strategy variants | Implemented; each is optimal for its own encoded cost model |
| Pod-lead approval workflow | Not present in current UI | Not implemented |
| Notifications | No notification service | Not implemented |
| CSV export | Browser CSV export | Implemented |
| AI explanations | Deterministic validation findings | Not implemented; AI is not used to enforce constraints |
| Public deployment | Vercel | Owner reports live at https://orbit-roster.vercel.app/ |
| GitHub repository | Source repository | https://github.com/Abhiwagh419/Orbit |
| Demo video and LinkedIn | Script exists; recording/profile link remain applicant deliverables | Pending applicant action |

## Architecture boundary

The current browser application is a single Manager workspace. Supabase Auth verifies the Manager profile; the active workspace is persisted as a revision-checked JSONB snapshot. Migration 007 adds database-side recomputation of process calendars, date overrides, shared-bundle demand and per-process coverage during publication. The browser still performs roster generation and interactive validation.

Normalized relational tables and pod-scoped RLS policies are foundations for a future repository cutover. Pod Lead and Viewer workflows are not enabled in the browser UI. This is an assessment implementation with disclosed boundaries, not a claim of a fully normalized multi-tenant workforce platform.
