import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/003_workspace_concurrency.sql', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');

test('workspace concurrency migration uses revision-checked writes', () => {
  assert.match(migration, /add column if not exists revision bigint not null default 1/i);
  assert.match(migration, /where id = 'primary-workspace'\s+and revision = p_expected_revision/i);
  assert.match(migration, /WORKSPACE_VERSION_CONFLICT/);
  assert.match(migration, /not public\.is_manager\(\)/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /revoke insert, update, delete on public\.workspace_state from authenticated/i);
  assert.match(migration, /grant execute on function public\.save_workspace_state\(jsonb, bigint\) to authenticated/i);
});

test('browser persistence calls the revision-checked RPC and does not upsert snapshots directly', () => {
  assert.match(app, /rpc\('save_workspace_state'/);
  assert.match(app, /select\('payload,revision'\)/);
  assert.match(app, /cloudConflict=true/);
  assert.doesNotMatch(app, /from\('workspace_state'\)\.upsert\(/);
});

test('publishing waits for cloud persistence and restores the draft if the save fails', () => {
  assert.match(app, /async function publish\(\)/);
  assert.match(app, /await persistWorkspaceState\(\)/);
  assert.match(app, /Publication was not confirmed in the cloud/);
  assert.match(app, /state=before;\s*localStorage\.setItem\(storeKey,JSON\.stringify\(state\)\)/);
});
