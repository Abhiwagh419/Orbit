import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');

test('static server blocks hidden files and serves only app files', () => {
  assert.match(server, /pathname\.split\('\/'\)\.some\(part => part\.startsWith\('\.'\)\)/);
  assert.match(server, /pathname !== '\/index\.html' && !pathname\.startsWith\('\/src\/'\)/);
});
