import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateMonthlyDefaulters } from '../src/services/monthlyDuesAnalyticsService.js';
import { toKobo } from '../src/utils/money.js';

function obligation(overrides) {
  return {
    id: overrides.id,
    membership_id: overrides.membershipId,
    billing_period: overrides.billingPeriod ?? null,
    due_date: overrides.dueDate ?? null,
    amount_due: overrides.amountDue,
    amount_waived: overrides.amountWaived ?? '0.00',
    dues: { name: overrides.dueName, due_type: overrides.dueType },
    memberships: {
      cds_group_id: 'group-1',
      members: { state_code: overrides.stateCode, full_name: overrides.fullName },
    },
  };
}

test('aggregateMonthlyDefaulters sums monthly + other obligations per member for the month', () => {
  const obligations = [
    obligation({
      id: 'obl-1',
      membershipId: 'm-a',
      dueName: 'Monthly Dues',
      dueType: 'monthly',
      billingPeriod: '2026-01-01',
      amountDue: '2000.00',
      stateCode: 'AB/26A/0556',
      fullName: 'Adaeze Obi',
    }),
    obligation({
      id: 'obl-2',
      membershipId: 'm-a',
      dueName: 'Excursion Levy',
      dueType: 'custom',
      dueDate: '2026-01-15',
      amountDue: '1500.00',
      stateCode: 'AB/26A/0556',
      fullName: 'Adaeze Obi',
    }),
    // Fully waived monthly obligation — not a defaulter.
    obligation({
      id: 'obl-3',
      membershipId: 'm-b',
      dueName: 'Monthly Dues',
      dueType: 'monthly',
      billingPeriod: '2026-01-01',
      amountDue: '2000.00',
      amountWaived: '2000.00',
      stateCode: 'CD/26B/1234',
      fullName: 'Tunde Bello',
    }),
    // Fully paid monthly obligation — not a defaulter.
    obligation({
      id: 'obl-4',
      membershipId: 'm-c',
      dueName: 'Monthly Dues',
      dueType: 'monthly',
      billingPeriod: '2026-01-01',
      amountDue: '2000.00',
      stateCode: 'EF/26C/9999',
      fullName: 'Chiamaka Eze',
    }),
    obligation({
      id: 'obl-5',
      membershipId: 'm-d',
      dueName: 'Project Dues',
      dueType: 'custom',
      dueDate: '2026-01-20',
      amountDue: '1000.00',
      stateCode: 'GH/26A/7777',
      fullName: 'Bala Musa',
    }),
  ];

  const paidByObligation = new Map([
    ['obl-2', toKobo('500.00')],
    ['obl-4', toKobo('2000.00')],
  ]);

  const members = aggregateMonthlyDefaulters(obligations, paidByObligation);

  assert.equal(members.length, 2);

  // Sorted by full name: Adaeze Obi before Bala Musa.
  assert.equal(members[0].fullName, 'Adaeze Obi');
  assert.equal(members[0].outstandingBalance, '3000.00'); // 2000 monthly + (1500 - 500) custom
  assert.equal(members[0].status, 'partially_paid'); // paid part of the custom due
  assert.equal(members[0].obligations.length, 2);
  assert.equal(members[0].obligations[1].dueName, 'Excursion Levy');

  assert.equal(members[1].fullName, 'Bala Musa');
  assert.equal(members[1].outstandingBalance, '1000.00');
  assert.equal(members[1].status, 'unpaid');
});
