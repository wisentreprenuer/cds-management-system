import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function getMonthlyDueConfig(groupId) {
  const { data: monthlyDue, error: dueError } = await supabase
    .from('dues')
    .select('id, name, description, amount, is_active, created_at, updated_at')
    .eq('cds_group_id', groupId)
    .eq('due_type', 'monthly')
    .eq('is_active', true)
    .maybeSingle();

  if (dueError) throw dueError;

  if (!monthlyDue) {
    return {
      due: null,
      history: [],
    };
  }

  const { data: history, error: historyError } = await supabase
    .from('due_amount_history')
    .select('id, amount, effective_from, created_by, created_at')
    .eq('due_id', monthlyDue.id)
    .order('effective_from', { ascending: false });

  if (historyError) throw historyError;

  return {
    due: {
      id: monthlyDue.id,
      name: monthlyDue.name,
      description: monthlyDue.description,
      currentAmount: fromKobo(toKobo(monthlyDue.amount, 'Monthly due amount')),
      isActive: monthlyDue.is_active,
      createdAt: monthlyDue.created_at,
      updatedAt: monthlyDue.updated_at,
    },
    history: (history || []).map((item) => ({
      id: item.id,
      amount: fromKobo(toKobo(item.amount, 'Historical amount')),
      effectiveFrom: item.effective_from,
      createdBy: item.created_by,
      createdAt: item.created_at,
    })),
  };
}

export async function addMonthlyDueRate({ groupId, amount, effectiveMonth, actorId }) {
  const amountKobo = toKobo(amount, 'Monthly due amount');
  if (amountKobo <= 0n) {
    const err = new Error('Monthly due amount must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }

  const effectiveFrom = `${effectiveMonth}-01`;

  const { data: monthlyDue, error: dueError } = await supabase
    .from('dues')
    .select('id, amount')
    .eq('cds_group_id', groupId)
    .eq('due_type', 'monthly')
    .eq('is_active', true)
    .maybeSingle();

  if (dueError) throw dueError;

  if (!monthlyDue) {
    const err = new Error('No active monthly dues configuration found for this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const formattedAmount = fromKobo(amountKobo);

  const { data: inserted, error: insertError } = await supabase
    .from('due_amount_history')
    .insert({
      due_id: monthlyDue.id,
      amount: formattedAmount,
      effective_from: effectiveFrom,
      created_by: actorId,
    })
    .select('id, amount, effective_from, created_at')
    .single();

  if (insertError) throw insertError;

  const currentMonthStart = `${new Date().toISOString().slice(0, 7)}-01`;
  if (effectiveFrom <= currentMonthStart) {
    const { error: updateError } = await supabase
      .from('dues')
      .update({
        amount: formattedAmount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', monthlyDue.id);

    if (updateError) throw updateError;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'monthly_due_rate_updated',
    entity_type: 'due_amount_history',
    entity_id: inserted.id,
    old_values: { amount: monthlyDue.amount },
    new_values: { amount: formattedAmount, effective_from: effectiveFrom },
  });

  if (auditError) {
    console.error('Failed to log monthly due rate update:', auditError.message);
  }

  return {
    id: inserted.id,
    amount: fromKobo(toKobo(inserted.amount, 'Amount')),
    effectiveFrom: inserted.effective_from,
    createdAt: inserted.created_at,
  };
}

export async function generateMonthlyObligationsForMonth({ groupId, month, actorId }) {
  const targetMonth = `${month}-01`;

  const { data, error } = await supabase.rpc('generate_monthly_obligations', {
    target_month: targetMonth,
  });

  if (error) throw error;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'monthly_obligations_generated',
    entity_type: 'payment_obligations',
    new_values: { target_month: targetMonth, generated_count: data },
  });

  if (auditError) {
    console.error('Failed to log monthly obligation generation:', auditError.message);
  }

  return {
    targetMonth,
    generatedCount: data ?? 0,
  };
}

export async function generateMemberAdvanceMonth({ groupId, stateCode, month, actorId }) {
  if (!groupId || !stateCode?.trim()) {
    throw new Error('Group ID and State Code are required.');
  }

  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Billing month must use the YYYY-MM format.');
  }

  const normalizedStateCode = stateCode.trim().toUpperCase();
  const [yearStr, monthStr] = month.split('-');
  const monthStart = `${month}-01`;
  const monthEnd = new Date(Date.UTC(Number(yearStr), Number(monthStr), 0))
    .toISOString()
    .slice(0, 10);

  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, state_code')
    .eq('state_code', normalizedStateCode)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!member) throw new Error('Corp Member not found.');

  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select('id, status, joined_on, service_end_date, left_on, monthly_dues_exempt')
    .eq('member_id', member.id)
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false });

  if (membershipError) throw membershipError;
  if (!memberships || memberships.length === 0) {
    throw new Error('Member does not belong to this CDS group.');
  }

  const membership = memberships.find((item) => item.status === 'active') ?? memberships[0];

  if (!['active', 'completed', 'withdrawn', 'relocated'].includes(membership.status)) {
    throw new Error('Member is not eligible for monthly dues.');
  }

  if (membership.joined_on > monthEnd) {
    throw new Error('Selected month is before the member joined this CDS group.');
  }

  if (!membership.service_end_date || membership.service_end_date < monthStart) {
    throw new Error('Selected month is after the member expected passing-out date.');
  }

  if (membership.left_on && membership.left_on < monthStart) {
    throw new Error('Selected month is after the member left this CDS group.');
  }

  if (membership.status === 'relocated' && membership.left_on && membership.left_on.slice(0, 7) <= month) {
    throw new Error('Relocated members are not billed from their relocation month onward.');
  }

  if (membership.monthly_dues_exempt) {
    throw new Error('This member is exempt from monthly dues.');
  }

  const { data: exemptAssignments, error: laError } = await supabase
    .from('leadership_assignments')
    .select('id, starts_on, ends_on')
    .eq('membership_id', membership.id)
    .eq('monthly_dues_exempt', true)
    .lte('starts_on', monthEnd);

  if (laError) throw laError;

  const isLeadershipExempt = (exemptAssignments || []).some(
    (la) => la.ends_on === null || la.ends_on >= monthStart
  );

  if (isLeadershipExempt) {
    throw new Error('This member is exempt for the selected month due to a leadership role.');
  }

  const { data: monthlyDue, error: dueError } = await supabase
    .from('dues')
    .select('id')
    .eq('cds_group_id', groupId)
    .eq('due_type', 'monthly')
    .eq('is_active', true)
    .maybeSingle();

  if (dueError) throw dueError;
  if (!monthlyDue) {
    throw new Error('Active monthly dues configuration not found for this CDS group.');
  }

  const { data: rate, error: rateError } = await supabase
    .from('due_amount_history')
    .select('amount')
    .eq('due_id', monthlyDue.id)
    .lte('effective_from', monthStart)
    .order('effective_from', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (rateError) throw rateError;
  if (!rate) {
    throw new Error('No monthly dues rate is configured for the selected month.');
  }

  const { data: existing, error: existingError } = await supabase
    .from('payment_obligations')
    .select('id, amount_due')
    .eq('membership_id', membership.id)
    .eq('due_id', monthlyDue.id)
    .eq('billing_period', monthStart)
    .maybeSingle();

  if (existingError) throw existingError;

  if (existing) {
    return {
      created: false,
      billingPeriod: monthStart,
      obligationId: existing.id,
      amountDue: fromKobo(toKobo(existing.amount_due, 'Amount')),
    };
  }

  const { data: inserted, error: insertError } = await supabase
    .from('payment_obligations')
    .insert({
      membership_id: membership.id,
      due_id: monthlyDue.id,
      billing_period: monthStart,
      amount_due: rate.amount,
    })
    .select('id, billing_period, amount_due')
    .single();

  if (insertError) throw insertError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_advance_obligation_generated',
    entity_type: 'payment_obligations',
    entity_id: inserted.id,
    new_values: {
      membership_id: membership.id,
      state_code: normalizedStateCode,
      billing_period: monthStart,
      amount_due: inserted.amount_due,
    },
  });

  if (auditError) {
    console.error('Failed to log advance obligation generation:', auditError.message);
  }

  return {
    created: true,
    billingPeriod: inserted.billing_period,
    obligationId: inserted.id,
    amountDue: fromKobo(toKobo(inserted.amount_due, 'Amount')),
  };
}
