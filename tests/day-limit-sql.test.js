import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL;

test('migration 008 compares both the roster and the limit before skipping', () => {
  const sql = readFileSync('supabase/migrations/008_consecutive_day_limit.sql', 'utf8');
  assert.match(sql, /old\.payload->'roster' is not distinct from[\s\S]+and old\.payload #> '\{data,settings,maxConsecutiveDays\}'/);
});

test('day-limit trigger behaviour in PostgreSQL', { skip: !url && 'TEST_DATABASE_URL not set' }, () => {
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-f', 'tests/sql/day_limit.sql'], { stdio: 'pipe' });
});
