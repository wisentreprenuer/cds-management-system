import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function getMonthlyDuesAnalytics({ groupId, month, status, page = 1, limit = 20 }) {
  // Status of members with dues obligation
  const allowedStatuses = ['paid', 'partially_paid', 'unpaid', 'waived'];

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
                amount_waived,
                dues!inner (
                    due_type
                ),
                memberships!inner (
                    cds_group_id,
                    members!inner (
                        state_code,
                        full_name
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

  const paidByObligation = new Map();

  if (obligationIds.length > 0) {
    const { data, error } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (error) throw error;

    for (const item of data || []) {
      const prev = paidByObligation.get(item.obligation_id) ?? 0n;
      paidByObligation.set(item.obligation_id, prev + toKobo(item.amount_allocated));
    }
  }

  // 4. Calculate financial totals and member compliance.
  let expectedKobo = 0n;
  let collectedKobo = 0n;
  let waivedKobo = 0n;

  let fullyPaidMembers = 0;
  let partiallyPaidMembers = 0;
  let unpaidMembers = 0;
  let waivedMembers = 0;

  for (const obligation of obligations) {
    const amountDueKobo = toKobo(obligation.amount_due);
    const amountWaivedKobo = toKobo(obligation.amount_waived ?? 0);
    const amountPaidKobo = paidByObligation.get(obligation.id) ?? 0n;

    const obligationOutstandingKobo = amountDueKobo - amountPaidKobo - amountWaivedKobo;

    expectedKobo += amountDueKobo;
    collectedKobo += amountPaidKobo;
    waivedKobo += amountWaivedKobo;

    if (obligationOutstandingKobo <= 0n) {
      if (amountPaidKobo === 0n) {
        waivedMembers++;
      } else {
        fullyPaidMembers++;
      }
    } else if (amountPaidKobo > 0n) {
      partiallyPaidMembers++;
    } else {
      unpaidMembers++;
    }
  }

  // 5. Calculate outstanding balance.
  const netExpectedKobo = expectedKobo - waivedKobo;
  const outstandingKobo = netExpectedKobo - collectedKobo;
  const collectionRate =
    netExpectedKobo <= 0n ? 0 : Number((collectedKobo * 10000n) / netExpectedKobo) / 100;

  // 6. Calculate compliance percentages.
  const eligibleMembers = obligations.length;

  const calculatePercentage = (count) => {
    if (eligibleMembers === 0) return 0;

    return Number(((count / eligibleMembers) * 100).toFixed(2));
  };

  // Member Breakdown
  const memberBreakdown = obligations.map((obligation) => {
    const amountDueKobo = toKobo(obligation.amount_due);
    const amountWaivedKobo = toKobo(obligation.amount_waived ?? 0);
    const amountPaidKobo = paidByObligation.get(obligation.id) ?? 0n;

    const itemOutstandingKobo = amountDueKobo - amountPaidKobo - amountWaivedKobo;

    let obligationStatus;
    if (itemOutstandingKobo <= 0n) {
      obligationStatus = amountPaidKobo === 0n ? 'waived' : 'paid';
    } else if (amountPaidKobo > 0n) {
      obligationStatus = 'partially_paid';
    } else {
      obligationStatus = 'unpaid';
    }

    return {
      stateCode: obligation.memberships.members.state_code,
      fullName: obligation.memberships.members.full_name,
      amountDue: fromKobo(amountDueKobo),
      amountPaid: fromKobo(amountPaidKobo),
      amountWaived: fromKobo(amountWaivedKobo),
      outstandingBalance: fromKobo(itemOutstandingKobo < 0n ? 0n : itemOutstandingKobo),
      status: obligationStatus,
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
      expectedAmount: fromKobo(netExpectedKobo < 0n ? 0n : netExpectedKobo),
      waivedAmount: fromKobo(waivedKobo),
      collectedAmount: fromKobo(collectedKobo),
      outstandingAmount: fromKobo(outstandingKobo < 0n ? 0n : outstandingKobo),
      collectionRate,
    },

    compliance: {
      eligibleMembers,
      fullyPaidMembers,
      partiallyPaidMembers,
      unpaidMembers,
      waivedMembers,

      complianceRate: calculatePercentage(fullyPaidMembers),
      partialComplianceRate: calculatePercentage(partiallyPaidMembers),
      nonComplianceRate: calculatePercentage(unpaidMembers),
    },
  };
}

export async function getGroupDashboardSummary({ groupId, month }) {
  const targetMonth = month || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) {
    throw new Error('Month must use the YYYY-MM format.');
  }
  const [yearStr, monthStr] = targetMonth.split('-');
  const yearNum = Number(yearStr);
  const monthNum = Number(monthStr);
  const nextYear = monthNum === 12 ? yearNum + 1 : yearNum;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
  const monthStart = `${targetMonth}-01T00:00:00.000Z`;
  const nextMonthStart = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00.000Z`;

  const [
    { count: activeMembersCount, error: activeMembersError },
    monthlyAnalytics,
    { data: rpcFinancials, error: rpcError },
    { data: recentPayments, error: paymentsError },
  ] = await Promise.all([
    supabase
      .from('memberships')
      .select('id', { count: 'exact', head: true })
      .eq('cds_group_id', groupId)
      .eq('status', 'active'),
    getMonthlyDuesAnalytics({ groupId, month: targetMonth, page: 1, limit: 100 }),
    supabase.rpc('get_group_overall_financials', { p_group_id: groupId }),
    supabase
      .from('payments')
      .select(
        `
          id,
          amount_received,
          payment_method,
          reference,
          received_at,
          memberships!inner (
            cds_group_id,
            members!inner (
              state_code,
              full_name
            )
          )
        `
      )
      .eq('memberships.cds_group_id', groupId)
      .gte('received_at', monthStart)
      .lt('received_at', nextMonthStart)
      .order('received_at', { ascending: false }),
  ]);

  if (activeMembersError) throw activeMembersError;
  if (paymentsError) throw paymentsError;

  let overallFinancials;
  let membersWithOutstandingCount = 0;

  if (!rpcError && Array.isArray(rpcFinancials) && rpcFinancials[0]) {
    const row = rpcFinancials[0];
    overallFinancials = {
      totalAmountDue: fromKobo(toKobo(row.total_amount_due ?? 0)),
      totalAmountWaived: fromKobo(toKobo(row.total_amount_waived ?? 0)),
      totalAmountCollected: fromKobo(toKobo(row.total_amount_collected ?? 0)),
      totalOutstanding: fromKobo(toKobo(row.total_outstanding ?? 0)),
    };
    membersWithOutstandingCount = Number(row.members_with_outstanding_dues ?? 0);
  } else {
    // Fallback if RPC migration 013 has not yet been applied
    const { data: allObligations, error: obligationsError } = await supabase
      .from('payment_obligations')
      .select(
        `
          id,
          membership_id,
          amount_due,
          amount_waived,
          memberships!inner (
            cds_group_id
          )
        `
      )
      .eq('memberships.cds_group_id', groupId);

    if (obligationsError) throw obligationsError;

    const obligationIds = (allObligations || []).map((item) => item.id);
    const dashboardPaidByObligation = new Map();

    if (obligationIds.length > 0) {
      const { data, error } = await supabase
        .from('payment_allocations')
        .select('obligation_id, amount_allocated')
        .in('obligation_id', obligationIds);

      if (error) throw error;
      for (const a of data || []) {
        const prev = dashboardPaidByObligation.get(a.obligation_id) ?? 0n;
        dashboardPaidByObligation.set(a.obligation_id, prev + toKobo(a.amount_allocated));
      }
    }

    let totalDueKobo = 0n;
    let totalWaivedKobo = 0n;
    let totalCollectedKobo = 0n;
    const membershipsWithOutstanding = new Set();

    for (const obligation of allObligations || []) {
      const dueKobo = toKobo(obligation.amount_due);
      const waivedKobo = toKobo(obligation.amount_waived ?? 0);
      const paidKobo = dashboardPaidByObligation.get(obligation.id) ?? 0n;

      totalDueKobo += dueKobo;
      totalWaivedKobo += waivedKobo;
      totalCollectedKobo += paidKobo;

      if (dueKobo - paidKobo - waivedKobo > 0n) {
        membershipsWithOutstanding.add(obligation.membership_id);
      }
    }

    const totalNetDueKobo = totalDueKobo - totalWaivedKobo;
    const totalOutstandingKobo = totalNetDueKobo - totalCollectedKobo;

    overallFinancials = {
      totalAmountDue: fromKobo(totalNetDueKobo < 0n ? 0n : totalNetDueKobo),
      totalAmountWaived: fromKobo(totalWaivedKobo),
      totalAmountCollected: fromKobo(totalCollectedKobo),
      totalOutstanding: fromKobo(totalOutstandingKobo < 0n ? 0n : totalOutstandingKobo),
    };
    membersWithOutstandingCount = membershipsWithOutstanding.size;
  }

  return {
    currentMonth: targetMonth,
    activeMembers: activeMembersCount ?? 0,
    membersWithOutstandingDues: membersWithOutstandingCount,
    monthlyPerformance: {
      financials: monthlyAnalytics.financials,
      compliance: monthlyAnalytics.compliance,
    },
    overallFinancials,
    recentPayments: (recentPayments || []).map((payment) => ({
      id: payment.id,
      stateCode: payment.memberships.members.state_code,
      fullName: payment.memberships.members.full_name,
      amountReceived: fromKobo(toKobo(payment.amount_received)),
      paymentMethod: payment.payment_method,
      reference: payment.reference,
      receivedAt: payment.received_at,
    })),
  };
}

export async function getMonthlyDuesPerformance({ groupId }) {
  if (!groupId) {
    throw new Error('Group ID is required.');
  }

  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
        id,
        billing_period,
        amount_due,
        amount_waived,
        dues!inner (
          due_type
        ),
        memberships!inner (
          cds_group_id
        )
      `
    )
    .eq('dues.due_type', 'monthly')
    .eq('memberships.cds_group_id', groupId);

  if (obligationError) throw obligationError;

  const obligationIds = (obligations || []).map((item) => item.id);
  const paidByObligation = new Map();

  if (obligationIds.length > 0) {
    const { data: allocations, error: allocationError } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (allocationError) throw allocationError;

    for (const alloc of allocations || []) {
      const prev = paidByObligation.get(alloc.obligation_id) ?? 0n;
      paidByObligation.set(alloc.obligation_id, prev + toKobo(alloc.amount_allocated));
    }
  }

  const byPeriod = new Map();

  for (const obligation of obligations || []) {
    const period = obligation.billing_period;
    if (!period) continue;

    if (!byPeriod.has(period)) {
      byPeriod.set(period, {
        billingPeriod: period,
        assignedMembers: 0,
        paidMembers: 0,
        waivedMembers: 0,
        unpaidMembers: 0,
        expectedKobo: 0n,
        waivedKobo: 0n,
        collectedKobo: 0n,
      });
    }

    const bucket = byPeriod.get(period);
    const dueKobo = toKobo(obligation.amount_due);
    const waivedKobo = toKobo(obligation.amount_waived ?? 0);
    const paidKobo = paidByObligation.get(obligation.id) ?? 0n;
    const outstandingKobo = dueKobo - paidKobo - waivedKobo;

    bucket.assignedMembers += 1;
    bucket.expectedKobo += dueKobo;
    bucket.waivedKobo += waivedKobo;
    bucket.collectedKobo += paidKobo;

    if (outstandingKobo <= 0n) {
      if (paidKobo === 0n) {
        bucket.waivedMembers += 1;
      } else {
        bucket.paidMembers += 1;
      }
    } else {
      bucket.unpaidMembers += 1;
    }
  }

  return [...byPeriod.values()]
    .sort((a, b) => b.billingPeriod.localeCompare(a.billingPeriod))
    .map((bucket) => {
      const netExpectedKobo = bucket.expectedKobo - bucket.waivedKobo;
      const outstandingKobo = netExpectedKobo - bucket.collectedKobo;
      const collectionRate =
        netExpectedKobo <= 0n
          ? 0
          : Number((bucket.collectedKobo * 10000n) / netExpectedKobo) / 100;

      return {
        billingPeriod: bucket.billingPeriod,
        month: bucket.billingPeriod.slice(0, 7),
        assignedMembers: bucket.assignedMembers,
        paidMembers: bucket.paidMembers,
        waivedMembers: bucket.waivedMembers,
        unpaidMembers: bucket.unpaidMembers,
        totalAmountDue: fromKobo(bucket.expectedKobo),
        totalAmountWaived: fromKobo(bucket.waivedKobo),
        totalAmountCollected: fromKobo(bucket.collectedKobo),
        totalOutstanding: fromKobo(outstandingKobo < 0n ? 0n : outstandingKobo),
        collectionRate,
      };
    });
}

// Aggregates defaulted (outstanding > 0) obligations per member. Pure helper
// (allocations pre-summed per obligation) so month-attribution/summing rules
// are unit-testable without a database.
export function aggregateMonthlyDefaulters(obligations = [], paidByObligation = new Map()) {
  const byMembership = new Map();

  for (const obligation of obligations) {
    const amountDueKobo = toKobo(obligation.amount_due);
    const amountWaivedKobo = toKobo(obligation.amount_waived ?? 0);
    const amountPaidKobo = paidByObligation.get(obligation.id) ?? 0n;
    const outstandingKobo = amountDueKobo - amountPaidKobo - amountWaivedKobo;

    if (outstandingKobo <= 0n) continue;

    const membershipId = obligation.membership_id;
    if (!byMembership.has(membershipId)) {
      byMembership.set(membershipId, {
        stateCode: obligation.memberships?.members?.state_code ?? null,
        fullName: obligation.memberships?.members?.full_name ?? null,
        outstandingKobo: 0n,
        paidKobo: 0n,
        obligations: [],
      });
    }

    const entry = byMembership.get(membershipId);
    entry.outstandingKobo += outstandingKobo;
    entry.paidKobo += amountPaidKobo;
    entry.obligations.push({
      dueName: obligation.dues?.name ?? 'Dues',
      dueType: obligation.dues?.due_type ?? null,
      billingPeriod: obligation.billing_period ?? null,
      dueDate: obligation.due_date ?? null,
      amountDue: fromKobo(amountDueKobo),
      amountPaid: fromKobo(amountPaidKobo),
      amountWaived: fromKobo(amountWaivedKobo),
      outstandingBalance: fromKobo(outstandingKobo),
    });
  }

  return [...byMembership.values()]
    .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')))
    .map((entry) => ({
      stateCode: entry.stateCode,
      fullName: entry.fullName,
      status: entry.paidKobo > 0n ? 'partially_paid' : 'unpaid',
      outstandingBalance: fromKobo(entry.outstandingKobo),
      amountPaid: fromKobo(entry.paidKobo),
      obligations: entry.obligations,
    }));
}

// All members with defaulted obligations attributed to `month` (YYYY-MM):
// monthly dues via billing_period, plus any other obligations (e.g. custom
// dues) whose due_date falls in that month. Outstanding amounts are summed
// per member across all of their defaulted obligations for the month.
export async function getMonthlyDefaulters({ groupId, month }) {
  if (!groupId || !month) {
    const err = new Error('Group ID and month are required.');
    err.statusCode = 400;
    throw err;
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    const err = new Error('Month must use the YYYY-MM format.');
    err.statusCode = 400;
    throw err;
  }

  const [yearStr, monthStr] = month.split('-');
  const nextYear = Number(monthStr) === 12 ? Number(yearStr) + 1 : Number(yearStr);
  const nextMonth = Number(monthStr) === 12 ? 1 : Number(monthStr) + 1;
  const monthStart = `${month}-01`;
  const nextMonthStart = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  const billingPeriod = monthStart;

  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
        id,
        membership_id,
        billing_period,
        due_date,
        amount_due,
        amount_waived,
        dues!inner (
            name,
            due_type
        ),
        memberships!inner (
            cds_group_id,
            members!inner (
                state_code,
                full_name
            )
        )
      `
    )
    .eq('memberships.cds_group_id', groupId)
    .or(
      `billing_period.eq.${billingPeriod},and(due_date.gte.${monthStart},due_date.lt.${nextMonthStart})`
    );

  if (obligationError) throw obligationError;

  const paidByObligation = new Map();
  const obligationIds = (obligations || []).map((item) => item.id);
  if (obligationIds.length > 0) {
    const { data, error } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (error) throw error;

    for (const item of data || []) {
      const prev = paidByObligation.get(item.obligation_id) ?? 0n;
      paidByObligation.set(item.obligation_id, prev + toKobo(item.amount_allocated));
    }
  }

  const members = aggregateMonthlyDefaulters(obligations || [], paidByObligation);
  const totalOutstandingKobo = members.reduce(
    (sum, m) => sum + toKobo(m.outstandingBalance),
    0n
  );

  return {
    period: month,
    totalDefaulters: members.length,
    totalOutstanding: fromKobo(totalOutstandingKobo),
    members,
  };
}
