import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chatWithAiAssist } from '../src/services/aiProviderService.js';
import { sortAiAssistTasks } from '../src/services/aiAssistService.js';

const originalFetch = global.fetch;
const originalKey = process.env.GEMINI_API_KEY;

function mockGeminiJson(payload) {
  process.env.GEMINI_API_KEY = 'test-key';
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  });
}

test.afterEach(() => {
  global.fetch = originalFetch;
  process.env.GEMINI_API_KEY = originalKey;
});

test('chatWithAiAssist parses a multi-task response (register + record payment)', async () => {
  mockGeminiJson({
    tasks: [
      {
        intent: 'register_members',
        reply: null,
        entries: [{ stateCode: 'AB/26A/0556', fullName: 'Adaeze Obi' }],
      },
      {
        intent: 'record_payments',
        reply: null,
        entries: [{ stateCode: 'AB/26A/0556', months: ['2026-01'] }],
      },
    ],
  });

  const parsed = await chatWithAiAssist([{ role: 'user', content: 'Register her and record January' }]);

  assert.equal(parsed.tasks.length, 2);
  assert.deepEqual(
    parsed.tasks.map((t) => t.intent),
    ['register_members', 'record_payments']
  );
  // Legacy top-level fields mirror the first task.
  assert.equal(parsed.intent, 'register_members');
  assert.equal(parsed.entries[0].stateCode, 'AB/26A/0556');
});

test('chatWithAiAssist wraps a legacy single-intent response into tasks[]', async () => {
  mockGeminiJson({
    intent: 'record_payments',
    reply: null,
    entries: [{ stateCode: 'CD/26B/1234', months: ['2026-02'] }],
  });

  const parsed = await chatWithAiAssist([{ role: 'user', content: 'CD paid February' }]);

  assert.equal(parsed.tasks.length, 1);
  assert.equal(parsed.tasks[0].intent, 'record_payments');
  assert.equal(parsed.intent, 'record_payments');
});

test('chatWithAiAssist rejects when any task has an invalid intent', async () => {
  mockGeminiJson({
    tasks: [
      { intent: 'record_payments', reply: null, entries: [] },
      { intent: 'delete_everything', reply: null, entries: [] },
    ],
  });

  await assert.rejects(
    chatWithAiAssist([{ role: 'user', content: 'pay and delete' }]),
    (err) => err.statusCode === 502
  );
});

test('sortAiAssistTasks runs registrations before payments/dues, stable otherwise', () => {
  const sorted = sortAiAssistTasks([
    { intent: 'record_payments' },
    { intent: 'chat' },
    { intent: 'register_members' },
    { intent: 'update_dues_status' },
    { intent: 'clarify' },
  ]);

  assert.deepEqual(
    sorted.map((t) => t.intent),
    ['register_members', 'record_payments', 'update_dues_status', 'chat', 'clarify']
  );
});
