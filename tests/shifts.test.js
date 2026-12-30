import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftSpan, parseShift } from '../src/shifts.js';

test('overnight shifts wrap past midnight', () => {
  assert.deepEqual(shiftSpan('22:00', '06:00'), { duration: 480, overnight: true });
  assert.deepEqual(shiftSpan('09:00', '17:30'), { duration: 510, overnight: false });
});

test('shift input rejects equal times and oversized breaks', () => {
  const base = { code: 'n1', name: 'Night', start_time: '22:00', end_time: '06:00' };
  assert.equal(parseShift(base).code, 'N1');
  assert.throws(() => parseShift({ ...base, end_time: '22:00' }), /Break/);
  assert.throws(() => parseShift({ ...base, break_minutes: '480' }), /Break/);
});
