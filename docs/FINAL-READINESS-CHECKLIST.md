# Final submission readiness checklist

## Code and database

- [ ] For a new Supabase project, apply `schema.sql` followed by migrations 001–006 in order. For an existing project, apply only migrations that are not already installed.
- [ ] Confirm `workspace_state.revision` exists and `save_workspace_state(jsonb,bigint)` is present.
- [ ] Confirm `.env.local` contains only the Supabase project URL and publishable/anon key; never use a service-role/secret key in the browser.
- [ ] Run `npm ci`, `npm test`, `npm run build` and `npm run dev` using Node.js 20.19+ or 22.12+. The production build must be verified locally before deployment.
- [ ] Confirm all automated tests pass (current source suite: 57 tests) and the production build creates `dist/`.
- [ ] Test Manager login, invalid password, refresh/session restore and logout.
- [ ] Test employee/brand/process changes, roster generation, date-specific demand exceptions, manual assignment validation, absence impact and replacement.
- [ ] Open the same workspace in two browser sessions. Save a change in session A, then attempt a change in stale session B. Session B must show a conflict and must not overwrite A. Reload B and verify it hydrates A's latest data.
- [ ] Verify a non-Manager authenticated profile cannot read `workspace_state` or operational tables.
- [ ] Verify the browser console has no uncaught exceptions.

## Demo recording

- [ ] Load the fictional assessment dataset explicitly; identify it as fictional.
- [ ] Show 33 employees, 20 brands, 3 pods and the 16/4 primary resource pattern.
- [ ] Generate a month and show different brand/process calendars.
- [ ] Show a date-specific process exception and its coverage effect.
- [ ] Record an employee absence, show impact findings and replacement recommendations.
- [ ] Apply a feasible replacement or explain why no replacement exists; show revalidation.
- [ ] Show publication blocked by a hard issue, then demonstrate a valid publish if the dataset is valid.
- [ ] Show CSV export and cloud persistence.
- [ ] Keep the walkthrough within 3–5 minutes and avoid claiming server-side scheduling or normalized persistence.

## Clean evaluation workspace

- [ ] Record the demo first.
- [ ] Use the Manager reset control to clear fictional records from the cloud workspace.
- [ ] Refresh and sign in again to confirm the clean workspace persisted.
- [ ] Keep the opt-in demo loader available in the deployed code so evaluators can load the fictional dataset when they want to test it.
- [ ] Verify GitHub contains source, README, approach note, `.env.example`, migrations and tests—but no `.env.local`, secrets, `node_modules` or `dist`.
- [ ] Deploy from the verified GitHub commit and repeat login, clean-workspace and demo-loader checks on the public URL.

## Submission materials

- [ ] Public application URL.
- [ ] GitHub repository URL.
- [ ] 3–5 minute demo video URL.
- [ ] LinkedIn profile URL (accessible).
- [ ] 2–3 sentence approach summary.
- [ ] Confirm the recipient email addresses and CC address from the assessment document before sending.
