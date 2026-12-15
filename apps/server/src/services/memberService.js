import { supabase } from '../config/supabase.js';
import { fromKobo, toKobo } from '../utils/money.js';
import { normalizeCallUpNumber, normalizeFullName } from '../utils/format.js';
import { generateMemberAdvanceMonth } from './monthlyDueService.js';

/**
 * Ensure the group's earliest baseline monthly dues rate covers the new
 * member's joining month so generate_member_monthly_obligations does not fail
 * when a member joined earlier than the group's initial effective_from date.
 */
async function ensureMonthlyRateCoversJoinedDate(groupId, joinedOn) {
  if (!groupId || !joinedOn || !/^\d{4}-\d{2}-\d{2}$/.test(joinedOn)) {
    return;
  }

  const joinedMonthStart = `${joinedOn.slice(0, 7)}-01`;

  const { data: monthlyDue, error: dueError } = await supabase
    .from('dues')
    .select('id')
    .eq('cds_group_id', groupId)
    .eq('due_type', 'monthly')
    .eq('is_active', true)
    .maybeSingle();

  if (dueError || !monthlyDue) return;

  const { data: earliestRate, error: rateError } = await supabase
    .from('due_amount_history')
    .select('id, effective_from')
    .eq('due_id', monthlyDue.id)
    .order('effective_from', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (rateError || !earliestRate) return;

  if (earliestRate.effective_from > joinedMonthStart) {
    const { error: updateError } = await supabase
      .from('due_amount_history')
      .update({ effective_from: joinedMonthStart })
      .eq('id', earliestRate.id);

    if (updateError) throw updateError;
  }
}

export const MEMBER_BATCHES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// The State Code encodes the batch letter (segment 2, e.g. AB/26A/0556 -> A,
// AB/26B1/0552 -> B with stream 1) but usually not the stream number, which
// is captured at registration. Returns the letter, or null if the code does
// not follow the expected pattern.
export function parseStateCodeBatchLetter(stateCode) {
  const match = /^[A-Z]{2}\/\d{2}([A-Z])\d?\//i.exec(String(stateCode || '').trim().toUpperCase());
  return match ? match[1] : null;
}

// Validates/normalizes a batch value for a member. Empty/null clears to
// null (used for existing members whose stream is not yet confirmed).
export function validateMemberBatch(batch, stateCode) {
  if (batch === undefined || batch === null || String(batch).trim() === '') {
    return null;
  }
  const normalized = String(batch).trim().toUpperCase();
  if (!MEMBER_BATCHES.includes(normalized)) {
    const err = new Error(
      `Invalid batch "${batch}". Allowed batches: ${MEMBER_BATCHES.join(', ')}.`
    );
    err.statusCode = 400;
    throw err;
  }
  const letter = parseStateCodeBatchLetter(stateCode);
  if (letter && normalized[0] !== letter) {
    const err = new Error(
      `Batch ${normalized} does not match the batch letter ${letter} in State Code ${stateCode}.`
    );
    err.statusCode = 400;
    throw err;
  }
  return normalized;
}

// Register Members
export async function registerMember({
  stateCode,
  callUpNumber,
  fullName,
  phoneNumber,
  groupId,
  joinedOn,
  serviceEndDate,
  batch,
}) {
  const normalizedStateCode =
    typeof stateCode === 'string' ? stateCode.trim().toUpperCase() : stateCode;
  const normalizedBatch = validateMemberBatch(batch, normalizedStateCode);

  await ensureMonthlyRateCoversJoinedDate(groupId, joinedOn);

  const { data, error } = await supabase.rpc('register_cds_member', {
    p_state_code: normalizedStateCode,
    p_call_up_number: normalizeCallUpNumber(callUpNumber),
    p_registration_number: null,
    p_full_name: normalizeFullName(fullName),
    p_phone_number: typeof phoneNumber === 'string' ? phoneNumber.trim() : phoneNumber,
    p_group_id: groupId,
    p_joined_on: joinedOn,
    p_service_end_date: serviceEndDate,
  });

  if (error) throw error;

  if (normalizedBatch) {
    const { error: batchError } = await supabase
      .from('members')
      .update({ batch: normalizedBatch })
      .eq('state_code', normalizedStateCode);
    if (batchError) throw batchError;
  }

  return data;
}

// Relocate Members
export async function relocateMember({ groupId, membershipId, relocationDate, actorId }) {
  // Confirm that this membership belongs to the requested CDS group.
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) {
    throw membershipError;
  }

  if (!membership) {
    const error = new Error('Membership not found in this CDS group.');
    error.statusCode = 404;
    throw error;
  }

  // Execute the database relocation transaction.
  const { data, error } = await supabase.rpc('mark_membership_relocated', {
    p_membership_id: membershipId,
    p_group_id: groupId,
    p_relocation_date: relocationDate,
    p_actor_id: actorId,
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function updateMemberDetails({
  groupId,
  membershipId,
  stateCode,
  callUpNumber,
  fullName,
  phoneNumber,
  joinedOn,
  serviceEndDate,
  batch,
  actorId,
}) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select(
      `
        id,
        member_id,
        cds_group_id,
        joined_on,
        service_end_date,
        members!inner (
          id,
          state_code,
          call_up_number,
          full_name,
          phone_number
        )
      `
    )
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership) {
    const error = new Error('Membership not found in this CDS group.');
    error.statusCode = 404;
    throw error;
  }

  const effectiveJoinedOn = joinedOn !== undefined ? joinedOn : membership.joined_on;
  const effectiveServiceEndDate =
    serviceEndDate !== undefined ? serviceEndDate : membership.service_end_date;

  if (effectiveServiceEndDate && effectiveJoinedOn && effectiveServiceEndDate < effectiveJoinedOn) {
    const error = new Error('Passing-out date cannot precede the joining date.');
    error.statusCode = 400;
    throw error;
  }

  if (joinedOn !== undefined) {
    await ensureMonthlyRateCoversJoinedDate(groupId, joinedOn);
  }

  const memberUpdates = {};
  if (typeof stateCode === 'string' && stateCode.trim()) {
    memberUpdates.state_code = stateCode.trim().toUpperCase();
  }
  if (typeof callUpNumber === 'string' && callUpNumber.trim()) {
    memberUpdates.call_up_number = normalizeCallUpNumber(callUpNumber);
  }
  if (typeof fullName === 'string' && fullName.trim()) {
    memberUpdates.full_name = normalizeFullName(fullName);
  }
  if (phoneNumber !== undefined) {
    memberUpdates.phone_number =
      typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim() : null;
  }
  if (batch !== undefined) {
    const effectiveStateCode = memberUpdates.state_code ?? membership.members.state_code;
    memberUpdates.batch = validateMemberBatch(batch, effectiveStateCode);
  }

  if (Object.keys(memberUpdates).length > 0) {
    memberUpdates.updated_at = new Date().toISOString();
    const { error: updateMemberError } = await supabase
      .from('members')
      .update(memberUpdates)
      .eq('id', membership.member_id);

    if (updateMemberError) throw updateMemberError;
  }

  const membershipUpdates = {};
  if (joinedOn !== undefined) {
    membershipUpdates.joined_on = joinedOn;
  }
  if (serviceEndDate !== undefined) {
    membershipUpdates.service_end_date = serviceEndDate;
  }

  if (Object.keys(membershipUpdates).length > 0) {
    membershipUpdates.updated_at = new Date().toISOString();

    const { error: updateMembershipError } = await supabase
      .from('memberships')
      .update(membershipUpdates)
      .eq('id', membershipId);

    if (updateMembershipError) throw updateMembershipError;
  }

  if (joinedOn !== undefined && joinedOn !== membership.joined_on) {
    await recalculateMonthlyObligationsForJoinedDate({
      groupId,
      membershipId,
      stateCode: memberUpdates.state_code ?? membership.members.state_code,
      oldJoinedOn: membership.joined_on,
      newJoinedOn: joinedOn,
      serviceEndDate: effectiveServiceEndDate,
      actorId,
    });
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_updated',
    entity_type: 'membership',
    entity_id: membershipId,
    old_values: {
      state_code: membership.members.state_code,
      call_up_number: membership.members.call_up_number,
      full_name: membership.members.full_name,
      phone_number: membership.members.phone_number,
      joined_on: membership.joined_on,
      service_end_date: membership.service_end_date,
    },
    new_values: {
      state_code: memberUpdates.state_code ?? membership.members.state_code,
      call_up_number: memberUpdates.call_up_number ?? membership.members.call_up_number,
      full_name: memberUpdates.full_name ?? membership.members.full_name,
      phone_number:
        'phone_number' in memberUpdates
          ? memberUpdates.phone_number
          : membership.members.phone_number,
      joined_on:
        'joined_on' in membershipUpdates ? membershipUpdates.joined_on : membership.joined_on,
      service_end_date:
        'service_end_date' in membershipUpdates
          ? membershipUpdates.service_end_date
          : membership.service_end_date,
    },
  });

  if (auditError) {
    console.error('Failed to write audit log for member update:', auditError.message);
  }

  return {
    membershipId,
    updated: {
      ...memberUpdates,
      ...membershipUpdates,
    },
  };
}

function nextMonthStr(yyyyMm) {
  const [y, m] = yyyyMm.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)); // m is 1-based, so Date.UTC(y, m, 1) is next month
  return next.toISOString().slice(0, 7);
}

async function recalculateMonthlyObligationsForJoinedDate({
  groupId,
  membershipId,
  stateCode,
  oldJoinedOn,
  newJoinedOn,
  serviceEndDate,
  actorId,
}) {
  const oldMonth = String(oldJoinedOn || '').slice(0, 7);
  const newMonth = String(newJoinedOn || '').slice(0, 7);
  if (!oldMonth || !newMonth || oldMonth === newMonth) return;

  if (newMonth > oldMonth) {
    const newJoinedPeriod = `${newMonth}-01`;
    const { data: earlierObs, error: obErr } = await supabase
      .from('payment_obligations')
      .select('id, billing_period, dues!inner(due_type), payment_allocations(id)')
      .eq('membership_id', membershipId)
      .eq('dues.due_type', 'monthly')
      .lt('billing_period', newJoinedPeriod);

    if (obErr) throw obErr;

    const unpaidIds = (earlierObs || [])
      .filter((ob) => !ob.payment_allocations || ob.payment_allocations.length === 0)
      .map((ob) => ob.id);

    if (unpaidIds.length > 0) {
      const { error: delErr } = await supabase
        .from('payment_obligations')
        .delete()
        .in('id', unpaidIds);

      if (delErr) throw delErr;
    }
    return;
  }

  // Joined date moved earlier: generate any missing monthly obligations up to the current month (capped by serviceEndDate).
  const currentMonth = new Date().toISOString().slice(0, 7);
  const endMonth = serviceEndDate ? String(serviceEndDate).slice(0, 7) : currentMonth;
  const upperMonth = endMonth < currentMonth ? endMonth : currentMonth;

  let cursor = newMonth;
  while (cursor <= upperMonth && cursor < oldMonth) {
    try {
      await generateMemberAdvanceMonth({
        groupId,
        stateCode,
        month: cursor,
        actorId,
      });
    } catch {
      // Ignore months that already exist or cannot be generated
    }
    cursor = nextMonthStr(cursor);
  }
}

export async function clearMember({ groupId, membershipId, actorId }) {
  const { data: membership, error: findError } = await supabase
    .from('memberships')
    .select('id, cds_group_id, status, service_end_date, cleared_at, members!inner(state_code, full_name)')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (findError) throw findError;

  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  if (membership.cleared_at) {
    const err = new Error('This member has already been cleared.');
    err.statusCode = 400;
    throw err;
  }

  if (!['active', 'completed'].includes(membership.status)) {
    const err = new Error(`Cannot clear a member with status "${membership.status}".`);
    err.statusCode = 400;
    throw err;
  }

  if (!membership.service_end_date) {
    const err = new Error('Cannot clear member: passing-out date is not set.');
    err.statusCode = 400;
    throw err;
  }

  const currentMonth = new Date().toISOString().slice(0, 7);
  const passOutMonth = String(membership.service_end_date).slice(0, 7);
  if (currentMonth < passOutMonth) {
    const err = new Error(`Cannot clear member before their passing-out month (${passOutMonth}).`);
    err.statusCode = 400;
    throw err;
  }

  const { data: obligations, error: obError } = await supabase
    .from('payment_obligations')
    .select('id, amount_due, amount_waived, payment_allocations(amount_allocated)')
    .eq('membership_id', membershipId);

  if (obError) throw obError;

  let totalOutstandingKobo = 0n;
  for (const ob of obligations || []) {
    const dueKobo = toKobo(ob.amount_due, 'Obligation amount');
    const waivedKobo = toKobo(ob.amount_waived ?? 0, 'Waived amount');
    const paidKobo = (ob.payment_allocations || []).reduce(
      (sum, a) => sum + toKobo(a.amount_allocated ?? 0, 'Allocated amount'),
      0n
    );
    const remaining = dueKobo - paidKobo - waivedKobo;
    if (remaining > 0n) {
      totalOutstandingKobo += remaining;
    }
  }

  if (totalOutstandingKobo > 0n) {
    const err = new Error(
      `Cannot clear member: ₦${fromKobo(totalOutstandingKobo)} in outstanding dues remains unpaid.`
    );
    err.statusCode = 400;
    throw err;
  }

  const clearedAt = new Date().toISOString();

  const { data: updated, error: updateError } = await supabase
    .from('memberships')
    .update({
      cleared_at: clearedAt,
      cleared_by: actorId,
      updated_at: clearedAt,
    })
    .eq('id', membershipId)
    .select('id, cleared_at, cleared_by')
    .single();

  if (updateError) throw updateError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_cleared',
    entity_type: 'membership',
    entity_id: membershipId,
    new_values: {
      state_code: membership.members?.state_code,
      full_name: membership.members?.full_name,
      cleared_at: clearedAt,
    },
  });

  if (auditError) {
    console.error('Failed to write audit log for member clearance:', auditError.message);
  }

  return updated;
}

export async function waiveMemberObligations({ groupId, membershipId, obligationIds, actorId }) {
  const uniqueIds = [...new Set((obligationIds || []).filter((id) => typeof id === 'string' && id.trim()))];
  if (uniqueIds.length === 0) {
    const err = new Error('Select at least one unpaid obligation to waive.');
    err.statusCode = 400;
    throw err;
  }

  const { data: membership, error: memberError } = await supabase
    .from('memberships')
    .select('id, cds_group_id')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: obligations, error: obError } = await supabase
    .from('payment_obligations')
    .select('id, amount_due, amount_waived, payment_allocations(amount_allocated)')
    .eq('membership_id', membershipId)
    .in('id', uniqueIds);

  if (obError) throw obError;

  const waivedIds = [];
  for (const ob of obligations || []) {
    const dueKobo = toKobo(ob.amount_due, 'Obligation amount');
    const paidKobo = (ob.payment_allocations || []).reduce(
      (sum, a) => sum + toKobo(a.amount_allocated ?? 0, 'Allocated amount'),
      0n
    );
    const currentWaivedKobo = toKobo(ob.amount_waived ?? 0, 'Waived amount');
    const targetWaivedKobo = dueKobo > paidKobo ? dueKobo - paidKobo : 0n;

    if (targetWaivedKobo > currentWaivedKobo) {
      const { error: updateError } = await supabase
        .from('payment_obligations')
        .update({ amount_waived: fromKobo(targetWaivedKobo) })
        .eq('id', ob.id);

      if (updateError) throw updateError;
      waivedIds.push(ob.id);
    }
  }

  if (waivedIds.length > 0 && actorId) {
    const { error: auditError } = await supabase.from('audit_logs').insert({
      cds_group_id: groupId,
      actor_id: actorId,
      action: 'obligations_waived',
      entity_type: 'membership',
      entity_id: membershipId,
      new_values: { obligation_ids: waivedIds },
    });
    if (auditError) {
      console.error('Failed to write audit log for waived obligations:', auditError.message);
    }
  }

  return {
    waivedCount: waivedIds.length,
    obligationIds: waivedIds,
  };
}

export async function updateMemberObligationStatus({
  groupId,
  membershipId,
  obligationId,
  status,
  actorId,
}) {
  const allowedStatuses = ['paid', 'unpaid', 'waived'];
  if (!allowedStatuses.includes(status)) {
    const err = new Error('Status must be one of: paid, unpaid, waived.');
    err.statusCode = 400;
    throw err;
  }

  const { data: membership, error: memberError } = await supabase
    .from('memberships')
    .select('id, cds_group_id, members!inner(state_code, full_name)')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: obligation, error: obError } = await supabase
    .from('payment_obligations')
    .select('id, membership_id, billing_period, due_date, amount_due, amount_waived, dues(name, due_type), payment_allocations(id, amount_allocated)')
    .eq('id', obligationId)
    .eq('membership_id', membershipId)
    .maybeSingle();

  if (obError) throw obError;
  if (!obligation) {
    const err = new Error('Obligation not found for this member.');
    err.statusCode = 404;
    throw err;
  }

  const dueKobo = toKobo(obligation.amount_due, 'Obligation amount');
  const paidKobo = (obligation.payment_allocations || []).reduce(
    (sum, a) => sum + toKobo(a.amount_allocated ?? 0, 'Allocated amount'),
    0n
  );
  const preWaivedKobo = toKobo(obligation.amount_waived ?? 0, 'Waived amount');
  const preOutstandingKobo = dueKobo - paidKobo - preWaivedKobo;
  const previousStatus =
    preOutstandingKobo <= 0n ? (paidKobo === 0n ? 'waived' : 'paid') : paidKobo > 0n ? 'partially_paid' : 'unpaid';

  if (status === 'waived') {
    if ((obligation.payment_allocations || []).length > 0) {
      const { error: delAllocError } = await supabase
        .from('payment_allocations')
        .delete()
        .eq('obligation_id', obligationId);
      if (delAllocError) throw delAllocError;
    }

    const { error: updateError } = await supabase
      .from('payment_obligations')
      .update({ amount_waived: fromKobo(dueKobo) })
      .eq('id', obligationId);
    if (updateError) throw updateError;
  } else if (status === 'unpaid') {
    if ((obligation.payment_allocations || []).length > 0) {
      const { error: delAllocError } = await supabase
        .from('payment_allocations')
        .delete()
        .eq('obligation_id', obligationId);
      if (delAllocError) throw delAllocError;
    }

    const { error: updateError } = await supabase
      .from('payment_obligations')
      .update({ amount_waived: 0 })
      .eq('id', obligationId);
    if (updateError) throw updateError;
  } else if (status === 'paid') {
    if (toKobo(obligation.amount_waived ?? 0, 'Waived amount') !== 0n) {
      const { error: updateError } = await supabase
        .from('payment_obligations')
        .update({ amount_waived: 0 })
        .eq('id', obligationId);
      if (updateError) throw updateError;
    }

    const remainingKobo = dueKobo - paidKobo;
    if (remainingKobo > 0n) {
      const { data: paymentRow, error: payError } = await supabase
        .from('payments')
        .insert({
          membership_id: membershipId,
          amount_received: fromKobo(remainingKobo),
          payment_method: 'bank_transfer',
          recorded_by: actorId,
          received_at: new Date().toISOString(),
        })
        .select('id')
        .single();

      if (payError) throw payError;

      const { error: allocError } = await supabase.from('payment_allocations').insert({
        payment_id: paymentRow.id,
        obligation_id: obligationId,
        amount_allocated: fromKobo(remainingKobo),
      });

      if (allocError) throw allocError;
    }
  }

  if (actorId) {
    const { error: auditError } = await supabase.from('audit_logs').insert({
      cds_group_id: groupId,
      actor_id: actorId,
      action: 'obligation_status_updated',
      entity_type: 'payment_obligation',
      entity_id: obligationId,
      old_values: { status: previousStatus, amount_waived: fromKobo(preWaivedKobo) },
      new_values: {
        membership_id: membershipId,
        state_code: membership.members?.state_code || null,
        full_name: membership.members?.full_name || null,
        due_name: obligation.dues?.name || null,
        billing_period: obligation.billing_period || null,
        amount_due: fromKobo(dueKobo),
        status,
      },
    });
    if (auditError) {
      console.error('Failed to write audit log for obligation status update:', auditError.message);
    }
  }

  return { obligationId, status };
}
