import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function createCustomDue({
  groupId,
  name,
  description,
  amount,
  dueDate,
  membershipIds,
  createdBy,
}) {
  const { data, error } = await supabase.rpc('create_custom_due', {
    p_group_id: groupId,
    p_name: name,
    p_description: description || null,
    p_amount: amount,
    p_due_date: dueDate || null,
    p_membership_ids: membershipIds ?? null,
    p_created_by: createdBy,
  });

  if (error) throw error;

  return data;
}

export async function getCustomDuesSummary(groupId) {
  const { data, error } = await supabase.rpc('get_custom_dues_summary', {
    p_group_id: groupId,
  });

  if (error) throw error;

  return (data || []).map((row) => ({
    dueId: row.due_id,
    dueName: row.due_name,
    description: row.description,
    configuredAmount: fromKobo(toKobo(row.configured_amount ?? 0, 'Configured amount')),
    dueDate: row.due_date,
    createdAt: row.created_at,
    assignedMembers: Number(row.assigned_members ?? 0),
    totalAmountDue: fromKobo(toKobo(row.total_amount_due ?? 0, 'Total amount due')),
    totalAmountPaid: fromKobo(toKobo(row.total_amount_paid ?? 0, 'Total amount paid')),
    totalAmountWaived: fromKobo(toKobo(row.total_amount_waived ?? 0, 'Total amount waived')),
    totalOutstanding: fromKobo(toKobo(row.total_outstanding ?? 0, 'Total outstanding')),
  }));
}

export async function getCustomDueDetails({ groupId, dueId }) {
  const { data: due, error: dueError } = await supabase
    .from('dues')
    .select('id, name, description, amount, is_active, created_at')
    .eq('id', dueId)
    .eq('cds_group_id', groupId)
    .eq('due_type', 'custom')
    .maybeSingle();

  if (dueError) throw dueError;

  if (!due) {
    const error = new Error('Custom due not found in this CDS group.');
    error.statusCode = 404;
    throw error;
  }

  const { data: obligations, error: obligationError } = await supabase
    .from('payment_obligations')
    .select(
      `
        id,
        membership_id,
        amount_due,
        amount_waived,
        due_date,
        created_at,
        memberships!inner (
          id,
          status,
          members!inner (
            id,
            state_code,
            full_name
          )
        )
      `
    )
    .eq('due_id', dueId)
    .order('created_at', { ascending: true });

  if (obligationError) throw obligationError;

  const obligationIds = (obligations || []).map((item) => item.id);
  let allocations = [];

  if (obligationIds.length > 0) {
    const { data, error } = await supabase
      .from('payment_allocations')
      .select('obligation_id, amount_allocated')
      .in('obligation_id', obligationIds);

    if (error) throw error;
    allocations = data || [];
  }

  let totalDueKobo = 0n;
  let totalPaidKobo = 0n;
  let totalWaivedKobo = 0n;

  const memberObligations = (obligations || []).map((obligation) => {
    const amountDueKobo = toKobo(obligation.amount_due, 'Obligation amount');
    const amountWaivedKobo = toKobo(obligation.amount_waived ?? 0, 'Waived amount');
    const amountPaidKobo = allocations
      .filter((item) => item.obligation_id === obligation.id)
      .reduce((sum, item) => sum + toKobo(item.amount_allocated, 'Allocation amount'), 0n);

    const outstandingKobo = amountDueKobo - amountPaidKobo - amountWaivedKobo;

    totalDueKobo += amountDueKobo;
    totalPaidKobo += amountPaidKobo;
    totalWaivedKobo += amountWaivedKobo;

    let status;
    if (outstandingKobo <= 0n) {
      status = amountPaidKobo === 0n ? 'waived' : 'paid';
    } else if (amountPaidKobo > 0n) {
      status = 'partially_paid';
    } else {
      status = 'unpaid';
    }

    return {
      obligationId: obligation.id,
      membershipId: obligation.membership_id,
      membershipStatus: obligation.memberships.status,
      stateCode: obligation.memberships.members.state_code,
      fullName: obligation.memberships.members.full_name,
      dueDate: obligation.due_date,
      amountDue: fromKobo(amountDueKobo),
      amountPaid: fromKobo(amountPaidKobo),
      amountWaived: fromKobo(amountWaivedKobo),
      outstandingBalance: fromKobo(outstandingKobo < 0n ? 0n : outstandingKobo),
      status,
    };
  });

  const totalOutstandingKobo = totalDueKobo - totalPaidKobo - totalWaivedKobo;

  return {
    due: {
      id: due.id,
      name: due.name,
      description: due.description,
      configuredAmount: fromKobo(toKobo(due.amount, 'Configured amount')),
      isActive: due.is_active,
      createdAt: due.created_at,
    },
    totals: {
      assignedMembers: memberObligations.length,
      totalAmountDue: fromKobo(totalDueKobo),
      totalAmountPaid: fromKobo(totalPaidKobo),
      totalAmountWaived: fromKobo(totalWaivedKobo),
      totalOutstanding: fromKobo(totalOutstandingKobo < 0n ? 0n : totalOutstandingKobo),
    },
    obligations: memberObligations,
  };
}
