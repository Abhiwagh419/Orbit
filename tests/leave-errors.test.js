import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leaveError } from '../src/leaveErrors.js';
import { mountLedger } from '../src/ledger.js';

test('known errors are explained and unknown ones are not leaked', t => {
  t.mock.method(console, 'error', () => {});
  for (const code of ['NO_APPLICABLE_POLICY', 'ROSTER_NOT_PUBLISHED', 'EMPLOYEE_NOT_ON_ROSTER'])
    assert.doesNotMatch(leaveError({ code: 'P0001', message: code }), /_|P0001/);
  assert.match(leaveError({ code: '23505', message: 'duplicate key value violates unique constraint "one_active_policy"' }), /already has an active policy/);
  assert.doesNotMatch(leaveError({ code: 'XX000', message: 'relation "secret" does not exist' }), /secret/);
});

// Minimal stand-in for the DOM: enough to render the panel and click the policy button.
async function render(policies, updateError) {
  const calls = { toasts: [], tables: [], reloads: 0, confirms: [] };
  let click;
  const button = { dataset: { toggle: 'p' }, addEventListener: (_, handler) => { click = handler; } };
  const box = { innerHTML: '', insertAdjacentHTML(_, html) { this.innerHTML += html; },
    querySelector: selector => selector === '[type=search]' ? { addEventListener() {} } : null,
    querySelectorAll: selector => selector === '[data-toggle]' && policies.length ? [button] : [] };
  globalThis.document = { createElement: () => box };
  globalThis.confirm = message => { calls.confirms.push(message); return true; };
  const client = { from: table => ({
    select: () => ({ eq: async () => ({ data: table === 'leave_policies' ? policies : [], error: null }) }),
    update: () => { calls.tables.push(table); return { eq: async () => ({ error: updateError }) }; }
  }) };
  await mountLedger({ append() {} }, client, m => calls.toasts.push(m), 'org', { types: [], people: [], hr: true, reload: async () => { calls.reloads++; } });
  return { box, calls, click: async () => { await click(); await new Promise(setImmediate); } };
}

test('empty state says an active policy is required', async () => {
  const { box } = await render([]);
  assert.match(box.innerHTML, /active policy covers the whole requested period/);
  assert.doesNotMatch(box.innerHTML, /not balance-checked/);
});

test('failed activation explains why and writes nothing else', async () => {
  const policy = { id: 'p', name: 'P', frequency: 'MONTHLY', active: false };
  const view = await render([policy], { code: '23505', message: 'violates unique constraint "one_active_policy"' });
  await view.click();
  assert.match(view.calls.toasts[0], /already has an active policy/);
  assert.deepEqual(view.calls.tables, ['leave_policies']);
  assert.equal(view.calls.reloads, 0);
});

test('deactivation warns that approvals will be blocked', async () => {
  const view = await render([{ id: 'p', name: 'P', frequency: 'MONTHLY', active: true }], null);
  await view.click();
  assert.match(view.calls.confirms[0], /will be blocked/);
  assert.equal(view.calls.reloads, 1);
});

test('026 rollback text restores the earlier functions and writes no ledger rows', () => {
  const read = path => readFileSync(path, 'utf8');
  const down = read('supabase/rollback/026_policy_selection.down.sql');
  const body = (path, name) => read(path).match(new RegExp(`function public\\.${name}\\([\\s\\S]*?\\nend \\$\\$;`))[0];
  for (const [path, name] of [['supabase/migrations/025_deduction_calendars.sql', 'leave_days'], ['supabase/migrations/024_leave_corrections.sql', 'guard_ledger']])
    assert.equal(body('supabase/rollback/026_policy_selection.down.sql', name), body(path, name));
  assert.doesNotMatch(down, /(insert into|update|delete from|truncate|alter table|drop table) +public\.leave_ledger/i);
});
