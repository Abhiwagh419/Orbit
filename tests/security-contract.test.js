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

const publicationMigration = await readFile(new URL('../supabase/migrations/005_server_side_publication.sql', import.meta.url), 'utf8');

test('server-side publication RPC requires manager role, valid month, and a clear validation result', () => {
  assert.match(publicationMigration, /create or replace function public\.publish_workspace_state\(/i);
  assert.match(publicationMigration, /not public\.is_manager\(\)/i);
  assert.match(publicationMigration, /INVALID_ROSTER_MONTH/);
  assert.match(publicationMigration, /CLIENT_VALIDATION_NOT_CLEAR/);
  assert.match(publicationMigration, /ROSTER_MUST_BE_MARKED_PUBLISHED/);
});

test('server-side publication independently rejects assignment conflicts and ineligible resources', () => {
  for (const code of ['OUT_OF_MONTH_ASSIGNMENT','WEEKLY_OFF_ASSIGNMENT_CONFLICT','EMPLOYEE_ABSENCE_CONFLICT','PROCESS_OUTSIDE_BUNDLE','EMPLOYEE_NOT_ELIGIBLE_FOR_PROCESS','DOUBLE_BOOKING']) {
    assert.match(publicationMigration, new RegExp(code));
  }
});

test('publication is revision-checked and writes an immutable audit event in the same transaction', () => {
  assert.match(publicationMigration, /revision=p_expected_revision for update/i);
  assert.match(publicationMigration, /WORKSPACE_VERSION_CONFLICT/);
  assert.match(publicationMigration, /insert into public\.audit_events/i);
  assert.match(publicationMigration, /ROSTER_PUBLISHED/);
  assert.match(publicationMigration, /grant execute on function public\.publish_workspace_state\(jsonb,bigint\) to authenticated/i);
});

test('normal snapshot saves cannot mutate the currently published roster in place', () => {
  assert.match(publicationMigration, /PUBLISHED_ROSTER_IMMUTABLE/);
  assert.match(publicationMigration, /v_existing_roster is distinct from v_incoming_roster/i);
});

test('frontend uses the dedicated publication RPC instead of generic snapshot save for publish', () => {
  assert.match(app, /rpc\('publish_workspace_state'/);
  assert.match(app, /p_expected_revision:cloudRevision/);
});

const governanceMigration = await readFile(new URL('../supabase/migrations/006_role_scope_and_audit_governance.sql', import.meta.url), 'utf8');
const workspaceMigration = await readFile(new URL('../supabase/migrations/001_workspace_state.sql', import.meta.url), 'utf8');

test('role governance defines explicit Manager, Pod Lead, and Viewer pod scope', () => {
  assert.match(governanceMigration, /create or replace function public\.current_pod_id\(\)/i);
  assert.match(governanceMigration, /create or replace function public\.is_pod_lead\(\)/i);
  assert.match(governanceMigration, /create or replace function public\.can_access_pod\(p_pod_id uuid\)/i);
  for (const table of ['pods','employees','brands','processes','absences','rosters','roster_assignments','work_bundles','bundle_processes','bundle_eligibility']) {
    assert.match(governanceMigration, new RegExp(`create policy .* on public\\.${table} for select`, 'i'));
  }
});

test('pod roles cannot read the global snapshot or mutate normalized master data', () => {
  assert.match(workspaceMigration, /create policy workspace_state_manager_select[\s\S]*?using \(public\.is_manager\(\)\)/i);
  assert.match(workspaceMigration, /create policy workspace_state_manager_update[\s\S]*?using \(public\.is_manager\(\)\)/i);
  assert.doesNotMatch(governanceMigration, /create policy .* on public\.workspace_state/i);
  assert.match(governanceMigration, /create policy work_bundles_manager_write on public\.work_bundles for all/i);
  assert.match(governanceMigration, /create policy bundle_eligibility_manager_write on public\.bundle_eligibility for all/i);
});

test('audit writes are server-mediated, pod-scoped, and append-only', () => {
  assert.match(governanceMigration, /create or replace function public\.record_audit_event\(/i);
  assert.match(governanceMigration, /POD_LEAD_SCOPE_REQUIRED/);
  assert.match(governanceMigration, /revoke insert, update, delete on public\.audit_events from authenticated/i);
  assert.match(governanceMigration, /grant execute on function public\.record_audit_event\(text,text,text,jsonb,uuid\) to authenticated/i);
});

test('Pod Leads can edit only own-pod draft rosters while publication remains Manager-only', () => {
  assert.match(governanceMigration, /create policy rosters_scoped_draft_write on public\.rosters for all/i);
  assert.match(governanceMigration, /pod_id = public\.current_pod_id\(\) and status = 'DRAFT'/i);
  assert.match(governanceMigration, /create policy assignments_scoped_draft_write on public\.roster_assignments for all/i);
  assert.match(publicationMigration, /not public\.is_manager\(\)/i);
});


const coverageMigration = await readFile(new URL('../supabase/migrations/007_server_side_coverage_validation.sql', import.meta.url), 'utf8');

test('server-side publication independently recomputes calendars, overrides and staffing coverage', () => {
  assert.match(coverageMigration, /create or replace function public\.assert_workspace_roster_coverage\(p_payload jsonb\)/i);
  assert.match(coverageMigration, /generate_series\(v_month_start, v_month_end, interval '1 day'\)/i);
  assert.match(coverageMigration, /no_sundays_holidays/i);
  assert.match(coverageMigration, /fromDate/);
  assert.match(coverageMigration, /greatest\(v_bundle_demand, v_min_staff\)/i);
  assert.match(coverageMigration, /ASSIGNMENT_PROCESS_SET_MISMATCH/);
  assert.match(coverageMigration, /INSUFFICIENT_COVERAGE/);
  assert.match(coverageMigration, /perform public\.assert_workspace_roster_coverage\(p_payload\)/i);
});

test('coverage helper is not directly executable by browser roles', () => {
  assert.match(coverageMigration, /revoke all on function public\.assert_workspace_roster_coverage\(jsonb\) from public/i);
  assert.match(coverageMigration, /revoke all on function public\.assert_workspace_roster_coverage\(jsonb\) from anon/i);
  assert.match(coverageMigration, /revoke all on function public\.assert_workspace_roster_coverage\(jsonb\) from authenticated/i);
});
