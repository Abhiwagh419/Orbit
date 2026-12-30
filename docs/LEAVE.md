# Leave balances (migration 023, apply after 022)

Balances are the sum of `leave_ledger` entries, which cannot be edited or deleted. A leave type is balance-checked once it has a policy. Approval deducts calendar days (weekends and holidays included) in the same transaction and fails if the balance is too low, unless the active policy allows negatives. Cancelling approved leave posts a reversal. Leave approved before 023 was never deducted; account for it in opening balances.

Accrual is run by HR or an Org Admin from the Leave page and is safe to repeat. It credits each whole period at its start to employees active on that date, with no proration. A capped period is recorded as zero so it is not granted later. No scheduler is configured.

Not implemented: carry-forward, expiry, partial days, approval levels, leave notifications. Not run against PostgreSQL or a browser.

## 024 corrections
Leave types are TRACKED (default, including existing ones), UNTRACKED or DISABLED. Policies are editable, with optional proration by calendar days from the joining or start date. Approved leave without a deduction is reconciled once, by HR or an Org Admin, as deducted or already in the opening balance; reconciliation is irreversible. Moving a start date earlier grants earlier periods on the next run. Deductions still count calendar days.

## 025 deduction calendars
Each policy deducts calendar days, working days (chosen weekdays) or scheduled workdays (published roster, matched by mapping or employee ID). Holidays are excluded only if the policy says so. Without a published roster for every month requested, approval is blocked or uses the working-day fallback. Existing policies stay on calendar days. A zero-day request records a zero deduction. Later roster or holiday changes do not alter posted entries. No per-employee working calendars or team holidays.

## 026 policy selection
A deduction uses only an active policy whose dates cover the whole request; otherwise approval is blocked, including for reconciliation with "Deduct now". Holidays are visible to every organization member. Migrations 023–025 are not safe to re-run; 026 is.

## 028 approval steps
Org Admins set ordered steps per leave type. Requests copy them when created; rejection needs a reason; an Org Admin may act on the current step (recorded). The same person may decide more than one step if eligible. No delegation or notifications. Apply before using this code. SQL not tested.
