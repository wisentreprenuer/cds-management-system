import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

// Best-effort analytics logging: a failed insert must never fail the lookup.
async function recordPublicLookupEvent(event) {
  try {
    const { error } = await supabase.from('public_lookup_events').insert(event);
    if (error) {
      console.error('Failed to record public lookup event:', error.message);
    }
  } catch (error) {
    console.error('Failed to record public lookup event:', error.message);
  }
}

export async function findMemberForPublicLookup({ stateCode, lastFourDigits, ipHash = null }) {
  const startedAt = performance.now();
  const durationMs = () => Math.round(performance.now() - startedAt);

  if (typeof stateCode !== 'string' || !stateCode.trim()) {
    throw new Error('State Code is required.');
  }

  const normalizedStateCode = stateCode.trim().toUpperCase();

  // 1. Find the member using their State Code.
  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, state_code, call_up_number, full_name')
    .eq('state_code', normalizedStateCode)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!member) {
    await recordPublicLookupEvent({
      state_code: normalizedStateCode,
      lookup_success: false,
      failure_reason: 'not_found',
      duration_ms: durationMs(),
      ip_hash: ipHash,
    });
    throw new Error('Corp Member not found.');
  }

  const actualLastFourDigits = member.call_up_number.slice(-4);

  if (actualLastFourDigits !== lastFourDigits) {
    await recordPublicLookupEvent({
      member_id: member.id,
      state_code: member.state_code,
      lookup_success: false,
      failure_reason: 'invalid_confirmation',
      duration_ms: durationMs(),
      ip_hash: ipHash,
    });
    throw new Error('Invalid Call-up Number confirmation.');
  }

  // 2. Retrieve the member's membership history.
  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select(
      `
        id,
        cds_group_id,
        status,
        joined_on,
        left_on,
        service_end_date,
        cleared_at,
        cds_groups (
          name,
          lgas (
            name,
            states (
              name
            )
          )
        )
      `
    )
    .eq('member_id', member.id)
    .order('joined_on', { ascending: false });

  if (membershipError) throw membershipError;

  if (!memberships || memberships.length === 0) {
    await recordPublicLookupEvent({
      member_id: member.id,
      state_code: member.state_code,
      lookup_success: false,
      failure_reason: 'no_membership',
      duration_ms: durationMs(),
      ip_hash: ipHash,
    });
    throw new Error('No CDS membership found for this member.');
  }

  // 3. Prefer an active membership.
  // Otherwise, use the most recent historical membership.
  const membership = memberships.find((item) => item.status === 'active') ?? memberships[0];

  // 3b. Retrieve any leadership positions held during this membership.
  const { data: leadershipRows, error: leadershipError } = await supabase
    .from('leadership_assignments')
    .select('position, starts_on, ends_on')
    .eq('membership_id', membership.id)
    .order('starts_on', { ascending: false });

  if (leadershipError) throw leadershipError;

  const sortedLeadership = [...(leadershipRows || [])].sort((a, b) => {
    if ((a.ends_on === null) !== (b.ends_on === null)) {
      return a.ends_on === null ? -1 : 1;
    }
    const endCmp = String(b.ends_on || '').localeCompare(String(a.ends_on || ''));
    if (endCmp !== 0) return endCmp;
    return String(b.starts_on || '').localeCompare(String(a.starts_on || ''));
  });

  const latestLeadership = sortedLeadership[0] || null;
  const positionsHeld = latestLeadership
    ? [
        {
          position: latestLeadership.position,
          startsOn: latestLeadership.starts_on,
          endsOn: latestLeadership.ends_on,
          isCurrent: latestLeadership.ends_on === null,
        },
      ]
    : [];

  // 4. Retrieve obligations for the selected membership.
  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
        id,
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

  // 5. Retrieve payment allocations.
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

  // 6. Calculate balances using integer kobo.
  const dues = obligations.map((obligation) => {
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

  // 7. Calculate overall totals.
  const totals = dues.reduce(
    (result, due) => ({
      amountDue: result.amountDue + toKobo(due.amountDue),
      amountPaid: result.amountPaid + toKobo(due.amountPaid),
      amountWaived: result.amountWaived + toKobo(due.amountWaived),
      outstandingBalance: result.outstandingBalance + toKobo(due.outstandingBalance),
    }),
    {
      amountDue: 0n,
      amountPaid: 0n,
      amountWaived: 0n,
      outstandingBalance: 0n,
    }
  );

  await recordPublicLookupEvent({
    member_id: member.id,
    membership_id: membership.id,
    cds_group_id: membership.cds_group_id,
    state_code: member.state_code,
    lookup_success: true,
    failure_reason: null,
    duration_ms: durationMs(),
    ip_hash: ipHash,
    lookup_outcome: totals.outstandingBalance <= 0n ? 'cleared' : 'owing',
  });

  return {
    member: {
      fullName: member.full_name,
      stateCode: member.state_code,
      cdsGroupName: membership.cds_groups?.name ?? null,
      lgaName: membership.cds_groups?.lgas?.name ?? null,
      stateName: membership.cds_groups?.lgas?.states?.name ?? null,
      membershipStatus: membership.status,
      joinedOn: membership.joined_on,
      leftOn: membership.left_on,
      serviceEndDate: membership.service_end_date,
      clearedAt: membership.cleared_at,
      positionsHeld,
    },
    dues,
    totals: {
      amountDue: fromKobo(totals.amountDue),
      amountPaid: fromKobo(totals.amountPaid),
      amountWaived: fromKobo(totals.amountWaived),
      outstandingBalance: fromKobo(totals.outstandingBalance),
    },
  };
}
