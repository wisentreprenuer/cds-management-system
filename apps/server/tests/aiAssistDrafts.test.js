import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chatWithAiAssist } from '../src/services/aiProviderService.js';
import {
  getEntryMissingFields,
  getTaskMissingFields,
} from '../src/services/aiAssistService.js';

const originalFetch = global.fetch;
const originalKey = process.env.GEMINI_API_KEY;

test.afterEach(() => {
  global.fetch = originalFetch;
  process.env.GEMINI_API_KEY = originalKey;
});

test('getEntryMissingFields: register requires all core fields', () => {
  assert.deepEqual(
    getEntryMissingFields('register_members', { stateCode: 'AB/26A/0556', fullName: 'Adaeze Obi' }),
    ['call-up number', 'phone number', 'joined date', 'passing-out date', 'batch (e.g. A1, A2, B1, B2, C1, C2)']
  );
  assert.deepEqual(
    getEntryMissingFields('register_members', {
      stateCode: 'AB/26A/0556',
      callUpNumber: 'NYSC/X/2026/1',
      fullName: 'Adaeze Obi',
      phoneNumber: '08012345678',
      joinedOn: '2026-01-05',
      serviceEndDate: '2027-01-04',
      batch: 'A1',
    }),
    []
  );
});

test('getEntryMissingFields: payment needs identity + a due selector', () => {
  assert.ok(getEntryMissingFields('record_payments', {}).length >= 2);
  assert.deepEqual(
    getEntryMissingFields('record_payments', { stateCode: 'AB/26A/0556', months: ['2026-01'] }),
    []
  );
  assert.deepEqual(
    getEntryMissingFields('record_payments', { fullName: 'Adaeze', obligationIds: ['x'] }),
    []
  );
  assert.deepEqual(
    getEntryMissingFields('record_payments', { stateCode: 'AB/26A/0556', payAllOutstanding: true }),
    []
  );
});

test('getEntryMissingFields: relocate / reverse / downloads', () => {
  assert.deepEqual(
    getEntryMissingFields('mark_relocated', { stateCode: 'AB/26A/0556' }),
    ['relocation date (YYYY-MM-DD)']
  );
  assert.deepEqual(
    getEntryMissingFields('reverse_action', { ref: 'last' }),
    []
  );
  assert.ok(getEntryMissingFields('reverse_action', {}).length >= 1);
  assert.deepEqual(
    getEntryMissingFields('export_defaulters', { month: '2026-01' }),
    []
  );
  assert.ok(getEntryMissingFields('download_monthly_pdf', {}).includes('month (YYYY-MM)'));
});

test('getTaskMissingFields indexes incomplete entries only', () => {
  const missing = getTaskMissingFields({
    intent: 'record_payments',
    entries: [
      { stateCode: 'AB/26A/0556', months: ['2026-01'] },
      { fullName: 'No Code' },
    ],
  });
  assert.equal(missing.length, 1);
  assert.equal(missing[0].index, 1);
});

test('chatWithAiAssist parses new lifecycle/download/export tasks', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  tasks: [
                    { intent: 'mark_relocated', reply: null, entries: [{ stateCode: 'AB/26A/0556', relocationDate: '2026-12-01' }] },
                    { intent: 'export_defaulters', reply: null, entries: [{ month: '2026-01' }] },
                  ],
                }),
              },
            ],
          },
        },
      ],
    }),
  });

  const parsed = await chatWithAiAssist([{ role: 'user', content: 'Relocate her and export defaulters' }]);
  assert.deepEqual(parsed.tasks.map((t) => t.intent), ['mark_relocated', 'export_defaulters']);
});
