import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { executeAiChatTool } from '../src/services/aiChatToolsService.js';
import { buildAiChatAnswerSystemPrompt } from '../src/services/aiProviderService.js';

const TEST_GROUP_ID = '11111111-1111-1111-1111-111111111111';

test('answer prompt requires verification, name resolution, exhaustive lists, objection re-checks, and honest unavailable-data handling', () => {
  const prompt = buildAiChatAnswerSystemPrompt({});

  assert.match(prompt, /VERIFY BEFORE ANSWERING/);
  assert.match(prompt, /NAME RESOLUTION/);
  assert.match(prompt, /EXHAUSTIVE LISTS/);
  assert.match(prompt, /OBJECTIONS AND CORRECTIONS/);
  assert.match(prompt, /UNAVAILABLE DATA/);
  assert.match(prompt, /re-run the relevant tool/);
  assert.match(prompt, /never guess which member/i);
});

test('get_consistent_defaulters intersects defaulters across the window', async () => {
  const result = await executeAiChatTool({
    groupId: TEST_GROUP_ID,
    name: 'get_consistent_defaulters',
    args: { months: 1, endMonth: '2026-01' },
  });

  assert.equal(result.months.length, 1);
  assert.ok(Array.isArray(result.members));
  for (const member of result.members) {
    assert.equal(member.months.length, 1);
    assert.equal(member.months[0].month, '2026-01');
  }
});

test('get_top_outstanding returns members sorted by outstanding desc', async () => {
  const result = await executeAiChatTool({
    groupId: TEST_GROUP_ID,
    name: 'get_top_outstanding',
    args: { limit: 5 },
  });

  assert.ok(Array.isArray(result.members));
  for (let i = 1; i < result.members.length; i++) {
    assert.ok(
      Number(result.members[i - 1].outstandingBalance) >=
        Number(result.members[i].outstandingBalance)
    );
  }
});

test('get_member_obligations returns obligation IDs for a known test member', async () => {
  const result = await executeAiChatTool({
    groupId: TEST_GROUP_ID,
    name: 'get_member_obligations',
    args: { stateCode: 'TEST002' },
  });

  assert.ok(Array.isArray(result.obligations));
  for (const obligation of result.obligations) {
    assert.equal(typeof obligation.obligationId, 'string');
  }
});
