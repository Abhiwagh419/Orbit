import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRoster, validateRoster, applyAssignmentEdit, recommendReplacements, limitChangeBlocked } from '../src/engine.js';

const workspace = (extra = {}) => ({
  employees: [{ id: 'e1', name: 'A', isRostered: true, ...extra }],
  brands: [{ id: 'b', name: 'B', isActive: true, calendar: '365' }],
  bundles: [{ id: 'u', brandId: 'b', processIds: ['p'], defaultMinStaff: 1 }],
  eligibility: [{ employeeId: 'e1', bundleId: 'u', processId: 'p', tier: 'PRIMARY' }],
  absences: [], holidays: [], requirements: [], settings: { maxConsecutiveDays: 3 }
});
const month = '2026-12';
const shift = day => ({ date: `${month}-0${day}`, employeeId: 'e1', brandId: 'b', bundleId: 'u', processIds: ['p'] });
const roster = days => ({ month, status: 'DRAFT', assignments: days.map(shift), demandRows: [], version: 1 });
const count = (r, data, code) => validateRoster(r, data).issues.filter(i => i.code === code).length;

test('scheduler output obeys the limit the validator enforces', () => {
  const data = workspace();
  const result = generateRoster({ month, data });
  assert.equal(count(result, data, 'CONSECUTIVE_DAY_LIMIT'), 0);
  assert.equal(result.assignments.length, 24); // 31 days: three on, one off
});

test('validator, manual edit and replacements respect the limit', () => {
  const data = workspace();
  assert.equal(count(roster([1, 2, 3, 4]), data, 'CONSECUTIVE_DAY_LIMIT'), 1);
  assert.throws(() => applyAssignmentEdit(roster([1, 2, 4]), { date: `${month}-03`, employeeId: 'e1', bundleId: 'u', data }), /in a row/);
  assert.equal(recommendReplacements({ roster: roster([1, 2, 3]), data, date: `${month}-04`, bundleId: 'u' }).length, 0);
});

test('a weekly-off conflict is reported once', () => {
  const data = workspace({ weeklyOffDay: 2 }); // 1 December 2026 is a Tuesday
  const issues = validateRoster(roster([1]), data).issues.filter(i => i.employeeId === 'e1');
  assert.equal(issues.length, 1);
});

test('limit changes on a published roster match the database rule', () => {
  const published = { ...roster([1, 2, 3, 4, 5]), status: 'PUBLISHED' };
  assert.equal(limitChangeBlocked(published, 4), true);  // over limit or lowered
  assert.equal(limitChangeBlocked(published, 6), false); // raised
  assert.equal(limitChangeBlocked(published, null), false);
});

test('invalid limits are reported, not coerced', () => {
  for (const value of ['5', 0, 2.5, 32, true])
    assert.equal(count(roster([1]), { ...workspace(), settings: { maxConsecutiveDays: value } }, 'INVALID_DAY_LIMIT'), 1);
});
