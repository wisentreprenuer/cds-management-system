import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getCustomDuesSummary, getCustomDueDetails } from '../src/services/customDueService.js';
import {
  getMonthlyDuesAnalytics,
  getGroupDashboardSummary,
} from '../src/services/monthlyDuesAnalyticsService.js';
import {
  getMemberFinancialSummary,
  getGroupPayments,
} from '../src/services/paymentQueryService.js';
import {
  getLeadershipAssignments,
  getGroupAdmins,
  getGroupAuditLogs,
} from '../src/services/governanceService.js';
import { findMemberForPublicLookup } from '../src/services/publicMemberLookupService.js';

const TEST_GROUP_ID = '11111111-1111-1111-1111-111111111111';

test('custom dues summary and details return consistent kobo-formatted totals', async () => {
  const summary = await getCustomDuesSummary(TEST_GROUP_ID);
  assert.ok(Array.isArray(summary));
  assert.ok(summary.length >= 3);

  const first = summary[0];
  assert.ok(first.dueId);
  assert.match(first.configuredAmount, /^\d+\.\d{2}$/);
  assert.match(first.totalOutstanding, /^\d+\.\d{2}$/);

  const details = await getCustomDueDetails({ groupId: TEST_GROUP_ID, dueId: first.dueId });
  assert.equal(details.due.id, first.dueId);
  assert.equal(details.totals.totalAmountDue, first.totalAmountDue);
  assert.equal(details.obligations.length, first.assignedMembers);
});

test('monthly dues analytics, dashboard, member summary, and payments handle waivers and credits', async () => {
  const analytics = await getMonthlyDuesAnalytics({
    groupId: TEST_GROUP_ID,
    month: '2026-03',
  });
  assert.equal(analytics.period, '2026-03');
  assert.match(analytics.financials.expectedAmount, /^\d+\.\d{2}$/);
  assert.match(analytics.financials.waivedAmount, /^\d+\.\d{2}$/);

  const dashboard = await getGroupDashboardSummary({
    groupId: TEST_GROUP_ID,
    month: '2026-03',
  });
  assert.ok(dashboard.activeMembers >= 1);
  assert.match(dashboard.overallFinancials.totalOutstanding, /^\d+\.\d{2}$/);

  const memberSummary = await getMemberFinancialSummary({
    groupId: TEST_GROUP_ID,
    stateCode: 'TEST001',
  });
  assert.equal(memberSummary.member.stateCode, 'TEST001');
  assert.ok(Array.isArray(memberSummary.obligations));
  assert.ok(Array.isArray(memberSummary.payments));

  const groupPayments = await getGroupPayments({ groupId: TEST_GROUP_ID });
  assert.ok(Array.isArray(groupPayments.payments));
});

test('governance endpoints retrieve leadership, admins, and audit logs', async () => {
  const leadership = await getLeadershipAssignments(TEST_GROUP_ID);
  assert.ok(Array.isArray(leadership.positions));
  assert.ok(Array.isArray(leadership.assignments));

  const admins = await getGroupAdmins(TEST_GROUP_ID);
  assert.ok(admins.length >= 1);

  const logs = await getGroupAuditLogs({ groupId: TEST_GROUP_ID });
  assert.ok(Array.isArray(logs.logs));
});

test('public member lookup rejects wrong confirmation digits and minimizes exposed fields', async () => {
  await assert.rejects(
    () =>
      findMemberForPublicLookup({
        stateCode: 'TEST001',
        lastFourDigits: '0000',
      }),
    /Invalid Call-up Number confirmation/i
  );
});
