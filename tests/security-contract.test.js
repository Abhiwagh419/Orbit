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


const normalizedMigration = await readFile(new URL('../supabase/migrations/004_normalized_operational_foundation.sql', import.meta.url), 'utf8');

test('normalized foundation is additive and preserves the existing snapshot during transition', () => {
  assert.match(normalizedMigration, /add column if not exists source_key text/i);
  assert.match(normalizedMigration, /create table if not exists public\.work_bundles/i);
  assert.match(normalizedMigration, /create table if not exists public\.bundle_processes/i);
  assert.match(normalizedMigration, /create table if not exists public\.bundle_eligibility/i);
  assert.match(normalizedMigration, /create table if not exists public\.process_date_overrides/i);
  assert.match(normalizedMigration, /create table if not exists public\.assignment_processes/i);
  assert.match(normalizedMigration, /create table if not exists public\.data_migration_runs/i);
  assert.doesNotMatch(normalizedMigration, /drop table\s+public\.workspace_state/i);
  assert.doesNotMatch(normalizedMigration, /delete from\s+public\.workspace_state/i);
});

test('normalized foundation applies manager-only RLS to newly introduced operational tables', () => {
  for (const table of ['work_bundles','bundle_processes','bundle_eligibility','process_date_overrides','assignment_processes','data_migration_runs']) {
    assert.match(normalizedMigration, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    assert.match(normalizedMigration, new RegExp(`create policy ${table}_manager_all`, 'i'));
  }
});

test('normalized foundation protects bundle and audit integrity', () => {
  assert.match(normalizedMigration, /BUNDLE_PROCESS_BRAND_MISMATCH/);
  assert.match(normalizedMigration, /ASSIGNMENT_PROCESS_OUTSIDE_BUNDLE/);
  assert.match(normalizedMigration, /AUDIT_EVENTS_ARE_APPEND_ONLY/);
  assert.match(normalizedMigration, /create trigger audit_events_immutable before update or delete/i);
});
