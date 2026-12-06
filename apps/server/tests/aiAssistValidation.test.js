import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertRoleCanExecuteIntent,
  validateAndPreviewBulkMembers,
  validateAndPreviewBulkPayments,
} from '../src/services/aiAssistService.js';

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
      },
      {
        stateCode: 'ZZ/26A/9901',
        callUpNumber: 'NYSC/TST/2026/990001',
        fullName: 'Duplicate Member',
        phoneNumber: '08011110002',
        joinedOn: '2026-04-01',
        serviceEndDate: '2026-03-01',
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
