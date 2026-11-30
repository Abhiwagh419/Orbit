# Final submission readiness checklist

## 1. Source and documentation

- [ ] README answers all eight questions in the assessment brief.
- [ ] `.env.example` contains placeholders only.
- [ ] Repository includes source, tests, SQL schema, migrations 001–007 and setup documentation.
- [ ] No `.env.local`, secrets, service-role key, `node_modules` or generated `dist` folder is committed.
- [ ] README, approach note and demo script describe the same architecture and limitations.

## 2. Build and database

- [x] Project owner reports `npm test`: 59 tests passed.
- [x] Project owner reports `npm run build`: Vite production build succeeded.
- [x] Migration 007 was applied to the production Supabase project.
- [x] Project owner verified `publish_workspace_state` calls `assert_workspace_roster_coverage`.
- [x] Published November 2026 snapshot verified at revision 17 with 796 assignments after migration verification.
- [ ] If any source/database changes are made, rerun tests/build and recheck deployment.
- [ ] Do not rerun migrations on production; apply only missing migrations to a new environment.

## 3. Production smoke test

- [ ] Sign in with the Manager account.
- [ ] Refresh while signed in; dashboard should appear without a login-form flash.
- [ ] Sign out; login screen should appear.
- [ ] Verify all five main sections load.
- [ ] Verify published November 2026 roster remains read-only and unchanged.
- [ ] Verify CSV export.
- [ ] Check browser console for uncaught errors.
- [ ] Do not test by altering or resetting the published November roster.

## 4. Demo recording

- [ ] Record against https://orbit-roster.vercel.app/.
- [ ] Use a future-month draft for any demonstration edits.
- [ ] Show workforce scale, resource patterns and process calendars.
- [ ] Generate and inspect a monthly roster.
- [ ] Show coverage and a change-impact/replacement workflow.
- [ ] Explain validation and database publication safeguards accurately.
- [ ] Keep the recording between 3 and 5 minutes.
- [ ] Do not claim server-side generation, normalized repository cutover, Pod Lead/Viewer UI or automatic weekly-off optimization.

## 5. Submission package

- [ ] Public application URL: https://orbit-roster.vercel.app/
- [ ] GitHub repository URL: https://github.com/Abhiwagh419/Orbit
- [ ] 3–5 minute demo video URL.
- [ ] LinkedIn profile URL.
- [ ] Approach note included in repository.
- [ ] README includes all eight assessment answers.
- [ ] Confirm exact primary recipient and CC addresses against the original assessment PDF/email before sending.
- [ ] Confirm submission deadline and subject line from the original email.
