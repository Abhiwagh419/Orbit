import test from 'node:test';
import assert from 'node:assert/strict';
import { balances } from '../src/ledger.js';

test('balances are rebuilt from ledger entries', () => {
  const entry = (kind, amount) => ({ employee_id: 'e', leave_type_id: 't', kind, amount });
  const [row] = balances([entry('OPENING_BALANCE', '5.00'), entry('ACCRUAL', 2), entry('LEAVE_DEDUCTION', -3), entry('REVERSAL', 3), entry('ADJUSTMENT', -1)]);
  assert.equal(row.available, 6);
  assert.equal(row.LEAVE_DEDUCTION, -3);
});
