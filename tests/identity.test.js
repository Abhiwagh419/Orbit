import test from 'node:test';
import assert from 'node:assert/strict';
import { syncLeave } from '../src/leave.js';
import { suggestMapping } from '../src/identity.js';

const roster = [{ id: 'r1', code: 'A1' }, { id: 'r2', code: 'B2' }];
const records = [{ id: 'p', employee_code: 'A1', status: 'ACTIVE' }];
const leave = [{ id: 'l', employee_id: 'p', status: 'APPROVED', start_date: '2026-12-01', end_date: '2026-12-01' }];

test('a confirmed mapping overrides the employee ID', () => {
  const mapped = [{ employee_id: 'p', roster_employee_id: 'r2' }];
  assert.equal(syncLeave(leave, records, roster, [], mapped).absences[0].employeeId, 'r2');
  assert.equal(syncLeave(leave, records, roster, []).absences[0].employeeId, 'r1');
});

test('inactive employees are unavailable all month; duplicate IDs are never suggested', () => {
  const inactive = [{ ...records[0], status: 'SUSPENDED' }];
  assert.equal(syncLeave([], inactive, roster, [], [], '2026-12').absences.length, 31);
  assert.equal(suggestMapping(roster[0], roster, records, []).id, 'p');
  assert.equal(suggestMapping(roster[0], [...roster, { id: 'r3', code: 'a1' }], records, []), null);
});
