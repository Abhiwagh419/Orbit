# 3–5 minute demo walkthrough — Orbit

**Live URL:** https://orbit-roster.vercel.app/

## Before recording

- Use the deployed application and confirm the Manager account can sign in.
- Keep the published November 2026 roster unchanged. It is a production record and must not be regenerated, edited or reset.
- Use a separate future month for demonstrations that create draft changes. Do not publish a demonstration draft unless you deliberately intend to create a real published record.
- Use only fictional assessment data. Do not show passwords, environment variables, Supabase secrets or personal information.
- Keep the recording between 3 and 5 minutes.

## 0:00–0:25 — Problem and scale

- Introduce Orbit as a workforce roster planning tool for operations teams.
- Show the overview: 33 employees, 20 brands and 3 pods.
- Explain that 16 brands use a single-primary-resource pattern and 4 use multi-resource staffing.
- Mention that processes can have different operating calendars and minimum staffing requirements.

## 0:25–1:15 — Generate and inspect a roster

- Select a future demonstration month, not November 2026.
- Generate the monthly roster.
- Show assignment, required-staffing and coverage-gap metrics.
- Open Monthly roster and show the weekly schedule, filters and work/off/leave states.
- Explain that the scheduler plans across the whole month and enforces one full-shift assignment per employee per day.

## 1:15–1:55 — Workforce and process configuration

- Open Team & allocation.
- Show employee-to-pod membership, eligibility and weekly-off configuration.
- Explain that brand processes have their own calendars and minimum staffing rules.
- If time permits, show an existing multi-resource brand and distinguish shared work bundles from independently staffed bundles. Avoid saving unnecessary production changes.

## 1:55–2:45 — Coverage and change impact

- Open Coverage and show required staff-days, covered staff-days and uncovered process-days.
- Open Changes & validation.
- Demonstrate an absence/availability change only in the future-month draft.
- Show the impact preview, affected assignment count, validation findings and replacement recommendations.
- If no feasible replacement exists, explain that Orbit reports the gap and requires Manager intervention rather than assigning an ineligible employee.

## 2:45–3:30 — Validation and publication safeguards

- Explain that manual draft changes are revalidated.
- Show a validation finding or a controlled test gap if one is already present in the draft.
- Explain that hard findings block publication.
- Describe the database publication boundary accurately: PostgreSQL checks assignment integrity and independently recomputes calendar-derived coverage before accepting publication.
- Do not claim that roster generation runs on the server; it currently runs in the browser.

## 3:30–4:00 — Persistence and technical close

- Show the saved-state indicator.
- Refresh the page and show that the authenticated Manager session is restored.
- Briefly explain revision-checked snapshot writes and the publication audit event.
- Close with the architecture boundary: the current app uses a Manager-protected JSONB workspace snapshot; normalized relational tables and pod-role policies are foundations, not yet the active browser repository.

## Recording discipline

- Do not regenerate or edit the published November 2026 roster.
- Do not clear/reset the production workspace after recording.
- Do not present fictional sample data as real company workforce data.
- Do not claim Pod Lead/Viewer UI, server-side generation, automatic weekly-off optimization, or normalized entity persistence.
