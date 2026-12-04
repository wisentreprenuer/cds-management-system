import { supabase } from '../config/supabase.js';

export async function getLeadershipAssignments(groupId) {
  const { data, error } = await supabase
    .from('leadership_assignments')
    .select(
      `
        id,
        membership_id,
        position,
        monthly_dues_exempt,
        starts_on,
        ends_on,
        assigned_by,
        created_at,
        memberships!inner (
          id,
          status,
          members!inner (
            state_code,
            full_name
          )
        )
      `
    )
    .eq('cds_group_id', groupId)
    .order('starts_on', { ascending: false });

  if (error) throw error;

  const assignments = (data || []).map((row) => ({
    id: row.id,
    membershipId: row.membership_id,
    stateCode: row.memberships.members.state_code,
    fullName: row.memberships.members.full_name,
    membershipStatus: row.memberships.status,
    position: row.position,
    monthlyDuesExempt: row.monthly_dues_exempt,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    isActive: row.ends_on === null,
    assignedBy: row.assigned_by,
    createdAt: row.created_at,
  }));

  const positions = [...new Set(assignments.map((item) => item.position))].sort();

  return {
    positions,
    assignments,
  };
}

export async function assignLeadershipPosition({
  groupId,
  membershipId,
  position,
  monthlyDuesExempt = true,
  startsOn,
  endsOn = null,
  actorId,
}) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, status, joined_on')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership || membership.status !== 'active') {
    const err = new Error('Active membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const trimmedPosition = position.trim();

  const { data: created, error: insertError } = await supabase
    .from('leadership_assignments')
    .insert({
      cds_group_id: groupId,
      membership_id: membershipId,
      position: trimmedPosition,
      monthly_dues_exempt: Boolean(monthlyDuesExempt),
      starts_on: startsOn,
      ends_on: endsOn || null,
      assigned_by: actorId,
    })
    .select('id, membership_id, position, monthly_dues_exempt, starts_on, ends_on, created_at')
    .single();

  if (insertError) {
    if (insertError.code === '23P01') {
      const err = new Error(
        `Another member already holds the "${trimmedPosition}" position during this period.`
      );
      err.statusCode = 409;
      throw err;
    }
    throw insertError;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'leadership_assigned',
    entity_type: 'leadership_assignment',
    entity_id: created.id,
    new_values: {
      membership_id: membershipId,
      position: trimmedPosition,
      monthly_dues_exempt: Boolean(monthlyDuesExempt),
      starts_on: startsOn,
      ends_on: endsOn || null,
    },
  });

  if (auditError) {
    console.error('Failed to log leadership assignment:', auditError.message);
  }

  return created;
}

export async function endLeadershipAssignment({ groupId, assignmentId, endsOn, actorId }) {
  const { data: existing, error: findError } = await supabase
    .from('leadership_assignments')
    .select('id, membership_id, position, starts_on, ends_on')
    .eq('id', assignmentId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (findError) throw findError;

  if (!existing) {
    const err = new Error('Leadership assignment not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  if (endsOn < existing.starts_on) {
    const err = new Error('End date cannot precede the appointment start date.');
    err.statusCode = 400;
    throw err;
  }

  const { data: updated, error: updateError } = await supabase
    .from('leadership_assignments')
    .update({ ends_on: endsOn })
    .eq('id', assignmentId)
    .select('id, membership_id, position, starts_on, ends_on')
    .single();

  if (updateError) throw updateError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'leadership_ended',
    entity_type: 'leadership_assignment',
    entity_id: assignmentId,
    old_values: { ends_on: existing.ends_on },
    new_values: { ends_on: endsOn },
  });

  if (auditError) {
    console.error('Failed to log leadership end:', auditError.message);
  }

  return updated;
}

export async function getGroupAdmins(groupId) {
  const { data: admins, error } = await supabase
    .from('cds_group_admins')
    .select(
      `
        id,
        membership_id,
        role,
        granted_at,
        revoked_at,
        granted_by,
        revoked_by,
        memberships!inner (
          id,
          cds_group_id,
          status,
          members!inner (
            state_code,
            full_name
          )
        )
      `
    )
    .eq('memberships.cds_group_id', groupId)
    .order('granted_at', { ascending: false });

  if (error) throw error;

  const profileIds = [
    ...new Set((admins || []).flatMap((a) => [a.granted_by, a.revoked_by]).filter(Boolean)),
  ];

  let profileMap = new Map();
  if (profileIds.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', profileIds);

    if (profileError) throw profileError;
    profileMap = new Map((profiles || []).map((p) => [p.id, p.full_name]));
  }

  return (admins || []).map((row) => ({
    id: row.id,
    membershipId: row.membership_id,
    stateCode: row.memberships.members.state_code,
    fullName: row.memberships.members.full_name,
    membershipStatus: row.memberships.status,
    role: row.role,
    isActive: row.revoked_at === null,
    grantedAt: row.granted_at,
    grantedByName: row.granted_by ? (profileMap.get(row.granted_by) ?? null) : null,
    revokedAt: row.revoked_at,
    revokedByName: row.revoked_by ? (profileMap.get(row.revoked_by) ?? null) : null,
  }));
}

export async function grantGroupAdminRole({ groupId, membershipId, role, actorId, actorRole }) {
  if (role === 'owner' && actorRole !== 'owner') {
    const err = new Error('Only a group owner can grant the owner role.');
    err.statusCode = 403;
    throw err;
  }

  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, member_id, status')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership || membership.status !== 'active') {
    const err = new Error('Active membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .eq('member_id', membership.member_id)
    .maybeSingle();

  if (profileError) throw profileError;

  if (!profile) {
    const err = new Error(
      'This member does not have a linked administrator login account (profile) yet.'
    );
    err.statusCode = 400;
    throw err;
  }

  const { data: created, error: insertError } = await supabase
    .from('cds_group_admins')
    .insert({
      membership_id: membershipId,
      role,
      granted_by: actorId,
    })
    .select('id, membership_id, role, granted_at')
    .single();

  if (insertError) throw insertError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'admin_role_granted',
    entity_type: 'cds_group_admin',
    entity_id: created.id,
    new_values: { membership_id: membershipId, role },
  });

  if (auditError) {
    console.error('Failed to log admin role grant:', auditError.message);
  }

  return created;
}

export async function revokeGroupAdminRole({ groupId, adminId, actorId, actorRole }) {
  const { data: target, error: findError } = await supabase
    .from('cds_group_admins')
    .select(
      `
        id,
        membership_id,
        role,
        revoked_at,
        memberships!inner (
          cds_group_id
        )
      `
    )
    .eq('id', adminId)
    .eq('memberships.cds_group_id', groupId)
    .maybeSingle();

  if (findError) throw findError;

  if (!target) {
    const err = new Error('Administrator role assignment not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  if (target.revoked_at !== null) {
    const err = new Error('This administrative role has already been revoked.');
    err.statusCode = 400;
    throw err;
  }

  if (target.role === 'owner' && actorRole !== 'owner') {
    const err = new Error('Only a group owner can revoke an owner role.');
    err.statusCode = 403;
    throw err;
  }

  if (target.role === 'owner') {
    const { count, error: countError } = await supabase
      .from('cds_group_admins')
      .select('id, memberships!inner(cds_group_id)', { count: 'exact', head: true })
      .eq('memberships.cds_group_id', groupId)
      .eq('role', 'owner')
      .is('revoked_at', null);

    if (countError) throw countError;

    if ((count ?? 0) <= 1) {
      const err = new Error('Cannot revoke the last remaining owner of the CDS group.');
      err.statusCode = 400;
      throw err;
    }
  }

  const revokedAt = new Date().toISOString();

  const { data: updated, error: updateError } = await supabase
    .from('cds_group_admins')
    .update({
      revoked_at: revokedAt,
      revoked_by: actorId,
    })
    .eq('id', adminId)
    .select('id, membership_id, role, revoked_at')
    .single();

  if (updateError) throw updateError;

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'admin_role_revoked',
    entity_type: 'cds_group_admin',
    entity_id: adminId,
    old_values: { role: target.role, revoked_at: null },
    new_values: { role: target.role, revoked_at: revokedAt },
  });

  if (auditError) {
    console.error('Failed to log admin role revocation:', auditError.message);
  }

  return updated;
}

export async function getGroupAuditLogs({ groupId, page = 1, limit = 25 }) {
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  const {
    data: logs,
    error,
    count,
  } = await supabase
    .from('audit_logs')
    .select('id, actor_id, action, entity_type, entity_id, old_values, new_values, created_at', {
      count: 'exact',
    })
    .eq('cds_group_id', groupId)
    .order('created_at', { ascending: false })
    .range(start, end);

  if (error) throw error;

  const actorIds = [...new Set((logs || []).map((l) => l.actor_id).filter(Boolean))];
  let actorMap = new Map();

  if (actorIds.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', actorIds);

    if (profileError) throw profileError;
    actorMap = new Map((profiles || []).map((p) => [p.id, p.full_name]));
  }

  const totalLogs = count ?? (logs || []).length;
  const totalPages = Math.ceil(totalLogs / limit);

  return {
    logs: (logs || []).map((log) => ({
      id: log.id,
      actorId: log.actor_id,
      actorName: log.actor_id ? (actorMap.get(log.actor_id) ?? 'System') : 'System',
      action: log.action,
      entityType: log.entity_type,
      entityId: log.entity_id,
      oldValues: log.old_values,
      newValues: log.new_values,
      createdAt: log.created_at,
    })),
    pagination: {
      currentPage: page,
      limit,
      totalLogs,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}
