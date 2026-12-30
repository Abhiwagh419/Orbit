import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRoster } from '../src/engine.js';
import { syncShifts } from '../src/shiftSync.js';

test('paid hours, not days, are balanced between short and long shifts', () => {
  const data = {
    employees: [{ id: 'short', shiftId: 'a', isRostered: true }, { id: 'long', shiftId: 'b', isRostered: true }],
    shifts: [{ id: 'a', paidMinutes: 240 }, { id: 'b', paidMinutes: 480 }],
    brands: [{ id: 'br', isActive: true, calendar: '365' }],
    bundles: [{ id: 'u', brandId: 'br', processIds: ['p'], defaultMinStaff: 1 }],
    eligibility: ['short', 'long'].map(employeeId => ({ employeeId, bundleId: 'u', processId: 'p', tier: 'PRIMARY' })),
    absences: [], holidays: [], requirements: []
  };
  const { assignments } = generateRoster({ month: '2026-12', data });
  const minutes = (id, length) => assignments.filter(a => a.employeeId === id).length * length;
  assert.equal(assignments.length, 31);
  assert.ok(Math.abs(minutes('short', 240) - minutes('long', 480)) <= 480);
});

test('removing a shift link restores the roster times', () => {
  const data = { employees: [], shifts: [{ id: 'a', name: 'General', start: '10:00', end: '19:00' }] };
  const db = { links: [{ roster_shift_id: 'a', shift_id: 's' }], shifts: [{ id: 's', start_time: '22:00:00', end_time: '06:00:00', break_minutes: 30, paid_minutes: 450 }] };
  const linked = syncShifts(data, db, '2026-12', []);
  assert.deepEqual(syncShifts({ ...data, shifts: linked.shifts }, db, '2026-12', []).shifts, linked.shifts);
  assert.deepEqual(syncShifts({ ...data, shifts: linked.shifts }, { ...db, links: [] }, '2026-12', []).shifts, data.shifts);
});
