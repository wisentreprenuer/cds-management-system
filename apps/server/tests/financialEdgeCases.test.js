import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { recordPayment } from '../src/services/paymentService.js';
import { allocatePaymentCredit } from '../src/services/paymentAllocationService.js';

const TEST_GROUP_ID = '11111111-1111-1111-1111-111111111111';
const DUMMY_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

test('recordPayment rejects zero, negative, and duplicate-allocation payloads before RPC', async () => {
  await assert.rejects(
    () =>
      recordPayment({
        groupId: TEST_GROUP_ID,
        stateCode: 'TEST001',
        amountReceived: 0,
        recordedBy: DUMMY_ACTOR_ID,
      }),
    /greater than zero/i
  );

  await assert.rejects(
    () =>
      recordPayment({
        groupId: TEST_GROUP_ID,
        stateCode: 'TEST001',
        amountReceived: -500,
        recordedBy: DUMMY_ACTOR_ID,
      }),
    /must be valid/i
  );

  await assert.rejects(
    () =>
      recordPayment({
        groupId: TEST_GROUP_ID,
        stateCode: 'TEST001',
        amountReceived: 1000,
        recordedBy: DUMMY_ACTOR_ID,
        allocations: [
          { obligationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', amount: 500 },
          { obligationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', amount: 500 },
        ],
      }),
    /duplicate obligation IDs/i
  );

  await assert.rejects(
    () =>
      recordPayment({
        groupId: TEST_GROUP_ID,
        stateCode: 'TEST001',
        amountReceived: 500,
        recordedBy: DUMMY_ACTOR_ID,
        allocations: [{ obligationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', amount: 600 }],
      }),
    /cannot exceed the amount received/i
  );
});

test('allocatePaymentCredit rejects zero or invalid allocation amounts', async () => {
  await assert.rejects(
    () =>
      allocatePaymentCredit({
        groupId: TEST_GROUP_ID,
        paymentId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        obligationId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        amount: 0,
        recordedBy: DUMMY_ACTOR_ID,
      }),
    /greater than zero/i
  );

  await assert.rejects(
    () =>
      allocatePaymentCredit({
        groupId: TEST_GROUP_ID,
        paymentId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        obligationId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        amount: '100.999',
        recordedBy: DUMMY_ACTOR_ID,
      }),
    /up to 2 decimal places/i
  );
});
