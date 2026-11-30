# 3–5 minute demo walkthrough

## 0:00–0:30 — Context
- Open the app and point out the 33 rostered employees, 20 brands and 3 pods.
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
- Explain that new records are demo-local and that eligibility must be configured before a new resource can cover work.

## 2:30–3:15 — Multi-resource coverage
- Open **Coverage**.
- Select a multi-resource brand such as Sunday Supply, Luma Wellness, Northstar Gear or Bare & Better.
- Explain that two people share one process bundle while a third employee covers a separate process bundle.
- Explain why shared bundle demand uses MAX, while independent bundles require separate employees.

## 3:15–4:00 — Change impact
- Open **Changes & validation** and record an approved leave for an employee on a working date.
- Regenerate the roster. The generator excludes the absent employee and attempts to allocate an eligible relief resource.
- If a coverage gap remains, open **Coverage** and point to the affected date/process.
- Alternatively, remove a work cell in a draft roster to intentionally create a coverage gap; show that the validator blocks publication.

## 4:00–4:40 — Manager resolution and publication
- Add a manual assignment in an empty cell using an eligible available employee and the matching bundle.
- Show that the roster is revalidated immediately.
- If all hard findings are cleared, publish the roster. Show the read-only published state.
- Export the roster as CSV.

## 4:40–5:00 — Technical close
- Explain the daily bipartite matching approach and independent demand recomputation in the validator.
- Be transparent: this assessment MVP uses browser-local persistence. A secured shared PostgreSQL/Supabase backend and authentication are the next production step.
