import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySkippedItem } from '../src/services/aiAssistService.js';

test('classifySkippedItem marks explicit skipKind/duplicate markers', () => {
  assert.equal(classifySkippedItem({ skipKind: 'duplicate' }), 'duplicate');
  assert.equal(classifySkippedItem({ skipKind: 'skipped' }), 'skipped');
  assert.equal(classifySkippedItem({ duplicate: true }), 'duplicate');
});

test('classifySkippedItem detects registration duplicates from errors', () => {
  assert.equal(
    classifySkippedItem({ errors: ['Duplicate State Code "AB/26A/0556" in this prompt.'] }),
    'duplicate'
  );
  assert.equal(
    classifySkippedItem({ errors: ['State Code "AB/26A/0556" is already registered.'] }),
    'duplicate'
  );
  assert.equal(
    classifySkippedItem({ errors: ['Call-up Number "NYSC/X" is already registered.'] }),
    'duplicate'
  );
});

test('classifySkippedItem detects already-settled/already-in-status from warnings', () => {
  assert.equal(
    classifySkippedItem({
      errors: [],
      warnings: ['Obligation for 2026-01 is already settled or waived.'],
    }),
    'duplicate'
  );
  assert.equal(
    classifySkippedItem({
      errors: [],
      warnings: ['Monthly dues (2026-04) is already waived.'],
    }),
    'duplicate'
  );
});

test('classifySkippedItem treats other invalid/skipped items as plain skipped', () => {
  assert.equal(classifySkippedItem({ errors: ['Missing Phone Number.'] }), 'skipped');
  assert.equal(
    classifySkippedItem({ errors: ['Corp Member "ZZ/26A/0000" not found.'] }),
    'skipped'
  );
  // Hard errors take precedence over settled warnings (e.g. invalid month).
  assert.equal(
    classifySkippedItem({
      errors: ['Invalid month format "2026-13". Expected YYYY-MM.'],
      warnings: ['Obligation for 2026-01 is already settled or waived.'],
    }),
    'skipped'
  );
  assert.equal(classifySkippedItem({ warnings: ['No matching dues obligations found.'] }), 'skipped');
  assert.equal(classifySkippedItem({}), 'skipped');
});
