import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseDepartment } from '../src/departments.js';

test('department input is normalised and validated', () => {
  assert.deepEqual(parseDepartment({ code: ' ops ', name: ' Operations ' }), { code: 'OPS', name: 'Operations', description: '' });
  assert.throws(() => parseDepartment({ code: 'x', name: 'y' }), /Code/);
  assert.throws(() => parseDepartment({ code: 'OK', name: ' ' }), /Name/);
});

const url = process.env.TEST_RLS_DATABASE_URL;
test('department RLS in PostgreSQL (empty scratch database)', { skip: !url && 'TEST_RLS_DATABASE_URL not set' }, () => {
  execFileSync('psql', [url, '-f', 'tests/sql/departments_rls.sql'], { stdio: 'pipe' });
});
