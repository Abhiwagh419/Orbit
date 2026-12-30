import test from 'node:test';
import assert from 'node:assert/strict';
import { stageSummary } from '../src/leave.js';

test('the summary names the current step only while pending', () => {
  const steps = [{ step: 2, approver: 'HR_MANAGER', status: 'PENDING' }, { step: 1, approver: 'DEPARTMENT_MANAGER', status: 'APPROVED' }];
  assert.equal(stageSummary(steps, 'PENDING'), 'waiting for hr manager, step 2 of 2; department manager approved');
  assert.equal(stageSummary(steps, 'CANCELLED'), 'department manager approved');
  assert.equal(stageSummary([], 'PENDING'), '');
});
