// memberQueryService.js

import { supabase } from '../config/supabase.js';
import { fromKobo, toKobo } from '../utils/money.js';

function escapeSearchTerm(value) {
  return value.replace(/[\\%_]/g, '\\$&').replace(/"/g, '\\"');
}

export async function getGroupMembers({ groupId, page = 1, limit = 20, status, search, batch }) {
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  let query = supabase
    .from('memberships')
    .select(
      `
            id,
            joined_on,
            service_end_date,
            left_on,
            status,
            cleared_at,
            members!inner (
                id,
                state_code,
                full_name,
                phone_number,
                batch
            )
        `,
      { count: 'exact' }
    )
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false })
    .range(start, end);

  if (status === 'cleared') {
    query = query.not('cleared_at', 'is', null);
  } else if (status === 'not_cleared') {
    query = query.is('cleared_at', null);
  } else if (status) {
    query = query.eq('status', status);
  }

  if (batch === 'unassigned') {
    query = query.is('members.batch', null);
  } else if (batch) {
    query = query.eq('members.batch', batch);
  }

  if (search) {
    const safeSearch = escapeSearchTerm(search);
    const pattern = `"%${safeSearch}%"`;

    query = query.or(`state_code.ilike.${pattern},full_name.ilike.${pattern}`, {
      referencedTable: 'members',
    });
  }

  const { data, error, count } = await query;

  if (error) {
    throw error;
  }

  // Group-wide passing-out summary for the Members KPI card. Deliberately
  // ignores the page/filter/search above: it counts everyone who currently
  // belongs to the group (active/completed memberships), using the same
  // passed-out definition as getClearanceMembers.
  const { data: summaryRows, error: summaryError } = await supabase
    .from('memberships')
    .select('status, service_end_date')
    .eq('cds_group_id', groupId)
    .in('status', ['active', 'completed']);

  if (summaryError) {
    throw summaryError;
  }

  const today = new Date().toISOString().slice(0, 10);
  const passedOut = (summaryRows || []).filter(
    (m) => m.status === 'completed' || (m.service_end_date && m.service_end_date < today)
  ).length;
  const summary = {
    total: (summaryRows || []).length,
    passedOut,
    notPassedOut: (summaryRows || []).length - passedOut,
  };

  return {
    members: data,
    summary,
    pagination: {
      currentPage: page,
      limit,
      totalMembers: count,
      totalPages: Math.ceil(count / limit),
      hasNextPage: page * limit < count,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getGroupMemberDetails({ groupId, membershipId }) {
  const { data: membership, error } = await supabase
    .from('memberships')
    .select(
      `
        id,
        cds_group_id,
        joined_on,
        service_end_date,
        left_on,
        status,
        monthly_dues_exempt,
        cleared_at,
        cleared_by,
        created_at,
        updated_at,
        members!inner (
          id,
          state_code,
          call_up_number,
          full_name,
          phone_number,
          batch,
          created_at,
          updated_at
        )
      `
    )
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (error) throw error;

  if (!membership) {
    const notFound = new Error('Membership not found in this CDS group.');
    notFound.statusCode = 404;
    throw notFound;
  }

  const { data: leadership, error: leadershipError } = await supabase
    .from('leadership_assignments')
    .select('id, position, monthly_dues_exempt, starts_on, ends_on')
    .eq('membership_id', membershipId)
    .eq('cds_group_id', groupId)
    .order('starts_on', { ascending: false });

  if (leadershipError) throw leadershipError;

  return {
    ...membership,
    leadershipAssignments: leadership || [],
  };
}

export async function getClearanceMembers({ groupId, filter = 'all' }) {
  const { data: memberships, error } = await supabase
    .from('memberships')
    .select(
      `
        id,
        joined_on,
        service_end_date,
        status,
        cleared_at,
        cleared_by,
        members!inner (
          state_code,
          full_name,
          phone_number
        )
      `
    )
    .eq('cds_group_id', groupId)
    .in('status', ['active', 'completed'])
    .order('service_end_date', { ascending: true });

  if (error) throw error;

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const cutoffDate = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const relevant = (memberships || []).filter((m) => {
    const isPassedOut =
      m.status === 'completed' || (m.service_end_date && m.service_end_date < today);
    const isUpcoming =
      m.service_end_date && m.service_end_date >= today && m.service_end_date <= cutoffDate;
    return isPassedOut || isUpcoming || Boolean(m.cleared_at);
  });

  const membershipIds = relevant.map((m) => m.id);
  const outstandingMap = new Map();

  if (membershipIds.length > 0) {
    const { data: obligations, error: obError } = await supabase
      .from('payment_obligations')
      .select('id, membership_id, amount_due, amount_waived, payment_allocations(amount_allocated)')
      .in('membership_id', membershipIds);

    if (obError) throw obError;

    for (const ob of obligations || []) {
      const dueKobo = toKobo(ob.amount_due, 'Obligation amount');
      const waivedKobo = toKobo(ob.amount_waived ?? 0, 'Waived amount');
      const paidKobo = (ob.payment_allocations || []).reduce(
        (sum, a) => sum + toKobo(a.amount_allocated ?? 0, 'Allocated amount'),
        0n
      );
      const remaining = dueKobo - paidKobo - waivedKobo;
      if (remaining > 0n) {
        outstandingMap.set(
          ob.membership_id,
          (outstandingMap.get(ob.membership_id) ?? 0n) + remaining
        );
      }
    }
  }

  const enriched = relevant.map((m) => {
    const isPassedOut =
      m.status === 'completed' || (m.service_end_date && m.service_end_date < today);
    const isUpcoming =
      !isPassedOut &&
      Boolean(m.service_end_date && m.service_end_date >= today && m.service_end_date <= cutoffDate);
    const outstandingKobo = outstandingMap.get(m.id) ?? 0n;

    return {
      id: m.id,
      stateCode: m.members.state_code,
      fullName: m.members.full_name,
      phoneNumber: m.members.phone_number,
      status: m.status,
      joinedOn: m.joined_on,
      serviceEndDate: m.service_end_date,
      clearedAt: m.cleared_at,
      isCleared: Boolean(m.cleared_at),
      passingOutStage: isPassedOut ? 'passed_out' : isUpcoming ? 'upcoming' : 'active',
      outstandingBalance: fromKobo(outstandingKobo),
    };
  });

  const filtered = enriched.filter((m) => {
    if (filter === 'upcoming') return m.passingOutStage === 'upcoming';
    if (filter === 'passed_out') return m.passingOutStage === 'passed_out';
    if (filter === 'cleared') return m.isCleared;
    if (filter === 'not_cleared') return !m.isCleared;
    return true;
  });

  return {
    members: filtered,
    summary: {
      total: enriched.length,
      upcoming: enriched.filter((m) => m.passingOutStage === 'upcoming').length,
      passedOut: enriched.filter((m) => m.passingOutStage === 'passed_out').length,
      cleared: enriched.filter((m) => m.isCleared).length,
      notCleared: enriched.filter((m) => !m.isCleared).length,
    },
  };
}
