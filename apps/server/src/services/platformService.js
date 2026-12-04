import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';

export async function listAllCdsGroups() {
  const { data: groups, error } = await supabase
    .from('cds_groups')
    .select(
      `
        id,
        name,
        description,
        lga_id,
        created_at,
        lgas (
          id,
          name,
          states (
            id,
            name
          )
        )
      `
    )
    .order('created_at', { ascending: false });

  if (error) throw error;

  const { data: memberships, error: memError } = await supabase
    .from('memberships')
    .select('cds_group_id')
    .eq('status', 'active');

  if (memError) throw memError;

  const counts = new Map();
  for (const m of memberships || []) {
    counts.set(m.cds_group_id, (counts.get(m.cds_group_id) || 0) + 1);
  }

  return (groups || []).map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    lgaId: g.lga_id,
    lgaName: g.lgas?.name ?? null,
    stateName: g.lgas?.states?.name ?? null,
    activeMembers: counts.get(g.id) || 0,
    createdAt: g.created_at,
  }));
}

export async function onboardCdsGroup({
  name,
  description,
  lgaId,
  monthlyDueAmount = 500,
  actorId,
}) {
  const amountKobo = toKobo(monthlyDueAmount, 'Monthly due amount');
  if (amountKobo <= 0n) {
    const err = new Error('Monthly due amount must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }

  const { data: lga, error: lgaError } = await supabase
    .from('lgas')
    .select('id, name')
    .eq('id', lgaId)
    .maybeSingle();

  if (lgaError) throw lgaError;

  if (!lga) {
    const err = new Error('Selected LGA was not found.');
    err.statusCode = 404;
    throw err;
  }

  const { data: group, error: groupError } = await supabase
    .from('cds_groups')
    .insert({
      name: name.trim(),
      description: description?.trim() || null,
      lga_id: lgaId,
    })
    .select('id, name, description, lga_id, created_at')
    .single();

  if (groupError) throw groupError;

  const formattedAmount = fromKobo(amountKobo);

  const { data: monthlyDue, error: dueError } = await supabase
    .from('dues')
    .insert({
      cds_group_id: group.id,
      name: 'Monthly CDS Dues',
      description: 'Standard monthly CDS contribution',
      due_type: 'monthly',
      amount: formattedAmount,
      is_active: true,
      created_by: actorId,
    })
    .select('id')
    .single();

  if (dueError) throw dueError;

  const currentMonthStart = `${new Date().toISOString().slice(0, 7)}-01`;
  const { error: historyError } = await supabase.from('due_amount_history').insert({
    due_id: monthlyDue.id,
    amount: formattedAmount,
    effective_from: currentMonthStart,
    created_by: actorId,
  });

  if (historyError) throw historyError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: group.id,
    actor_id: actorId,
    action: 'cds_group_onboarded',
    entity_type: 'cds_group',
    entity_id: group.id,
    new_values: {
      name: group.name,
      lga_id: lgaId,
      initial_monthly_due: formattedAmount,
    },
  });

  if (auditError) {
    console.error('Failed to log CDS group onboarding:', auditError.message);
  }

  return {
    id: group.id,
    name: group.name,
    description: group.description,
    lgaId: group.lga_id,
    lgaName: lga.name,
    initialMonthlyDue: formattedAmount,
    createdAt: group.created_at,
  };
}
