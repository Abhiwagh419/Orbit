import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMembership } from '../src/context.js';

const a = { organization_id: 'a' }, b = { organization_id: 'b' };
test('one membership is automatic; several need an explicit, valid choice', () => {
  assert.equal(chooseMembership([a], null), a);
  assert.equal(chooseMembership([a, b], null), null);
  assert.equal(chooseMembership([a, b], 'b'), b);
  assert.equal(chooseMembership([a, b], 'revoked'), null);
  assert.equal(chooseMembership([], 'a'), null);
});
