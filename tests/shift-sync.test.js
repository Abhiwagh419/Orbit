import test from 'node:test';
import assert from 'node:assert/strict';
import { syncShifts } from '../src/shiftSync.js';
import { statusOn } from '../src/leave.js';
import { generateRoster } from '../src/engine.js';
import { seedData } from '../src/data.js';

test('a later effective date beats a later insert; same date uses the newest', () => {
  const row = (id, status, effective_on) => ({ id, employee_id: 'p', status, effective_on });
  const history = [row(1, 'ACTIVE', '2026-01-01'), row(2, 'INACTIVE', '2026-03-15'), row(3, 'SUSPENDED', '2026-03-10'), row(4, 'ON_LEAVE', '2026-04-01'), row(5, 'ACTIVE', '2026-04-01')];
  const on = date => statusOn(history, { id: 'p' }, date);
  assert.deepEqual(['2026-03-09', '2026-03-12', '2026-03-20', '2026-04-01'].map(on), ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ACTIVE']);
});

test('the scheduler skips people who are not eligible for the linked shift', () => {
  const person = seedData.employees[0];
  const db = { links: [{ roster_shift_id: person.shiftId, shift_id: 's' }], identity: [], eligibility: [],
    records: seedData.employees.map(e => ({ id: e.id, employee_code: e.code.toUpperCase(), department_id: 'd' })),
    shifts: [{ id: 's', start_time: '22:00:00', end_time: '06:00:00', break_minutes: 30, paid_minutes: 450 }] };
  db.eligibility = db.records.slice(1).map(r => ({ employee_id: r.id, shift_id: 's' }));
  const synced = syncShifts(seedData, db, '2026-12', []);
  const roster = generateRoster({ month: '2026-12', data: { ...seedData, ...synced } });
  assert.ok(roster.assignments.length);
  assert.equal(roster.assignments.filter(a => a.employeeId === person.id).length, 0);
  assert.equal(synced.shifts.find(s => s.id === person.shiftId).paidMinutes, 450);
});
