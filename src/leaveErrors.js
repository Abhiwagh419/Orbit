const CODES = {
  'deadlock detected': 'The system was busy and nothing was saved. Try again.',
  YEAR_CLOSED: 'That leave year is closed. Ask HR to post an adjustment dated after it.',
  NOT_CURRENT_APPROVER: 'This request is waiting for a different approver.',
  REASON_REQUIRED: 'Enter a reason to reject.',
  APPROVAL_STAGES_PENDING: 'This request still has approval steps to complete.',
  NO_APPLICABLE_POLICY: 'No active policy covers the whole leave period. Activate or adjust a policy, then try again.',
  ROSTER_NOT_PUBLISHED: 'The roster is not published for all of these dates. Publish it, or set a working-day fallback in the policy.',
  EMPLOYEE_NOT_ON_ROSTER: 'This employee is not matched to exactly one roster employee. Ask an administrator to check Identity mapping.',
  INSUFFICIENT_BALANCE: 'Not enough leave balance.',
  LEAVE_TYPE_DISABLED: 'This leave type is closed to new requests.',
  SELF_APPROVAL: 'You cannot decide your own leave request.',
  LEAVE_ACTION_NOT_ALLOWED: 'You are not allowed to make that change to this request.',
  NOT_ALLOWED: 'You do not have permission to do that.',
  FREQUENCY_CHANGE_OVERLAPS_ACCRUALS: 'Set the start date after the periods already accrued before changing the frequency.'
};
const DUPLICATES = {
  one_active_policy: 'This leave type already has an active policy. Deactivate that one first.',
  one_opening: 'This employee already has an opening balance for this leave type.',
  one_per_request: 'This request has already been reconciled.',
  one_holiday: 'A holiday already exists on that date for that department.'
};

export function leaveError(error) {
  if (CODES[error.message]) return CODES[error.message];
  if (error.code === '23P01') return 'These dates overlap another request.';
  if (error.code === '23505') return Object.entries(DUPLICATES).find(([name]) => error.message?.includes(name))?.[1] ?? 'That entry already exists.';
  if (error.code === '42501') return CODES.NOT_ALLOWED;
  console.error(error);
  return 'Something went wrong. Refresh to check what was saved, or contact your administrator.';
}
