// Tests the script's safety and failure handling with fake client tools. No database is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter } from 'node:path';

const root = mkdtempSync(`${tmpdir()}/gate-`);
for (const dir of ['scripts', 'tests/sql', 'supabase']) cpSync(dir, `${root}/${dir}`, { recursive: true });
mkdirSync(`${root}/bin`);
const fake = (name, body) => { writeFileSync(`${root}/bin/${name}`, `#!/bin/sh\n${body}\n`); chmodSync(`${root}/bin/${name}`, 0o755); };
fake('psql', 'case "$*" in *"count(*) from pg_database"*) echo 0;; *" -f "*) exit 3;; esac');
fake('createdb', 'exit 0');
fake('dropdb', 'exit 0');
const bash = process.env.ORBIT_TEST_BASH || 'bash';
const run = env => spawnSync(bash, [`${root}/scripts/verify-db.sh`], { encoding: 'utf8', env: { PATH: `${root}/bin${delimiter}${process.env.PATH}`, ...env } });

test('refuses without confirmation, without a host, and for Supabase hosts', () => {
  for (const env of [{ PGHOST: 'localhost' }, { ORBIT_DISPOSABLE_DB: 'yes' }, { ORBIT_DISPOSABLE_DB: 'yes', PGHOST: 'db.x.supabase.co', ORBIT_ALLOW_REMOTE: 'yes' }, { ORBIT_DISPOSABLE_DB: 'yes', PGHOST: '10.0.0.5' }])
    assert.equal(run(env).status, 2);
});

test('a failed install cannot produce passing security checks or a zero exit', () => {
  const result = run({ ORBIT_DISPOSABLE_DB: 'yes', PGHOST: 'localhost' });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /^PASS/m);
});

test('source check: migration 027 and its rollback carry the same structure check', async () => {
  const { readFileSync } = await import('node:fs');
  const check = path => readFileSync(path, 'utf8').match(/create or replace function pg_temp\.acl_027_intact[\s\S]*?end \$fn\$;/)[0];
  assert.equal(check('supabase/migrations/027_definer_grants.sql'), check('supabase/rollback/027_definer_grants.down.sql'));
});
