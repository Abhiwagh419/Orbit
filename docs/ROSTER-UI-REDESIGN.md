# Roster UI redesign

## Why the roster changed

The previous monthly matrix rendered every day of the month in a narrow column. With a workforce of 30+ people this created a dense table that was difficult to scan and operate.

## New interaction model

- **Weekly schedule (default):** displays one calendar week at a time, with seven day columns, larger assignment controls, employee/pod identity, and previous/next week navigation. Weeks start on Monday; the first and last week may be partial when they cross month boundaries.
- **Monthly overview:** displays a calendar-aligned daily coverage summary. Each date shows coverage percentage, covered/required staff-days, and a gap indicator. Selecting a date opens the corresponding week in the weekly schedule.
- **Employee schedule detail:** selecting an employee opens an inline detail panel with their month assignments, brand/process information, assignment source, and weekly-off setting.
- **Existing controls preserved:** pod, brand, process, and employee filters; assignment add/remove actions; CSV export; validation; and publish controls remain available.

## Data and scheduling behaviour

This is a presentation-layer redesign. It does not change the scheduling algorithm, roster data structure, validation rules, Supabase schema, authentication, or persistence workflow. Weekly and monthly views are derived from the same roster state.

## Verification

Run:

```bash
npm test
npm run build
```

The UI contract tests verify the weekly-first default, monthly view, employee detail controls, week navigation, and responsive styling. Browser-level visual testing is still required at desktop and mobile widths before deployment.
