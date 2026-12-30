import test from 'node:test';
import assert from 'node:assert/strict';
import { toCsv } from '../src/csv.js';
import { removeAssignment } from '../src/engine.js';

test('CSV export neutralises formulas and escapes quotes', () => {
  assert.equal(toCsv([['=1+1', ' @x', 'a"b', '2026-12-01', null]]),
    `"'=1+1","' @x","a""b","2026-12-01",""`);
});

test('published and archived rosters reject assignment removal', () => {
  for (const status of ['PUBLISHED', 'ARCHIVED'])
    assert.throws(() => removeAssignment({ status, assignments: [] }, 'x', {}), /immutable/);
});
