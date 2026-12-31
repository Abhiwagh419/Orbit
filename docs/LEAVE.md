# Leave balances (migration 023, apply after 022)

Balances are the sum of `leave_ledger` entries, which cannot be edited or deleted. A leave type is balance-checked once it has a policy. Approval deducts calendar days (weekends and holidays included) in the same transaction and fails if the balance is too low, unless the active policy allows negatives. Cancelling approved leave posts a reversal. Leave approved before 023 was never deducted; account for it in opening balances.

Accrual is run by HR or an Org Admin from the Leave page and is safe to repeat. It credits each whole period at its start to employees active on that date, with no proration. A capped period is recorded as zero so it is not granted later. No scheduler is configured.

## 024 corrections

Leave types are TRACKED (default, including existing ones), UNTRACKED or DISABLED. Policies are editable, with optional proration by calendar days from the joining or start date. Approved leave without a deduction is reconciled once, by HR or an Org Admin, as deducted or already in the opening balance; reconciliation is irreversible. Moving a start date earlier grants earlier periods on the next run. Deductions still count calendar days.

## 025 deduction calendars

Each policy deducts calendar days, working days (chosen weekdays) or scheduled workdays (published roster, matched by mapping or employee ID). Holidays are excluded only if the policy says so. Without a published roster for every month requested, approval is blocked or uses the working-day fallback. Existing policies stay on calendar days. A zero-day request records a zero deduction. Later roster or holiday changes do not alter posted entries. No per-employee working calendars or team holidays.

## 026 policy selection

A deduction uses only an active policy whose dates cover the whole request; otherwise approval is blocked, including for reconciliation with "Deduct now". Holidays are visible to every organization member. Migrations 023–025 are not safe to re-run; 026 is.

## 028 approval steps

Org Admins set ordered approval steps per leave type. Requests copy the configured steps when created. Rejection requires a reason. An Org Admin may act on the current step where eligible, and decisions are recorded. The same person may decide more than one step if eligible. There is no delegation or notification workflow.

## 029 carry-forward and expiry

Leave years follow the calendar year. Carry-forward rules are recorded per leave type and year in `leave_year_rules`, rather than being taken from policies.

Closing a year carries forward the lower of the year-end balance and the configured cap. Unlimited carry-forward is available when no cap is configured. A reversal counts in the year of the leave it cancels.

Closing is skipped, with a recorded reason, when rules are missing, pending requests exist, expiry remains unprocessed, a later year is already closed, or later entries would cause the balance to fall below zero under the cap.

When expiry months are configured, unused carried-forward days expire when HR runs the expiry operation. Leave and negative adjustments dated within the relevant window use carried-forward days first. Employees with a relevant pending request wait for processing.

Run accrual before closing a year. Later backdated accrual is not re-capped. Cancelling leave after its carried days would have expired returns those days through the reversal ledger entry.

A closed year rejects approvals, cancellations and backdated adjustments. Late accrual is posted as zero. Migration 029 rollback refuses when carry-forward records exist; preserve the ledger history rather than deleting those records to force a rollback.

## 030 locking and concurrency

Request inserts and updates, and ledger inserts, take transaction-level locks for the relevant employee and leave type. Year-end operations, expiry and rule changes take an organization-level lock before the employee/type locks.

Bulk operations acquire employee/type locks in a consistent order. Only PostgreSQL READ COMMITTED isolation is accepted by the relevant operations. Hash collisions can cause additional waiting but do not compromise correctness.

A multi-row write spanning several employees in a different lock order can still deadlock. PostgreSQL aborts one transaction in that situation. The application retry wrapper handles deadlock and serialization errors in the leave and ledger paths; external callers are responsible for retrying transactions that they initiate.

Intermediate approval stages do not change balances and do not acquire the leave-balance lock.

## 031 reconciliation duplicate protection

Leave reconciliation checks whether a deduction for the request already exists before inserting another `LEAVE_DEDUCTION` ledger entry.

If the request has already been reconciled, the operation raises SQLSTATE `23505` with the `LEAVE_ALREADY_RECONCILED` error. This prevents a duplicate reconciliation from attempting another deduction and ensures the duplicate condition is reported consistently, even when the balance guard would otherwise reject the second insert.

Migration 031 replaces the reconciliation function introduced by migration 024. Its rollback restores the migration 024 implementation. Apply migrations in order and roll them back in reverse order.

## Verification and limitations

The Phase 13 automated verification was run against PostgreSQL 17.12 on a disposable database server.

- PostgreSQL release gate: 36 checks passed, 0 failed.
- Upgrade-from-024 verification: passed.
- Concurrency and race-condition checks: passed.
- Node test suite: 107 tests, 105 passed, 0 failed, 2 skipped.
- Production build: passed.

Browser workflows, real Supabase Auth integration and production deployment have not been verified. The two skipped Node tests require their configured database test URLs. The automated PostgreSQL release gate is a separate successful verification run.

No scheduler is configured for accrual or expiry. HR must run the relevant operations through the application. Production migration should be preceded by a database backup.

Migrations 029, 030 and 031 must be applied in order. Rollbacks must be performed in reverse order: 031, 030, then 029. Migration 029 may refuse rollback once carry-forward records exist.