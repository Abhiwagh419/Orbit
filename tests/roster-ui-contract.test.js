import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('roster defaults to a weekly-first view with a separate monthly overview', () => {
  assert.match(app, /let rosterDisplayMode='weekly'/);
  assert.match(app, /data-roster-mode="weekly"/);
  assert.match(app, /data-roster-mode="monthly"/);
  assert.match(app, /weekGroups\[rosterWeekIndex\]/);
});

test('weekly roster provides employee detail and week navigation controls', () => {
  assert.match(app, /data-select-roster-employee/);
  assert.match(app, /data-close-roster-detail/);
  assert.match(app, /data-week-step/);
  assert.match(app, /data-jump-date/);
});

test('roster styles provide a readable seven-day layout and responsive fallbacks', () => {
  assert.match(styles, /\.roster-week-table/);
  assert.match(styles, /\.roster-person-button/);
  assert.match(styles, /\.month-overview-grid/);
  assert.match(styles, /@media\(max-width:620px\)/);
});
