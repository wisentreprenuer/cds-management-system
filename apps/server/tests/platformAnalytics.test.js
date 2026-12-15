import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_LOOKUP_WINDOWS } from '../src/services/platformService.js';

test('public lookup analytics windows cover 24h/7d/30d/60d/90d/365d in order', () => {
  assert.deepEqual(
    PUBLIC_LOOKUP_WINDOWS.map((w) => w.key),
    ['24h', '7d', '30d', '60d', '90d', '365d']
  );
  assert.deepEqual(
    PUBLIC_LOOKUP_WINDOWS.map((w) => w.hours),
    [24, 24 * 7, 24 * 30, 24 * 60, 24 * 90, 24 * 365]
  );
  for (const window of PUBLIC_LOOKUP_WINDOWS) {
    assert.ok(window.label.length > 0);
  }
});
