import test from 'node:test';
import assert from 'node:assert/strict';
import { validateImport } from '../src/employees.js';

const departments = [{ id: 'd1', code: 'OPS' }];
const head = 'employee_code,full_name,work_email,designation,employment_type,joined_on,department_code\n';

test('import accepts quoted values and normalises fields', () => {
  const { rows, errors } = validateImport(`${head}e1,"Rao, A",A@x.io,,full_time,2026-01-05,ops\n`, departments, []);
  assert.deepEqual(errors, []);
  assert.equal(rows[0].full_name, 'Rao, A');
  assert.equal(rows[0].work_email, 'a@x.io');
  assert.equal(rows[0].department_id, 'd1');
});

test('import reports duplicates, bad dates, unknown departments and missing columns', () => {
  const bad = `${head}E1,A,a@x.io,,INTERN,,OPS\nE2,B,b@x.io,,INTERN,2026-02-30,OPS\nE3,C,c@x.io,,INTERN,,NOPE\n`;
  assert.equal(validateImport(bad, departments, [{ employee_code: 'E1' }]).errors.length, 3);
  assert.match(validateImport('full_name\nA', departments, []).errors[0], /Missing columns/);
});
