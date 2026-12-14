import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertRoleCanExecuteIntent,
  normalizeChatMessages,
  validateAndPreviewBulkMembers,
  validateAndPreviewBulkPayments,
} from '../src/services/aiAssistService.js';
import { validateMemberBatch } from '../src/services/memberService.js';
import { assertActorCanAssignRole } from '../src/services/governanceService.js';

const TEST_GROUP_ID = '11111111-1111-1111-1111-111111111111';

test('validateAndPreviewBulkPayments flags unknown state codes and invalid months safely', async () => {
  const preview = await validateAndPreviewBulkPayments({
    groupId: TEST_GROUP_ID,
    provider: 'test-mock',
    rawEntries: [
      {
        stateCode: 'NONEXISTENT999',
        months: ['2026-01'],
      },
      {
        stateCode: 'TEST001',
        months: ['invalid-month'],
      },
    ],
  });

  assert.equal(preview.provider, 'test-mock');
  assert.equal(preview.summary.totalParsed, 2);
  assert.equal(preview.summary.readyCount, 0);
  assert.equal(preview.summary.errorCount, 2);
  assert.equal(preview.items[0].valid, false);
  assert.match(preview.items[0].errors[0], /not found/i);
  assert.equal(preview.items[1].valid, false);
  assert.match(preview.items[1].errors[0], /Invalid month format/i);
});

test('assertRoleCanExecuteIntent enforces role permissions per AI Assist intent', () => {
  assert.doesNotThrow(() => assertRoleCanExecuteIntent('president', 'register_members'));
  assert.doesNotThrow(() => assertRoleCanExecuteIntent('secretary', 'register_members'));
  assert.throws(
    () => assertRoleCanExecuteIntent('treasurer', 'register_members'),
    (err) => err.statusCode === 403 && /not authorized to register members/i.test(err.message)
  );

  assert.doesNotThrow(() => assertRoleCanExecuteIntent('treasurer', 'record_payments'));
  assert.doesNotThrow(() => assertRoleCanExecuteIntent('payment_recorder', 'record_payments'));
  assert.throws(
    () => assertRoleCanExecuteIntent('secretary', 'record_payments'),
    (err) => err.statusCode === 403 && /not authorized to record payments/i.test(err.message)
  );
});

test('normalizeChatMessages sanitizes history for the chat model', () => {
  assert.deepEqual(normalizeChatMessages(null), []);
  assert.deepEqual(normalizeChatMessages('nope'), []);

  const cleaned = normalizeChatMessages([
    { role: 'assistant', content: 'leading assistant turn is dropped' },
    { role: 'user', content: '  hello  ' },
    { role: 'system', content: 'unsupported role is dropped' },
    { role: 'assistant', content: '' },
    { role: 'assistant', content: 'hi there' },
    { role: 'user', content: 42 },
    null,
    { role: 'user', content: 'and also January' },
  ]);

  assert.deepEqual(cleaned, [
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi there' },
    { role: 'user', content: 'and also January' },
  ]);

  const longHistory = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `message ${i}`,
  }));
  const trimmed = normalizeChatMessages(longHistory);
  assert.equal(trimmed.length, 20);
  assert.equal(trimmed[0].content, 'message 10');
});

test('validateMemberBatch enforces allowed values and State Code letter match', () => {
  assert.equal(validateMemberBatch('a1', 'AB/26A/0556'), 'A1');
  assert.equal(validateMemberBatch('B1', 'AB/26B1/0552'), 'B1');
  assert.equal(validateMemberBatch('', 'AB/26A/0556'), null);
  assert.equal(validateMemberBatch(undefined, 'AB/26A/0556'), null);
  assert.throws(
    () => validateMemberBatch('B1', 'AB/26A/0556'),
    (err) => err.statusCode === 400 && /does not match the batch letter A/.test(err.message)
  );
  assert.throws(
    () => validateMemberBatch('D1', 'AB/26A/0556'),
    (err) => err.statusCode === 400 && /Invalid batch/.test(err.message)
  );
});

test('assertActorCanAssignRole enforces who may assign each system role', () => {
  const ok = (actorRole, role, isPlatformAdmin = false) =>
    assert.doesNotThrow(() => assertActorCanAssignRole({ actorRole, actorIsPlatformAdmin: isPlatformAdmin, role }));
  const denied = (actorRole, role, isPlatformAdmin = false) =>
    assert.throws(
      () => assertActorCanAssignRole({ actorRole, actorIsPlatformAdmin: isPlatformAdmin, role }),
      (err) => err.statusCode === 403
    );

  // Platform Admin: everything, including admin itself.
  ok('president', 'admin', true);
  ok('president', 'president', true);
  // Admin: president + VP + below, but not admin.
  ok('admin', 'president');
  ok('admin', 'vice_president');
  ok('admin', 'pro');
  denied('admin', 'admin');
  // President: VP and below (not pro), never president/admin.
  ok('president', 'vice_president');
  ok('president', 'secretary');
  ok('president', 'treasurer');
  ok('president', 'payment_recorder');
  ok('president', 'pro');
  ok('president', 'viewer');
  denied('president', 'president');
  denied('president', 'admin');
  // Vice President and every other non-assigner role: nothing, not even viewer.
  for (const actorRole of ['vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer']) {
    for (const role of ['admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer']) {
      denied(actorRole, role);
    }
  }
  // No role selected: position assignment is rejected outright.
  assert.throws(
    () => assertActorCanAssignRole({ actorRole: 'admin', role: null }),
    (err) => err.statusCode === 400 && /must be selected/.test(err.message)
  );
  assert.throws(
    () => assertActorCanAssignRole({ actorRole: 'admin', role: 'bogus' }),
    (err) => err.statusCode === 400 && /Invalid system role/.test(err.message)
  );
});

test('validateAndPreviewBulkMembers catches missing fields, bad dates, and intra-batch duplicates', async () => {
  const preview = await validateAndPreviewBulkMembers({
    groupId: TEST_GROUP_ID,
    rawEntries: [
      {
        stateCode: 'ZZ/26A/9901',
        callUpNumber: 'NYSC/TST/2026/990001',
        fullName: 'First New Member',
        phoneNumber: '08011110001',
        joinedOn: '2026-04-01',
        serviceEndDate: '2027-03-31',
        batch: 'A1',
      },
      {
        stateCode: 'ZZ/26A/9901',
        callUpNumber: 'NYSC/TST/2026/990001',
        fullName: 'Duplicate Member',
        phoneNumber: '08011110002',
        joinedOn: '2026-04-01',
        serviceEndDate: '2026-03-01',
        batch: 'A2',
      },
      {
        stateCode: '',
        callUpNumber: '',
        fullName: '',
        phoneNumber: '',
        joinedOn: 'bad-date',
        serviceEndDate: '',
      },
    ],
  });

  assert.equal(preview.summary.totalParsed, 3);
  assert.equal(preview.summary.readyCount, 1);
  assert.equal(preview.summary.errorCount, 2);
  assert.equal(preview.items[0].valid, true);
  assert.equal(preview.items[1].valid, false);
  assert.ok(preview.items[1].errors.some((e) => /Duplicate State Code/i.test(e)));
  assert.ok(preview.items[1].errors.some((e) => /Duplicate Call-up Number/i.test(e)));
  assert.ok(preview.items[1].errors.some((e) => /cannot precede/i.test(e)));
  assert.equal(preview.items[2].valid, false);
  assert.ok(preview.items[2].errors.some((e) => /Missing State Code/i.test(e)));
});
