import { supabase } from '../config/supabase.js';
import { fromKobo, toKobo } from '../utils/money.js';

async function waiveExemptMonthlyObligations({ groupId, membershipId, startsOn, endsOn }) {
  const startMonth = `${startsOn.slice(0, 7)}-01`;
  const endMonth = endsOn ? `${endsOn.slice(0, 7)}-01` : null;

  let query = supabase
    .from('payment_obligations')
    .select(
      `
        id,
        billing_period,
        amount_due,
        amount_waived,
        dues!inner (
          id,
          cds_group_id,
          due_type
        ),
        payment_allocations (
          amount_allocated
        )
      `
    )
    .eq('membership_id', membershipId)
    .eq('dues.cds_group_id', groupId)
    .eq('dues.due_type', 'monthly')
    .gte('billing_period', startMonth);

  if (endMonth) {
    query = query.lte('billing_period', endMonth);
  }

  const { data: obligations, error: fetchError } = await query;
  if (fetchError) throw fetchError;

  for (const ob of obligations || []) {
    const dueKobo = toKobo(ob.amount_due, 'Obligation amount');
    const paidKobo = (ob.payment_allocations || []).reduce(
      (sum, alloc) => sum + toKobo(alloc.amount_allocated ?? 0, 'Allocated amount'),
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
    }
  }
}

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
  role = null,
  email,
  password,
  actorId,
  actorRole,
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

  if (Boolean(monthlyDuesExempt)) {
    await waiveExemptMonthlyObligations({
      groupId,
      membershipId,
      startsOn,
      endsOn,
    });
  }

  let grantedAdmin = null;
  if (role) {
    try {
      grantedAdmin = await grantGroupAdminRole({
        groupId,
        membershipId,
        role,
        email,
        password,
        actorId,
        actorRole,
      });
    } catch (grantErr) {
      if (grantErr.statusCode !== 409) {
        await supabase.from('leadership_assignments').delete().eq('id', created.id).catch(() => {});
        throw grantErr;
      }
    }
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

  return {
    ...created,
    grantedAdmin,
  };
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

function shiftIsoDate(isoDate, deltaDays) {
  const ms = Date.parse(`${isoDate}T00:00:00.000Z`) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function getClientInviteRedirectUrl() {
  const base =
    process.env.CLIENT_URL ||
    process.env.CORS_ORIGIN?.split(',')[0]?.trim() ||
    'https://cdsreport.ng';
  return `${base.replace(/\/+$/, '')}/?view=set-password`;
}

export async function transferLeadershipPosition({
  groupId,
  assignmentId,
  targetMembershipId,
  transferDate,
  email,
  password,
  actorId,
  actorRole,
}) {
  const { data: existing, error: findError } = await supabase
    .from('leadership_assignments')
    .select('id, membership_id, position, monthly_dues_exempt, starts_on, ends_on')
    .eq('id', assignmentId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (findError) throw findError;

  if (!existing) {
    const err = new Error('Leadership assignment not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  if (existing.ends_on !== null) {
    const err = new Error('Only an active leadership assignment can be transferred.');
    err.statusCode = 400;
    throw err;
  }

  if (targetMembershipId === existing.membership_id) {
    const err = new Error('Select a different active member to transfer this position to.');
    err.statusCode = 400;
    throw err;
  }

  if (transferDate < existing.starts_on) {
    const err = new Error('Transfer date cannot precede the current holder start date.');
    err.statusCode = 400;
    throw err;
  }

  const { data: targetMembership, error: targetError } = await supabase
    .from('memberships')
    .select('id, member_id, status, members!inner(state_code, full_name)')
    .eq('id', targetMembershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (targetError) throw targetError;

  if (!targetMembership || targetMembership.status !== 'active') {
    const err = new Error('Target active membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: outgoingAdmins, error: outgoingAdminsError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', existing.membership_id)
    .is('revoked_at', null);

  if (outgoingAdminsError) throw outgoingAdminsError;

  const rolesToTransfer = (outgoingAdmins || []).filter(
    (a) => a.role !== 'president' || actorRole === 'president'
  );

  // If the outgoing holder has admin role(s) to transfer, ensure target has a login account (or valid email+password) before mutating anything.
  if (rolesToTransfer.length > 0) {
    const { data: targetProfile, error: targetProfileError } = await supabase
      .from('profiles')
      .select('id')
      .eq('member_id', targetMembership.member_id)
      .maybeSingle();

    if (targetProfileError) throw targetProfileError;

    if (!targetProfile) {
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

      if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        const err = new Error(
          'The incoming member does not have a login account yet. Provide their email address so we can send them an invite to set their own password.'
        );
        err.statusCode = 400;
        throw err;
      }
    }
  }

  // Ensure outgoing holder's waived monthly dues up to transferDate remain waived.
  const outgoingEndsOn =
    transferDate > existing.starts_on ? shiftIsoDate(transferDate, -1) : transferDate;
  const incomingStartsOn =
    transferDate > existing.starts_on ? transferDate : shiftIsoDate(transferDate, 1);

  if (existing.monthly_dues_exempt) {
    await waiveExemptMonthlyObligations({
      groupId,
      membershipId: existing.membership_id,
      startsOn: existing.starts_on,
      endsOn: transferDate,
    });
  }

  // 1. End outgoing holder's leadership tenure.
  const { error: endError } = await supabase
    .from('leadership_assignments')
    .update({ ends_on: outgoingEndsOn })
    .eq('id', assignmentId);

  if (endError) throw endError;

  // 2. Assign the same position & dues-exempt setting to the incoming holder.
  const { data: newAssignment, error: insertError } = await supabase
    .from('leadership_assignments')
    .insert({
      cds_group_id: groupId,
      membership_id: targetMembershipId,
      position: existing.position,
      monthly_dues_exempt: Boolean(existing.monthly_dues_exempt),
      starts_on: incomingStartsOn,
      ends_on: null,
      assigned_by: actorId,
    })
    .select('id, membership_id, position, monthly_dues_exempt, starts_on, ends_on, created_at')
    .single();

  if (insertError) {
    // Roll back ending the previous assignment if creating the replacement fails.
    await supabase
      .from('leadership_assignments')
      .update({ ends_on: existing.ends_on })
      .eq('id', assignmentId)
      .catch(() => {});
    throw insertError;
  }

  if (existing.monthly_dues_exempt) {
    await waiveExemptMonthlyObligations({
      groupId,
      membershipId: targetMembershipId,
      startsOn: incomingStartsOn,
      endsOn: null,
    });
  }

  // 3. Transfer active administrative role(s) from outgoing holder to incoming holder.
  const transferredRoles = [];
  let inviteSent = false;
  for (const adminRow of rolesToTransfer) {
    try {
      const granted = await grantGroupAdminRole({
        groupId,
        membershipId: targetMembershipId,
        role: adminRow.role,
        email,
        password,
        actorId,
        actorRole,
      });
      if (granted?.inviteSent) inviteSent = true;
    } catch (grantErr) {
      // Ignore if target member already holds this exact role.
      if (grantErr.statusCode !== 409) {
        throw grantErr;
      }
    }

    await revokeGroupAdminRole({
      groupId,
      adminId: adminRow.id,
      actorId,
      actorRole,
    });

    transferredRoles.push(adminRow.role);
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'leadership_transferred',
    entity_type: 'leadership_assignment',
    entity_id: newAssignment.id,
    old_values: {
      previous_assignment_id: assignmentId,
      from_membership_id: existing.membership_id,
      position: existing.position,
      ended_on: outgoingEndsOn,
      transferred_roles: transferredRoles,
    },
    new_values: {
      new_assignment_id: newAssignment.id,
      to_membership_id: targetMembershipId,
      position: existing.position,
      starts_on: incomingStartsOn,
      monthly_dues_exempt: Boolean(existing.monthly_dues_exempt),
      transferred_roles: transferredRoles,
    },
  });

  if (auditError) {
    console.error('Failed to log leadership transfer:', auditError.message);
  }

  return {
    previousAssignmentId: assignmentId,
    newAssignment,
    transferredRoles,
    inviteSent,
    targetMember: {
      membershipId: targetMembershipId,
      stateCode: targetMembership.members?.state_code,
      fullName: targetMembership.members?.full_name,
    },
  };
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

export async function grantGroupAdminRole({
  groupId,
  membershipId,
  role,
  email,
  password,
  actorId,
  actorRole,
}) {
  if (role === 'president' && actorRole !== 'president') {
    const err = new Error('Only a group president can grant the president role.');
    err.statusCode = 403;
    throw err;
  }

  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, member_id, status, members!inner(full_name)')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;

  if (!membership || membership.status !== 'active') {
    const err = new Error('Active membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: existingProfile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .eq('member_id', membership.member_id)
    .maybeSingle();

  if (profileError) throw profileError;

  let createdAuthUserId = null;
  let normalizedEmail = null;
  let inviteSent = false;

  if (!existingProfile) {
    normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      const err = new Error(
        'This member does not have a login account yet. Please provide their email address so we can send an invite link to set their own password.'
      );
      err.statusCode = 400;
      throw err;
    }

    const memberFullName = membership.members?.full_name?.trim() || 'CDS Administrator';

    let authResult;
    if (rawPassword) {
      if (rawPassword.length < 8) {
        const err = new Error(
          'Password must be at least 8 characters.'
        );
        err.statusCode = 400;
        throw err;
      }
      authResult = await supabase.auth.admin.createUser({
        email: normalizedEmail,
        password: rawPassword,
        email_confirm: true,
        user_metadata: {
          full_name: memberFullName,
        },
      });
    } else {
      authResult = await supabase.auth.admin.inviteUserByEmail(normalizedEmail, {
        data: { full_name: memberFullName },
        redirectTo: getClientInviteRedirectUrl(),
      });
      if (!authResult.error) inviteSent = true;
    }

    const { data: authData, error: authError } = authResult;

    if (authError) {
      const err = new Error(`Login invite failed: ${authError.message}`);
      err.statusCode = 400;
      throw err;
    }

    createdAuthUserId = authData.user.id;

    const { error: insertProfileError } = await supabase.from('profiles').insert({
      id: createdAuthUserId,
      member_id: membership.member_id,
      full_name: memberFullName,
      is_platform_admin: false,
    });

    if (insertProfileError) {
      await supabase.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
      throw insertProfileError;
    }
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

  if (insertError) {
    if (createdAuthUserId) {
      await supabase.from('profiles').delete().eq('id', createdAuthUserId).catch(() => {});
      await supabase.auth.admin.deleteUser(createdAuthUserId).catch(() => {});
    }
    if (insertError.code === '23505') {
      const err = new Error(`This member already holds the "${role}" role.`);
      err.statusCode = 409;
      throw err;
    }
    throw insertError;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'admin_role_granted',
    entity_type: 'cds_group_admin',
    entity_id: created.id,
    new_values: {
      membership_id: membershipId,
      role,
      login_created: Boolean(createdAuthUserId),
      email: normalizedEmail,
    },
  });

  if (auditError) {
    console.error('Failed to log admin role grant:', auditError.message);
  }

  return {
    ...created,
    loginCreated: Boolean(createdAuthUserId),
    inviteSent,
    email: normalizedEmail,
  };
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

  if (target.role === 'president' && actorRole !== 'president') {
    const err = new Error('Only a group president can revoke a president role.');
    err.statusCode = 403;
    throw err;
  }

  if (target.role === 'president') {
    const { count, error: countError } = await supabase
      .from('cds_group_admins')
      .select('id, memberships!inner(cds_group_id)', { count: 'exact', head: true })
      .eq('memberships.cds_group_id', groupId)
      .eq('role', 'president')
      .is('revoked_at', null);

    if (countError) throw countError;

    if ((count ?? 0) <= 1) {
      const err = new Error('Cannot revoke the last remaining president of the CDS group.');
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
