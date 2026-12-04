import { supabase } from '../config/supabase.js';

// Convert naira into integer kobo.
function toKobo(value, fieldName) {
  const amount = String(value).trim();

  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
    throw new Error(`${fieldName} must be a valid amount with up to 2 decimal places.`);
  }

  const [naira, kobo = ''] = amount.split('.');

  return BigInt(naira) * 100n + BigInt(kobo.padEnd(2, '0'));
}

// Convert integer kobo back into a decimal string.
function fromKobo(kobo) {
  const naira = kobo / 100n;
  const remainingKobo = String(kobo % 100n).padStart(2, '0');

  return `${naira}.${remainingKobo}`;
}

export async function recordPayment({
  groupId,
  stateCode,
  amountReceived,
  paymentMethod,
  reference,
  notes,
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
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, cds_group_id, status')
    .eq('member_id', member.id)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership) {
    throw new Error('Member does not belong to this CDS group.');
  }

  // 6. Validate allocation structure.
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

  // 7. Ensure allocations do not exceed the payment.
  if (totalAllocatedKobo > receivedKobo) {
    throw new Error('Total allocations cannot exceed the amount received.');
  }

  // 8. Validate obligations, if allocations were provided.
  if (normalizedAllocations.length > 0) {
    const { data: obligations, error: obligationError } = await supabase
      .from('payment_obligations')
      .select('id, membership_id, amount_due')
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

      const outstandingKobo = toKobo(obligation.amount_due, 'Obligation amount') - alreadyPaidKobo;

      if (allocation.amountKobo > outstandingKobo) {
        throw new Error(`Allocation exceeds outstanding balance for obligation ${obligation.id}.`);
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
