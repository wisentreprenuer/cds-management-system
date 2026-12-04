import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndPreviewBulkPayments } from '../src/services/aiBulkPaymentService.js';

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
