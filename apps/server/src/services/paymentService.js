import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function recordPayment({
  groupId,
  stateCode,
  amountReceived,
  paymentMethod,
  reference,
  notes = null,
  recordedBy,
  allocations = [],
}) {
  // 1. Validate basic information.
  if (!stateCode || !stateCode.trim()) {
    throw new Error('Member State Code is required.');
  }

  if (!groupId || !recordedBy) {
    throw new Error('Group and recording administrator are required.');
  }

  if (!Array.isArray(allocations)) {
    throw new Error('Allocations must be an array.');
  }

  // 2. Validate payment amount.
  const receivedKobo = toKobo(amountReceived, 'Payment amount');

  if (receivedKobo <= 0n) {
    throw new Error('Payment amount must be greater than zero.');
  }

  // 3. Normalize State Code.
  const normalizedStateCode = stateCode.trim().toUpperCase();

  // 4. Find the member.
  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, state_code')
    .eq('state_code', normalizedStateCode)
    .maybeSingle();

  if (memberError) throw memberError;

  if (!member) {
    throw new Error('Corp Member not found.');
  }

  // 5. Verify membership in the specified group.
  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select('id, cds_group_id, status, joined_on')
    .eq('member_id', member.id)
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false });

  if (membershipError) throw membershipError;

  if (!memberships || memberships.length === 0) {
    throw new Error('Member does not belong to this CDS group.');
  }

  const membership = memberships.find((item) => item.status === 'active') ?? memberships[0];

  // 6. Validate allocation structure (full payments only; no unapplied credit).
  if (allocations.length === 0) {
    throw new Error('At least one due must be selected for payment.');
  }

  const obligationIds = allocations.map((allocation) => allocation.obligationId);

  if (
    obligationIds.some((id) => typeof id !== 'string' || !id.trim()) ||
    new Set(obligationIds).size !== obligationIds.length
  ) {
    throw new Error('Invalid or duplicate obligation IDs.');
  }

  let totalAllocatedKobo = 0n;

  const normalizedAllocations = allocations.map((allocation) => {
    const amountKobo = toKobo(allocation.amount, 'Allocation amount');

    if (amountKobo <= 0n) {
      throw new Error('Every allocation must have a positive amount.');
    }

    totalAllocatedKobo += amountKobo;

    return {
      obligationId: allocation.obligationId,
      amountKobo,
    };
  });

  // 7. Ensure allocations match the full payment received (no unapplied credit).
  if (totalAllocatedKobo > receivedKobo) {
    throw new Error('Total allocations cannot exceed the amount received.');
  }

  if (totalAllocatedKobo !== receivedKobo) {
    throw new Error('Amount received must exactly match the total of selected dues.');
  }

  // 8. Validate obligations, if allocations were provided.
  if (normalizedAllocations.length > 0) {
    const { data: obligations, error: obligationError } = await supabase
      .from('payment_obligations')
      .select('id, membership_id, amount_due, amount_waived')
      .eq('membership_id', membership.id)
      .in('id', obligationIds);

    if (obligationError) throw obligationError;

    if (!obligations || obligations.length !== obligationIds.length) {
      throw new Error('One or more obligations do not belong to this member.');
    }

    const { data: existingAllocations, error: allocationError } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (allocationError) throw allocationError;

    // Check each obligation's outstanding balance.
    for (const allocation of normalizedAllocations) {
      const obligation = obligations.find((item) => item.id === allocation.obligationId);

      const alreadyPaidKobo = existingAllocations
        .filter((item) => item.obligation_id === obligation.id)
        .reduce((total, item) => total + toKobo(item.amount_allocated, 'Existing allocation'), 0n);

      const waivedKobo = toKobo(obligation.amount_waived ?? 0, 'Waived amount');
      const outstandingKobo =
        toKobo(obligation.amount_due, 'Obligation amount') - alreadyPaidKobo - waivedKobo;

      if (allocation.amountKobo > outstandingKobo) {
        throw new Error(`Allocation exceeds outstanding balance for obligation ${obligation.id}.`);
      }

      if (allocation.amountKobo !== outstandingKobo) {
        throw new Error('Partial payments are not allowed; each due must be paid in full.');
      }
    }
  }

  // 9. Send the transaction to PostgreSQL.
  const { data, error } = await supabase.rpc('record_cds_payment', {
    p_group_id: groupId,
    p_membership_id: membership.id,
    p_amount_received: fromKobo(receivedKobo),
    p_payment_method: paymentMethod || 'bank_transfer',
    p_reference: reference || null,
    p_notes: notes || null,
    p_recorded_by: recordedBy,
    p_allocations: normalizedAllocations.map((allocation) => ({
      obligation_id: allocation.obligationId,
      amount: fromKobo(allocation.amountKobo),
    })),
  });

  if (error) throw error;

  return data[0];
}
