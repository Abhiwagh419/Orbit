import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/retry.js';

test('only deadlock and serialization errors are retried, a limited number of times', async () => {
  for (const [codes, calls] of [[['40P01', null], 2], [['23505'], 1], [['40001', '40001', '40001', null], 3]]) {
    let n = 0;
    await withRetry(async () => ({ error: codes[n] ? { code: codes[n++] } : (n++, null) }), 3, async () => {});
    assert.equal(n, calls);
  }
});
