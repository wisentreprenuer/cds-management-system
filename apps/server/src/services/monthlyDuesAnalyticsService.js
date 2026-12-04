import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function getMonthlyDuesAnalytics({ groupId, month, status, page = 1, limit = 20 }) {
  // Status of members with dues obligation
  const allowedStatuses = ['paid', 'partially_paid', 'unpaid'];

  // Validate Status
  if (status && !allowedStatuses.includes(status)) {
    throw new Error('Invalid payment status filter.');
  }

  // 1. Validate input.
  if (!groupId || !month) {
    throw new Error('Group ID and month are required.');
  }

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Month must use the YYYY-MM format.');
  }

  // Pagination and Limit per page
  page = Number(page);
  limit = Number(limit);

  if (!Number.isInteger(page) || page < 1) {
    throw new Error('Page must be a positive integer.');
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Limit must be between 1 and 100.');
  }

  const billingPeriod = `${month}-01`;

  // 2. Retrieve monthly obligations for this group and month.
  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
                id,
                membership_id,
                amount_due,
                dues!inner (
                    due_type
                ),
                memberships!inner (
                    cds_group_id,
                    members!inner (
                        state_code
                    )
                )
            `
    )
    .eq('billing_period', billingPeriod)
    .eq('dues.due_type', 'monthly')
    .eq('memberships.cds_group_id', groupId);

  if (obligationError) throw obligationError;

  // 3. Retrieve allocations against these obligations.
  const obligationIds = obligations.map((item) => item.id);

  let allocations = [];

  if (obligationIds.length > 0) {
    const { data, error } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (error) throw error;

    allocations = data;
  }

  // 4. Calculate financial totals and member compliance.
  let expectedKobo = 0n;
  let collectedKobo = 0n;

  let fullyPaidMembers = 0;
  let partiallyPaidMembers = 0;
  let unpaidMembers = 0;

  for (const obligation of obligations) {
    const amountDueKobo = toKobo(obligation.amount_due);

    const amountPaidKobo = allocations
      .filter((item) => item.obligation_id === obligation.id)
      .reduce((total, item) => total + toKobo(item.amount_allocated), 0n);

    expectedKobo += amountDueKobo;
    collectedKobo += amountPaidKobo;

    if (amountPaidKobo === amountDueKobo) {
      fullyPaidMembers++;
    } else if (amountPaidKobo > 0n) {
      partiallyPaidMembers++;
    } else {
      unpaidMembers++;
    }
  }

  // 5. Calculate outstanding balance.
  const outstandingKobo = expectedKobo - collectedKobo;
  const collectionRate =
    expectedKobo === 0n ? 0 : Number((collectedKobo * 10000n) / expectedKobo) / 100;

  // 6. Calculate compliance percentages.
  const eligibleMembers = obligations.length;

  const calculatePercentage = (count) => {
    if (eligibleMembers === 0) return 0;

    return Number(((count / eligibleMembers) * 100).toFixed(2));
  };

  // Member Breakdown
  const memberBreakdown = obligations.map((obligation) => {
    const amountDueKobo = toKobo(obligation.amount_due);

    const amountPaidKobo = allocations
      .filter((item) => item.obligation_id === obligation.id)
      .reduce((total, item) => total + toKobo(item.amount_allocated), 0n);

    const outstandingKobo = amountDueKobo - amountPaidKobo;

    return {
      stateCode: obligation.memberships.members.state_code,
      amountDue: fromKobo(amountDueKobo),
      amountPaid: fromKobo(amountPaidKobo),
      outstandingBalance: fromKobo(outstandingKobo),
      status: outstandingKobo === 0n ? 'paid' : amountPaidKobo > 0n ? 'partially_paid' : 'unpaid',
    };
  });

  // Filter Members
  const filteredMembers = status
    ? memberBreakdown.filter((member) => member.status === status)
    : memberBreakdown;

  const totalMembers = filteredMembers.length;

  const totalPages = Math.ceil(totalMembers / limit);

  const startIndex = (page - 1) * limit;

  const paginatedMembers = filteredMembers.slice(startIndex, startIndex + limit);

  return {
    period: month,
    members: paginatedMembers,

    pagination: {
      currentPage: page,
      limit,
      totalMembers,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },

    financials: {
      expectedAmount: fromKobo(expectedKobo),
      collectedAmount: fromKobo(collectedKobo),
      outstandingAmount: fromKobo(outstandingKobo),
      collectionRate,
    },

    compliance: {
      eligibleMembers,
      fullyPaidMembers,
      partiallyPaidMembers,
      unpaidMembers,

      complianceRate: calculatePercentage(fullyPaidMembers),
      partialComplianceRate: calculatePercentage(partiallyPaidMembers),
      nonComplianceRate: calculatePercentage(unpaidMembers),
    },
  };
}
