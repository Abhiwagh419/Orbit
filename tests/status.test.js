import test from 'node:test';
import assert from 'node:assert/strict';
import { syncLeave } from '../src/leave.js';
import { impactMessage } from '../src/identity.js';

test('a dated resignation only removes dates from then on, and ON_LEAVE is ineligible', () => {
  const roster = [{ id: 'r', code: 'A1' }], record = { id: 'p', employee_code: 'A1', status: 'RESIGNED', joined_on: '2026-12-03' };
  const row = (id, status, effective_on) => ({ id, employee_id: 'p', status, effective_on });
  const dates = history => syncLeave([], [record], roster, [], [], '2026-12', history).absences.map(a => a.date);
  const resigned = dates([row(1, 'ACTIVE', '2026-01-01'), row(2, 'RESIGNED', '2026-12-30')]);
  assert.deepEqual(resigned, ['2026-12-01', '2026-12-02', '2026-12-30', '2026-12-31']);
  assert.equal(dates([row(1, 'ON_LEAVE', '2026-12-01')]).length, 31);
});

test('mapping changes warn about a published roster', () => {
  const schedule = { status: 'PUBLISHED', month: '2026-12', assignments: [{ employeeId: 'r' }] };
  assert.match(impactMessage(schedule, 'r'), /1 assignments in the published 2026-12/);
  assert.equal(impactMessage(schedule, 'x'), 'Change this mapping?');
});
