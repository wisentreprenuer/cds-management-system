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
