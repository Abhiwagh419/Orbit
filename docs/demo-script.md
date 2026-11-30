# 3–5 minute demo walkthrough

## 0:00–0:30 — Context
- Sign in using the Manager account. From the clean workspace, explicitly load the assessment demo dataset, then point out the 33 rostered employees, 20 brands and 3 pods.
- Explain that 16 brands use a single-resource model and 4 use multi-resource staffing.
- Mention that each process has its own calendar and minimum staffing rule.

## 0:30–1:30 — Generate and inspect
- Select the month in the top-right month picker.
- Click **Generate roster**.
- Show the overview metrics and coverage health.
- Open **Monthly roster**. Filter by pod, brand, process and employee.
- Explain the work/off/leave states and that a person can only hold one full-shift bundle per date.

## 1:30–2:30 — Workforce and configuration
- Open Team & allocation. Show the employee directory and existing eligibility.
- Demonstrate editing an employee weekly off, adding a sample employee, or creating a brand process.
- Explain that workspace changes are persisted to the authenticated cloud workspace and that eligibility must be configured before a new resource can cover work.

## 2:30–3:15 — Multi-resource coverage
- Open **Coverage**.
- Select a multi-resource brand such as Sunday Supply, Luma Wellness, Northstar Gear or Bare & Better.
- Explain that two people share one process bundle while a third employee covers a separate process bundle.
- Explain why shared bundle demand uses MAX, while independent bundles require separate employees.

## 3:15–4:00 — Change impact
- Open **Changes & validation** and record an approved leave for an employee on a working date.
- Show the non-mutating impact preview: affected assignment count, new validation findings and ranked replacement candidates.
- Apply a recommended replacement and show that the complete draft is revalidated. If no eligible replacement exists, show the hard coverage gap and explain that Manager intervention is required.
- Alternatively, remove a work cell in a draft roster to intentionally create a coverage gap; show that the validator blocks publication.

## 4:00–4:35 — Manager resolution and publication
- Add a manual assignment in an empty cell using an eligible available employee and the matching bundle.
- Show that the roster is revalidated immediately.
- If all hard findings are cleared, publish the roster. Show the read-only published state.
- Export the roster as CSV.

## 4:35–4:50 — Technical close
- Explain the month-wide min-cost maximum-flow approach and independent demand recomputation in the validator.
- Be transparent: Supabase Auth and a Manager-protected JSONB workspace snapshot are implemented, while scheduling and validation still execute in the browser. This is not yet a normalized multi-tenant production architecture.

## 4:50–5:00 — Persistence and controls
- Refresh the page and show that the Manager session is restored.
- Show the cloud-save status after a change. Explain that revision-checked writes reject stale saves from another session rather than silently overwriting newer data.
- Sign out and show that the workspace is no longer accessible until a Manager signs in again.
- Be transparent that scheduling and validation execute in the browser and that the current persistence layer stores a JSONB workspace snapshot; do not claim server-side scheduling or normalized entity writes.
- For the final evaluation workspace, use the top-right reset control to clear the fictional dataset; the Manager can reload the assessment demo later if needed.
