import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveActions } from '../src/leave.js';

test('leave actions never offer self-approval', () => {
  const today = '2026-12-27', pending = { status: 'PENDING', start_date: '2027-01-05' };
  assert.deepEqual(leaveActions(pending, { own: true, approver: true, today }), ['CANCELLED']);
  assert.deepEqual(leaveActions(pending, { own: false, approver: true, today }), ['APPROVED', 'REJECTED', 'CANCELLED']);
  assert.deepEqual(leaveActions({ status: 'APPROVED', start_date: today }, { own: true, today }), []);
  assert.deepEqual(leaveActions({ status: 'REJECTED' }, { own: false, approver: true, today }), []);
});
