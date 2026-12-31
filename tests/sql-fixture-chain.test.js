// Source checks for the two failures of the 30 December gate run. No database is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const lines = path => readFileSync(path, 'utf8').split(/\r?\n/);
const expand = path => lines(path).flatMap(line => line.startsWith('\\ir ') && /_rls\.sql|legacy_isolation\.sql/.test(line)
  ? expand(join(dirname(path), line.slice(4).trim())) : [line]);

test('every fixture chain creates workspace_state and loads 011 before altering it', () => {
  for (const name of readdirSync('tests/sql').filter(f => f.endsWith('_rls.sql'))) {
    const all = expand(join('tests/sql', name)), use = all.findIndex(l => l.startsWith('alter table public.workspace_state add column'));
    if (use < 0) continue;
    for (const needed of [/^create table public\.workspace_state/, /011_legacy_roster_isolation\.sql/]) {
      const at = all.findIndex(l => needed.test(l));
      assert.ok(at >= 0 && at < use, `${name}: ${needed} missing before line ${use}`);
    }
  }
});

test('no refusal probe runs right after the unsafe object was removed', () => {
  const all = lines('tests/sql/rollback_027.sql').filter(Boolean);
  all.forEach((line, i) => {
    if (line === '\\ir rollback_027_refuses.sql') assert.doesNotMatch(all[i - 1], /^drop /, `probe after "${all[i - 1]}"`);
  });
});
