import test from 'node:test';
import assert from 'node:assert/strict';
import { pageOf } from '../src/teams.js';

test('team pagination stays within range', () => {
  const rows = Array.from({ length: 23 }, (_, i) => i);
  assert.deepEqual(pageOf(rows, 9).items, [20, 21, 22]);
  assert.equal(pageOf([], -1).pages, 1);
});
