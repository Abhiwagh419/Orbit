# Datastraw assessment traceability

This matrix maps the supplied assessment PDF to the current implementation. It distinguishes implemented behaviour from assumptions and unimplemented requirements; do not claim an unimplemented item in the demo.

| Assessment requirement | Orbit implementation | Status / qualification |
|---|---|---|
| At least 30 employees, multiple brands and pods | Explicit demo dataset: 33 employees, 20 brands, 3 pods and 3 pod leads | Implemented; demo data is opt-in and new workspaces start empty |
| Approximately 80% single-resource brands | 16 of 20 brands have one primary staffing bundle; 4 have multi-resource bundles | Implemented as the primary resource model; cross-trained relief resources are pooled |
| Multiple processes per brand | CS, ACC, NDR, retention and backend operations catalogue | Implemented |
| Multiple employees on one process and separate processes | Four multi-resource brands include shared and separate bundles | Implemented |
| Employees across multiple brands/processes | Cross-trained relief eligibility is represented explicitly | Implemented |
| Pod leads | Each demo pod has a named lead; migration 006 adds pod-scoped RLS foundations | Separate pod-lead login is not enabled in the browser app because the app still uses one Manager-only JSONB workspace |
| Different brand/process operating calendars | Per-process calendar values support 365, no Sundays, no public holidays, and no Sundays/public holidays | Implemented |
| Date-specific minimum staffing | Coverage view supports a one-date process exception for operating status and/or minimum staff | Implemented in this package; exception is scoped to its bundle/process |
| Weekly offs, leave, comp-off and availability | Employee weekday off plus dated LEAVE, UNAVAILABLE and COMP_OFF records | Implemented; weekly off is fixed by weekday, not automatically optimized |
| Employee preferences | No preference model or preference scoring | Not implemented; mandatory constraints take precedence |
| Monthly roster generation | Select month; month-wide min-cost maximum-flow; handles month lengths and leap years | Implemented for encoded coverage/fairness/eligibility objective; weekly-off weekdays remain configured inputs |
| Company, pod, brand, process and employee views | Monthly roster filters and operational views | Implemented |
| Detect unavailable/overlapping/ineligible assignments | Independent validator checks eligibility, availability, duplicate employee/date assignments and coverage | Implemented for the single full-shift model; multiple shift compatibility is not modelled |
| Explain insufficient staffing | Dated hard coverage findings with actual vs required staffing | Implemented; matching failure is not claimed as a mathematical proof of global infeasibility |
| Manual changes and revalidation | Add/remove assignment, change employee availability, change allocation and process rules; revalidate draft | Implemented |
| Demonstrate impact of a change | Non-mutating absence impact preview and ranked feasible replacement suggestions | Implemented; replacements are same-day and Manager-selected |
| Backup resource recommendations | Feasibility filters and ranking by eligibility tier, workload and pod affinity | Implemented |
| Fair distribution of weekly offs | Per-employee weekly-off configuration and monthly assignment fairness diagnostics | Partially implemented; no automatic weekly-off optimization |
| Alternative roster comparison | Four scheduling strategies can generate and compare candidate plans | Implemented; each strategy is optimal only for its encoded cost model |
| Pod-lead approval workflow | No pod-lead role workflow | Not implemented |
| Notifications | No notification service | Not implemented |
| CSV export | Browser CSV export | Implemented; Excel/Sheets export not implemented |
| AI explanations | No AI-generated explanations | Not implemented; deterministic findings are used to preserve explainability |
| Public deployment | Vercel/Netlify configuration included | Requires deployment and live verification by repository owner |
| GitHub repository | Source package and setup documentation included | Requires final push by repository owner |
| Demo video and LinkedIn | Demo script included | Recording and profile link must be supplied by applicant |

## Important architecture boundary

The current application is a single shared Manager workspace. Supabase Auth verifies the Manager profile; the workspace snapshot is persisted as JSONB. Migration 003 introduces revision-checked RPC writes so stale browser sessions cannot silently overwrite newer snapshots. Scheduling and validation still run in the browser. There is no automatic merge for concurrent edits or normalized operational-table persistence. A Manager-only database publication RPC checks key assignment conflicts and records an append-only publication event, but full calendar-demand validation remains in the browser.

This is a deliberate, disclosed assessment implementation—not a claim of a fully hardened multi-tenant workforce platform.
