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

test('approved leave reaches the scheduler by unique employee ID only', async () => {
  const { syncLeave } = await import('../src/leave.js');
  const { generateRoster } = await import('../src/engine.js');
  const { seedData } = await import('../src/data.js');
  const employee = seedData.employees[0];
  const records = [{ id: 'p1', employee_code: employee.code }, { id: 'p2', employee_code: 'NONE' }];
  const leave = (employee_id, status) => ({ id: employee_id, employee_id, status, start_date: '2026-12-07', end_date: '2026-12-11' });
  const synced = syncLeave([leave('p1', 'APPROVED'), leave('p2', 'APPROVED')], records, seedData.employees, []);
  assert.equal(synced.absences.length, 5);
  assert.deepEqual(synced.unmatched, ['NONE']);
  const roster = generateRoster({ month: '2026-12', data: { ...seedData, absences: synced.absences } });
  assert.equal(roster.assignments.filter(a => a.employeeId === employee.id && a.date >= '2026-12-07' && a.date <= '2026-12-11').length, 0);
  assert.equal(syncLeave([leave('p1', 'CANCELLED')], records, seedData.employees, synced.absences).absences.length, 0);
});

test('generate and publish refresh approved leave first', async () => {
  const app = (await import('node:fs')).readFileSync('src/app.js', 'utf8');
  for (const name of ['generate', 'publish']) assert.match(app, new RegExp(`async function ${name}\\(\\)\\{\\s*try\\{await refreshLeave\\(\\)`));
});
