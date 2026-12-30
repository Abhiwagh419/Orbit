import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRoster, validateRoster, applyAssignmentEdit, recommendReplacements } from '../src/engine.js';
import { syncShifts, applyOriginal } from '../src/shiftSync.js';

const data = (shiftB = {}) => ({
  settings: { minRestHours: 11 },
  employees: [{ id: 'a', name: 'A', shiftId: 'long', isRostered: true }, { id: 'b', name: 'B', shiftId: 'other', isRostered: true }],
  shifts: [{ id: 'long', start: '18:00', end: '08:00', paidMinutes: 780 }, { id: 'other', start: '09:00', end: '13:00', paidMinutes: 240, ...shiftB }],
  brands: [{ id: 'br', isActive: true, calendar: '365' }],
  bundles: [{ id: 'u', brandId: 'br', processIds: ['p'], defaultMinStaff: 1 }],
  eligibility: ['a', 'b'].map(employeeId => ({ employeeId, bundleId: 'u', processId: 'p', tier: 'PRIMARY' })),
  absences: [], holidays: [], requirements: []
});

test('minimum rest applies to generation, validation and manual edits', () => {
  const d = data(), roster = generateRoster({ month: '2026-12', data: d });
  const days = roster.assignments.filter(x => x.employeeId === 'a').map(x => Number(x.date.slice(8))).sort((x, y) => x - y);
  assert.ok(days.every((day, i) => !i || day - days[i - 1] > 1));
  const draft = { month: '2026-12', status: 'DRAFT', demandRows: [], version: 1, assignments: [{ date: '2026-12-01', employeeId: 'a', brandId: 'br', bundleId: 'u', processIds: ['p'] }] };
  assert.throws(() => applyAssignmentEdit(draft, { date: '2026-12-02', employeeId: 'a', bundleId: 'u', data: d }), /minimum rest/);
  draft.assignments.push({ ...draft.assignments[0], date: '2026-12-02' });
  assert.ok(validateRoster(draft, d).issues.some(i => i.code === 'REST_PERIOD'));
});

test('replacements rank by paid hours, not days', () => {
  const d = data(), shift = (employeeId, date) => ({ date, employeeId, brandId: 'br', bundleId: 'u', processIds: ['p'] });
  const roster = { month: '2026-12', assignments: [shift('a', '2026-12-01'), shift('b', '2026-12-03'), shift('b', '2026-12-05')], demandRows: [] };
  assert.equal(recommendReplacements({ roster, data: d, date: '2026-12-10', bundleId: 'u' })[0].employee.id, 'b');
});

test('times copied by an older release are flagged and fixed by an administrator', () => {
  const old = { employees: [], shifts: [{ id: 'x', start: '22:00', end: '06:00', breakMinutes: 30, paidMinutes: 450 }] };
  const [flagged] = syncShifts(old, { links: [], shifts: [] }, '2026-12', []).shifts;
  assert.equal(flagged.originalUnknown, true);
  assert.equal(flagged.original, undefined);
  assert.deepEqual(applyOriginal(flagged, { start: '10:00', end: '19:00' }), { id: 'x', start: '10:00', end: '19:00' });
});

test('rest is checked across the month boundary with the previous shift times', () => {
  const d = data({ start: '06:00', end: '14:00' });
  d.neighbours = [{ employeeId: 'b', date: '2026-11-30', shift: { start: '22:00', end: '02:00' } }];
  const draft = { month: '2026-12', status: 'DRAFT', demandRows: [], version: 1, assignments: [] };
  assert.throws(() => applyAssignmentEdit(draft, { date: '2026-12-01', employeeId: 'b', bundleId: 'u', data: d }), /minimum rest/);
  assert.ok(!generateRoster({ month: '2026-12', data: d }).assignments.some(x => x.employeeId === 'b' && x.date === '2026-12-01'));
});
