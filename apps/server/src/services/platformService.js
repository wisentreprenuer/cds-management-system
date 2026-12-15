import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';
import { normalizeCallUpNumber, normalizeFullName } from '../utils/format.js';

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

export const PUBLIC_LOOKUP_WINDOWS = [
  { key: '24h', label: 'Last 24 hours', hours: 24 },
  { key: '7d', label: 'Last 7 days', hours: 24 * 7 },
  { key: '30d', label: 'Last 30 days', hours: 24 * 30 },
  { key: '60d', label: 'Last 60 days', hours: 24 * 60 },
  { key: '90d', label: 'Last 90 days', hours: 24 * 90 },
  { key: '365d', label: 'Last 365 days', hours: 24 * 365 },
];

async function countLookupEvents(sinceIso = null, successfulOnly = false) {
  let query = supabase
    .from('public_lookup_events')
    .select('id', { count: 'exact', head: true });

  if (sinceIso) query = query.gte('created_at', sinceIso);
  if (successfulOnly) query = query.eq('lookup_success', true);

  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

export async function getPublicLookupAnalytics(now = new Date()) {
  const windows = await Promise.all(
    PUBLIC_LOOKUP_WINDOWS.map(async (window) => {
      const since = new Date(now.getTime() - window.hours * 36e5).toISOString();
      const [count, successfulCount] = await Promise.all([
        countLookupEvents(since, false),
        countLookupEvents(since, true),
      ]);
      return { key: window.key, label: window.label, count, successfulCount };
    })
  );

  const [allTimeCount, allTimeSuccessful] = await Promise.all([
    countLookupEvents(null, false),
    countLookupEvents(null, true),
  ]);

  return {
    generatedAt: now.toISOString(),
    windows,
    allTime: {
      key: 'all',
      label: 'All time',
      count: allTimeCount,
      successfulCount: allTimeSuccessful,
    },
  };
}

export async function onboardCdsGroup({
  name,
  description,
  lgaId,
  monthlyDueAmount = 500,
  owner = null,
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

  const normalizedName = name.trim();
  const { data: existingGroups, error: existingError } = await supabase
    .from('cds_groups')
    .select('id, name')
    .eq('lga_id', lgaId);

  if (existingError) throw existingError;

  const duplicate = (existingGroups || []).find(
    (g) => g.name.trim().toLowerCase() === normalizedName.toLowerCase()
  );
  if (duplicate) {
    const err = new Error('A CDS group with this name already exists in the selected LGA.');
    err.statusCode = 409;
    throw err;
  }

  const { data: group, error: groupError } = await supabase
    .from('cds_groups')
    .insert({
      name: normalizedName,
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
  const ownerJoinedMonthStart =
    owner?.joinedOn && /^\d{4}-\d{2}-\d{2}$/.test(owner.joinedOn)
      ? `${owner.joinedOn.slice(0, 7)}-01`
      : null;
  const effectiveFrom =
    ownerJoinedMonthStart && ownerJoinedMonthStart < currentMonthStart
      ? ownerJoinedMonthStart
      : currentMonthStart;

  const { error: historyError } = await supabase.from('due_amount_history').insert({
    due_id: monthlyDue.id,
    amount: formattedAmount,
    effective_from: effectiveFrom,
    created_by: actorId,
  });

  if (historyError) throw historyError;

  let onboardedOwner = null;

  if (owner && owner.email) {
    const normalizedEmail = owner.email.trim().toLowerCase();
    const normalizedOwnerName = normalizeFullName(owner.fullName);
    const normalizedOwnerCallUp = normalizeCallUpNumber(owner.callUpNumber);

    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: owner.password,
      email_confirm: true,
      user_metadata: {
        full_name: normalizedOwnerName,
      },
    });

    if (authError) {
      await supabase.from('due_amount_history').delete().eq('due_id', monthlyDue.id);
      await supabase.from('dues').delete().eq('id', monthlyDue.id);
      await supabase.from('cds_groups').delete().eq('id', group.id);
      const err = new Error(`Leader account failed: ${authError.message}`);
      err.statusCode = 400;
      throw err;
    }

    const { error: memberRpcError } = await supabase.rpc('register_cds_member', {
      p_state_code: owner.stateCode.trim().toUpperCase(),
      p_call_up_number: normalizedOwnerCallUp,
      p_registration_number: null,
      p_full_name: normalizedOwnerName,
      p_phone_number: owner.phoneNumber.trim(),
      p_group_id: group.id,
      p_joined_on: owner.joinedOn,
      p_service_end_date: owner.serviceEndDate,
    });

    if (memberRpcError) {
      await supabase.auth.admin.deleteUser(authData.user.id).catch(() => {});
      await supabase.from('due_amount_history').delete().eq('due_id', monthlyDue.id);
      await supabase.from('dues').delete().eq('id', monthlyDue.id);
      await supabase.from('cds_groups').delete().eq('id', group.id);
      throw memberRpcError;
    }

    const { data: memberRow, error: memberLookupError } = await supabase
      .from('members')
      .select('id')
      .eq('state_code', owner.stateCode.trim().toUpperCase())
      .single();

    if (memberLookupError) throw memberLookupError;

    const { data: membershipRow, error: membershipLookupError } = await supabase
      .from('memberships')
      .select('id')
      .eq('member_id', memberRow.id)
      .eq('cds_group_id', group.id)
      .eq('status', 'active')
      .single();

    if (membershipLookupError) throw membershipLookupError;

    const { error: profileError } = await supabase.from('profiles').insert({
      id: authData.user.id,
      member_id: memberRow.id,
      full_name: normalizedOwnerName,
      is_platform_admin: false,
    });

    if (profileError) throw profileError;

    const { error: adminRoleError } = await supabase.from('cds_group_admins').insert({
      membership_id: membershipRow.id,
      role: 'president',
      granted_by: actorId,
    });

    if (adminRoleError) throw adminRoleError;

    const leaderPosition = (owner.position || 'President').trim();
    const isExempt = owner.monthlyDuesExempt !== false;

    const { error: leadershipError } = await supabase.from('leadership_assignments').insert({
      cds_group_id: group.id,
      membership_id: membershipRow.id,
      position: leaderPosition,
      monthly_dues_exempt: isExempt,
      starts_on: owner.joinedOn,
      ends_on: null,
      assigned_by: actorId,
    });

    if (leadershipError) throw leadershipError;

    if (isExempt) {
      const { data: leaderObligations, error: obFetchErr } = await supabase
        .from('payment_obligations')
        .select('id, amount_due')
        .eq('membership_id', membershipRow.id)
        .eq('due_id', monthlyDue.id);

      if (obFetchErr) throw obFetchErr;

      for (const ob of leaderObligations || []) {
        const { error: waiveErr } = await supabase
          .from('payment_obligations')
          .update({ amount_waived: ob.amount_due })
          .eq('id', ob.id);

        if (waiveErr) throw waiveErr;
      }
    }

    onboardedOwner = {
      userId: authData.user.id,
      email: normalizedEmail,
      stateCode: owner.stateCode.trim().toUpperCase(),
      fullName: normalizedOwnerName,
      position: leaderPosition,
      monthlyDuesExempt: isExempt,
      role: 'president',
    };
  }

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
      owner_email: onboardedOwner?.email ?? null,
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
    owner: onboardedOwner,
    createdAt: group.created_at,
  };
}
