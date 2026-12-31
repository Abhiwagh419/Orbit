import test from 'node:test';
import assert from 'node:assert/strict';
import { balances } from '../src/ledger.js';

test('balances are rebuilt from ledger entries', () => {
  const entry = (kind, amount) => ({ employee_id: 'e', leave_type_id: 't', kind, amount });
  const [row] = balances([entry('OPENING_BALANCE', '5.00'), entry('ACCRUAL', 2), entry('LEAVE_DEDUCTION', -3), entry('REVERSAL', 3), entry('ADJUSTMENT', -1)]);
  assert.equal(row.available, 6);
  assert.equal(row.LEAVE_DEDUCTION, -3);
});

test('only approved, tracked leave without a ledger entry needs reconciliation', async () => {
  const { unreconciled } = await import('../src/ledger.js');
  const request = (id, leave_type_id, status = 'APPROVED') => ({ id, leave_type_id, status });
  const found = unreconciled([request('a', 't'), request('b', 't'), request('c', 'u'), request('d', 't', 'PENDING')],
    [{ request_id: 'b' }], [{ id: 't', tracking: 'TRACKED' }, { id: 'u', tracking: 'UNTRACKED' }]);
  assert.deepEqual(found.map(r => r.id), ['a']);
});

test('policy settings that the database would reject are caught first', async () => {
  const { validatePolicy } = await import('../src/ledger.js');
  const base = { deduction: 'CALENDAR_DAYS', unscheduled_fallback: 'REJECT', work_days: null, starts_on: '2026-01-01' };
  assert.equal(validatePolicy(base), null);
  assert.match(validatePolicy({ ...base, deduction: 'WORKING_DAYS' }), /working day/);
  assert.match(validatePolicy({ ...base, unscheduled_fallback: 'WORKING_DAYS', work_days: [] }), /working day/);
  assert.equal(validatePolicy({ ...base, deduction: 'WORKING_DAYS', work_days: [1] }), null);
  assert.match(validatePolicy({ ...base, ends_on: '2025-12-31' }), /end date/);
});

test('expiry lowers the balance, alongside carry entries', async () => {
  const entry = (kind, amount) => ({ employee_id: 'e', leave_type_id: 't', kind, amount });
  const [row] = balances([entry('ADJUSTMENT', 10), entry('CARRY_FORWARD', 0), entry('EXPIRY', -6)]);
  assert.equal(row.available, 4);
});
