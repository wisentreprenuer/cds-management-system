// paymentQueryService.js

import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function getMemberFinancialSummary({ groupId, stateCode }) {
  if (!groupId || !stateCode?.trim()) {
    throw new Error('Group ID and State Code are required.');
  }

  const normalizedStateCode = stateCode.trim().toUpperCase();

  // 1. Find the member.
  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, state_code, full_name')
    .eq('state_code', normalizedStateCode)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!member) throw new Error('Corp Member not found.');

  // 2. Find the member's CDS membership.
  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select('id, cds_group_id, status, joined_on, left_on, cleared_at')
    .eq('member_id', member.id)
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false });

  if (membershipError) throw membershipError;

  if (!memberships || memberships.length === 0) {
    throw new Error('Member does not belong to this CDS group.');
  }

  // Prefer the active membership.
  // Otherwise, use the most recently created historical membership.
  const membership = memberships.find((item) => item.status === 'active') ?? memberships[0];

  // 3. Retrieve the member's obligations.
  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
            id,
            due_id,
            billing_period,
            amount_due,
            amount_waived,
            due_date,
            dues (
                name,
                due_type
            )
        `
    )
    .eq('membership_id', membership.id)
    .order('billing_period', { ascending: true, nullsFirst: false });

  if (obligationError) throw obligationError;

  const obligationIds = obligations.map((item) => item.id);

  // 4. Retrieve allocations against those obligations.
  let allocations = [];

  if (obligationIds.length > 0) {
    const { data, error } = await supabase
      .from('payment_allocations')
      .select(
        `
                id,
                obligation_id,
                payment_id,
                amount_allocated,
                payments (
                    received_at,
                    reference
                )
            `
      )
      .in('obligation_id', obligationIds);

    if (error) throw error;

    allocations = data;
  }

  // 5. Calculate obligation balances using integer kobo.
  const obligationSummary = obligations.map((obligation) => {
    const relatedAllocations = allocations.filter(
      (allocation) => allocation.obligation_id === obligation.id
    );

    const amountPaidKobo = relatedAllocations.reduce(
      (total, allocation) => total + toKobo(allocation.amount_allocated),
      0n
    );

    const amountDueKobo = toKobo(obligation.amount_due);
    const amountWaivedKobo = toKobo(obligation.amount_waived);

    const outstandingKobo = amountDueKobo - amountPaidKobo - amountWaivedKobo;

    let status;

    if (outstandingKobo === 0n) {
      status = amountPaidKobo === 0n ? 'waived' : 'paid';
    } else if (amountPaidKobo > 0n) {
      status = 'partially_paid';
    } else {
      status = 'unpaid';
    }

    return {
      id: obligation.id,
      dueName: obligation.dues.name,
      dueType: obligation.dues.due_type,
      billingPeriod: obligation.billing_period,
      dueDate: obligation.due_date,
      amountDue: fromKobo(amountDueKobo),
      amountPaid: fromKobo(amountPaidKobo),
      amountWaived: fromKobo(amountWaivedKobo),
      outstandingBalance: fromKobo(outstandingKobo),
      status,
    };
  });

  // 6. Retrieve the member's payments.
  const { data: payments, error: paymentError } = await supabase
    .from('payments')
    .select(
      `
            id,
            amount_received,
            payment_method,
            reference,
            received_at
        `
    )
    .eq('membership_id', membership.id)
    .order('received_at', { ascending: false });

  if (paymentError) throw paymentError;

  // 7. Calculate unapplied credit for each payment.
  const paymentSummary = payments.map((payment) => {
    const paymentAllocations = allocations.filter(
      (allocation) => allocation.payment_id === payment.id
    );

    const allocatedKobo = paymentAllocations.reduce(
      (total, allocation) => total + toKobo(allocation.amount_allocated),
      0n
    );

    const receivedKobo = toKobo(payment.amount_received);
    const creditKobo = receivedKobo - allocatedKobo;

    return {
      id: payment.id,
      amountReceived: fromKobo(receivedKobo),
      paymentMethod: payment.payment_method,
      reference: payment.reference,
      receivedAt: payment.received_at,
      allocatedAmount: fromKobo(allocatedKobo),
      unappliedCredit: fromKobo(creditKobo),
    };
  });

  return {
    member: {
      stateCode: member.state_code,
      fullName: member.full_name,
      membershipStatus: membership.status,
      clearedAt: membership.cleared_at || null,
    },
    obligations: obligationSummary,
    payments: paymentSummary,
  };
}

export async function getGroupPayments({
  groupId,
  page = 1,
  limit = 20,
  stateCode,
  hasUnappliedCredit = false,
  search = '',
  paymentMethod = '',
}) {
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  let query = supabase
    .from('payments')
    .select(
      `
        id,
        membership_id,
        amount_received,
        payment_method,
        reference,
        received_at,
        created_at,
        memberships!inner (
          id,
          cds_group_id,
          members!inner (
            state_code,
            full_name
          )
        )
      `,
      { count: 'exact' }
    )
    .eq('memberships.cds_group_id', groupId)
    .order('received_at', { ascending: false })
    .order('created_at', { ascending: false });

  if (stateCode && stateCode.trim()) {
    query = query.eq('memberships.members.state_code', stateCode.trim().toUpperCase());
  }

  if (paymentMethod && paymentMethod.trim()) {
    query = query.eq('payment_method', paymentMethod.trim());
  }

  if (search && search.trim()) {
    const term = search.trim().replace(/[%_,()]/g, '');
    if (term) {
      // Match members by state code/name in this group, plus payment reference.
      const { data: memberRows } = await supabase
        .from('members')
        .select('id')
        .or(`state_code.ilike.%${term}%,full_name.ilike.%${term}%`);
      let membershipIds = [];
      if (memberRows?.length) {
        const { data: membershipRows } = await supabase
          .from('memberships')
          .select('id')
          .eq('cds_group_id', groupId)
          .in(
            'member_id',
            memberRows.map((m) => m.id)
          );
        membershipIds = [...new Set((membershipRows || []).map((m) => m.id))];
      }
      query = query.or(
        `reference.ilike.%${term}%${membershipIds.length ? `,membership_id.in.(${membershipIds.join(',')})` : ''}`
      );
    }
  }

  if (!hasUnappliedCredit) {
    query = query.range(start, end);
  }

  const { data: payments, error, count } = await query;

  if (error) throw error;

  const paymentIds = (payments || []).map((p) => p.id);
  let allocations = [];

  if (paymentIds.length > 0) {
    const { data, error: allocError } = await supabase
      .from('payment_allocations')
      .select('payment_id, amount_allocated')
      .in('payment_id', paymentIds);

    if (allocError) throw allocError;
    allocations = data || [];
  }

  let mapped = (payments || []).map((payment) => {
    const allocatedKobo = allocations
      .filter((a) => a.payment_id === payment.id)
      .reduce((sum, a) => sum + toKobo(a.amount_allocated, 'Allocation amount'), 0n);

    const receivedKobo = toKobo(payment.amount_received, 'Payment amount');
    const creditKobo = receivedKobo - allocatedKobo;

    return {
      id: payment.id,
      membershipId: payment.membership_id,
      stateCode: payment.memberships.members.state_code,
      fullName: payment.memberships.members.full_name,
      amountReceived: fromKobo(receivedKobo),
      allocatedAmount: fromKobo(allocatedKobo),
      unappliedCredit: fromKobo(creditKobo < 0n ? 0n : creditKobo),
      paymentMethod: payment.payment_method,
      reference: payment.reference,
      receivedAt: payment.received_at,
    };
  });

  if (hasUnappliedCredit) {
    mapped = mapped.filter((item) => toKobo(item.unappliedCredit, 'Credit') > 0n);
    const totalPayments = mapped.length;
    const totalPages = Math.ceil(totalPayments / limit);
    return {
      payments: mapped.slice(start, start + limit),
      pagination: {
        currentPage: page,
        limit,
        totalPayments,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  const totalPayments = count ?? mapped.length;
  const totalPages = Math.ceil(totalPayments / limit);

  return {
    payments: mapped,
    pagination: {
      currentPage: page,
      limit,
      totalPayments,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getPaymentDetails({ groupId, paymentId }) {
  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .select(
      `
        id,
        membership_id,
        amount_received,
        payment_method,
        reference,
        recorded_by,
        received_at,
        created_at,
        memberships!inner (
          id,
          cds_group_id,
          status,
          members!inner (
            state_code,
            full_name
          )
        )
      `
    )
    .eq('id', paymentId)
    .eq('memberships.cds_group_id', groupId)
    .maybeSingle();

  if (paymentError) throw paymentError;

  if (!payment) {
    const err = new Error('Payment not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const [{ data: allocations, error: allocError }, { data: recorder }] = await Promise.all([
    supabase
      .from('payment_allocations')
      .select(
        `
          id,
          obligation_id,
          amount_allocated,
          created_at,
          payment_obligations!inner (
            id,
            billing_period,
            due_date,
            amount_due,
            amount_waived,
            dues!inner (
              name,
              due_type
            )
          )
        `
      )
      .eq('payment_id', paymentId)
      .order('created_at', { ascending: true }),
    supabase.from('profiles').select('full_name').eq('id', payment.recorded_by).maybeSingle(),
  ]);

  if (allocError) throw allocError;

  const receivedKobo = toKobo(payment.amount_received, 'Payment amount');
  let allocatedKobo = 0n;

  const mappedAllocations = (allocations || []).map((alloc) => {
    const amtKobo = toKobo(alloc.amount_allocated, 'Allocation amount');
    allocatedKobo += amtKobo;
    return {
      id: alloc.id,
      obligationId: alloc.obligation_id,
      dueName: alloc.payment_obligations.dues.name,
      dueType: alloc.payment_obligations.dues.due_type,
      billingPeriod: alloc.payment_obligations.billing_period,
      dueDate: alloc.payment_obligations.due_date,
      amountDue: fromKobo(toKobo(alloc.payment_obligations.amount_due, 'Due amount')),
      amountAllocated: fromKobo(amtKobo),
      createdAt: alloc.created_at,
    };
  });

  const creditKobo = receivedKobo - allocatedKobo;

  return {
    id: payment.id,
    membershipId: payment.membership_id,
    stateCode: payment.memberships.members.state_code,
    fullName: payment.memberships.members.full_name,
    membershipStatus: payment.memberships.status,
    amountReceived: fromKobo(receivedKobo),
    allocatedAmount: fromKobo(allocatedKobo),
    unappliedCredit: fromKobo(creditKobo < 0n ? 0n : creditKobo),
    paymentMethod: payment.payment_method,
    reference: payment.reference,
    recordedByName: recorder?.full_name ?? null,
    receivedAt: payment.received_at,
    createdAt: payment.created_at,
    allocations: mappedAllocations,
  };
}
