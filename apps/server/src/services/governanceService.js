import { supabase } from '../config/supabase.js';
import { fromKobo, toKobo } from '../utils/money.js';
import { buildPasswordSetupUrl } from '../utils/authLinks.js';
import { sendEmail } from './emailService.js';
import { buildInviteEmail, buildPasswordResetEmail } from './emailTemplates.js';

// Singular offices: at most one active holder per CDS group. "viewer" is
// deliberately exempt (multiple members may hold read-only access, e.g.
// several former holders after transfers). A taken singular role cannot be
// assigned to someone else — it can only change hands via transfer.
const SINGULAR_ROLES = [
  'admin',
  'president',
  'vice_president',
  'secretary',
  'treasurer',
  'payment_recorder',
  'pro',
];

// Every role the assign form can grant. A position assignment must always
// carry one of these — position-only assignment is no longer allowed.
const ASSIGNABLE_SYSTEM_ROLES = [...SINGULAR_ROLES, 'viewer'];

function roleTakenError(role, holder) {
  const holderName = holder.memberships?.members?.full_name;
  const holderCode = holder.memberships?.members?.state_code;
  const err = new Error(
    `The "${role}" role is already held by ${holderName || 'another member'}${
      holderCode ? ` (${holderCode})` : ''
    } in this group. It cannot be assigned to someone else — transfer it from the current holder instead.`
  );
  err.statusCode = 409;
  return err;
}

async function findActiveSingularRoleHolder({ groupId, role, membershipId }) {
  if (!role || !SINGULAR_ROLES.includes(role)) return null;

  const { data, error } = await supabase
    .from('cds_group_admins')
    .select('id, membership_id, memberships!inner(members!inner(state_code, full_name))')
    .eq('role', role)
    .eq('memberships.cds_group_id', groupId)
    .is('revoked_at', null)
    .neq('membership_id', membershipId)
    .limit(1);

  if (error) throw error;
  return data?.[0] || null;
}

// Who may assign which system role (non-transfer grants only):
//   - admin role: Platform Admin only
//   - president: Platform Admin or Admin
//   - vice_president: Platform Admin, Admin, or President
//   - secretary/treasurer/payment_recorder/pro: Platform Admin, Admin, or
//     President
//   - viewer: Platform Admin, Admin, President, or Vice President
//   - any other role (direct service calls): cannot assign
// Taken singular roles are handled separately: only Platform Admin/Admin
// may reassign them (see grantGroupAdminRole); everyone else must transfer.
export function assertActorCanAssignRole({ actorRole, actorIsPlatformAdmin = false, role }) {
  if (!role) {
    const err = new Error('A system role must be selected to assign a position.');
    err.statusCode = 400;
    throw err;
  }
  if (!ASSIGNABLE_SYSTEM_ROLES.includes(role)) {
    const err = new Error(
      `Invalid system role "${role}". Allowed roles: ${ASSIGNABLE_SYSTEM_ROLES.join(', ')}.`
    );
    err.statusCode = 400;
    throw err;
  }

  const forbidden = (message) => {
    const err = new Error(message);
    err.statusCode = 403;
    throw err;
  };

  if (actorIsPlatformAdmin) return;

  if (role === 'admin') {
    forbidden('Only a Platform Admin can assign the "admin" role.');
  }
  if (actorRole === 'admin') return;

  if (role === 'president') {
    forbidden('Only a Platform Admin or Admin can assign the "president" role.');
  }
  if (actorRole === 'president') {
    if (
      !['vice_president', 'secretary', 'treasurer', 'payment_recorder', 'pro', 'viewer'].includes(
        role
      )
    ) {
      forbidden(`A President cannot assign the "${role}" role.`);
    }
    return;
  }
  if (actorRole === 'vice_president') {
    if (role === 'vice_president') {
      forbidden('Only a Platform Admin, Admin, or President can assign the "vice_president" role.');
    }
    if (role !== 'viewer') {
      forbidden('A Vice President can only assign the "viewer" role.');
    }
    return;
  }
  forbidden('Your role cannot assign administrative roles in this group.');
}

function canReassignTakenRole({ actorRole, actorIsPlatformAdmin = false }) {
  return actorIsPlatformAdmin || actorRole === 'admin';
}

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

async function getEmailsByMemberIds(memberIds) {
  const uniqueIds = [...new Set((memberIds || []).filter(Boolean))];
  const emailMap = new Map();
  if (!uniqueIds.length) return emailMap;

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, member_id')
    .in('member_id', uniqueIds);

  if (error || !profiles?.length) return emailMap;

  await Promise.all(
    profiles.map(async (p) => {
      try {
        const { data } = await supabase.auth.admin.getUserById(p.id);
        if (data?.user?.email) {
          emailMap.set(p.member_id, data.user.email);
        }
      } catch {
        // Ignore individual lookup failures
      }
    })
  );

  return emailMap;
}

export async function getLeadershipAssignments(groupId, { includeEmails = false } = {}) {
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
          member_id,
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

  const emailMap = includeEmails
    ? await getEmailsByMemberIds((data || []).map((row) => row.memberships?.member_id))
    : new Map();

  const assignments = (data || []).map((row) => ({
    id: row.id,
    membershipId: row.membership_id,
    stateCode: row.memberships.members.state_code,
    fullName: row.memberships.members.full_name,
    ...(includeEmails ? { email: emailMap.get(row.memberships.member_id) ?? null } : {}),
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
  actorIsPlatformAdmin = false,
}) {
  assertActorCanAssignRole({ actorRole, actorIsPlatformAdmin, role });

  // The start date is always the day the role is assigned (or transferred);
  // callers no longer choose it.
  const effectiveStartsOn = new Date().toISOString().slice(0, 10);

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

  const { data: existingActiveRole, error: activeRoleCheckError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', membershipId)
    .is('revoked_at', null)
    .maybeSingle();

  if (activeRoleCheckError) throw activeRoleCheckError;
  if (existingActiveRole) {
    const err = new Error(
      `This member already holds an active administrative role ("${existingActiveRole.role}"). A member cannot hold more than one role.`
    );
    err.statusCode = 409;
    throw err;
  }

  const trimmedPosition = position.trim();

  const { data: activePosition, error: activePosError } = await supabase
    .from('leadership_assignments')
    .select('id, position')
    .eq('membership_id', membershipId)
    .is('ends_on', null)
    .maybeSingle();

  if (activePosError) throw activePosError;
  if (activePosition) {
    const err = new Error(
      `This member already holds an active position ("${activePosition.position}"). Transfer it before assigning another.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (role) {
    // Taken singular roles: only Platform Admin/Admin may reassign them
    // (the grant step revokes the current holder). Everyone else must
    // transfer the role from its current holder.
    const takenHolder = await findActiveSingularRoleHolder({ groupId, role, membershipId });
    if (
      takenHolder &&
      !canReassignTakenRole({ actorRole, actorIsPlatformAdmin })
    ) {
      throw roleTakenError(role, takenHolder);
    }

    const { data: activeRole, error: activeRoleError } = await supabase
      .from('cds_group_admins')
      .select('id, role')
      .eq('membership_id', membershipId)
      .is('revoked_at', null)
      .maybeSingle();

    if (activeRoleError) throw activeRoleError;
    if (activeRole) {
      const err = new Error(
        `This member already holds an active administrative role ("${activeRole.role}").`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  const { data: created, error: insertError } = await supabase
    .from('leadership_assignments')
    .insert({
      cds_group_id: groupId,
      membership_id: membershipId,
      position: trimmedPosition,
      monthly_dues_exempt: Boolean(monthlyDuesExempt),
      starts_on: effectiveStartsOn,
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
    if (insertError.code === '23505') {
      const err = new Error('This member already holds an active leadership position.');
      err.statusCode = 409;
      throw err;
    }
    throw insertError;
  }

  if (Boolean(monthlyDuesExempt)) {
    await waiveExemptMonthlyObligations({
      groupId,
      membershipId,
      startsOn: effectiveStartsOn,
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
        actorIsPlatformAdmin,
      });
    } catch (grantErr) {
      if (grantErr.statusCode !== 409) {
        await supabase
          .from('leadership_assignments')
          .delete()
          .eq('id', created.id)
          .catch(() => {});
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
      starts_on: effectiveStartsOn,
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

  // If the member has no remaining active admin roles (and is not a Platform Admin), disable their auth login and sign out active sessions.
  const memberId = target.memberships?.member_id;
  if (memberId) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, is_platform_admin')
        .eq('member_id', memberId)
        .maybeSingle();

      if (profile && !profile.is_platform_admin) {
        const { count: remainingActiveCount } = await supabase
          .from('cds_group_admins')
          .select('id, memberships!inner(member_id)', { count: 'exact', head: true })
          .eq('memberships.member_id', memberId)
          .is('revoked_at', null);

        if ((remainingActiveCount ?? 0) === 0) {
          await supabase.auth.admin.updateUserById(profile.id, { ban_duration: '876000h' });
          await supabase.auth.admin.signOut(profile.id).catch(() => {});
        }
      }
    } catch (banErr) {
      console.error('Failed to disable auth login after role revocation:', banErr.message);
    }
  }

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

async function getGroupInviteContext(groupId) {
  const { data, error } = await supabase
    .from('cds_groups')
    .select('name, lgas ( name, states ( name ) )')
    .eq('id', groupId)
    .maybeSingle();

  if (error) throw error;

  return {
    groupName: data?.name ?? null,
    lgaName: data?.lgas?.name ?? null,
    stateName: data?.lgas?.states?.name ?? null,
  };
}

async function generateAuthLink({ type, email, data }) {
  const { data: linkData, error } = await supabase.auth.admin.generateLink({
    type,
    email,
    ...(data ? { options: { data } } : {}),
  });

  if (error) throw error;
  return linkData;
}

async function sendInviteEmail({ email, fullName, redirectTo, groupId }) {
  const linkData = await generateAuthLink({
    type: 'invite',
    email,
    data: { full_name: fullName },
  });

  let context = {};
  if (groupId) {
    try {
      context = await getGroupInviteContext(groupId);
    } catch {
      context = {};
    }
  }

  const template = buildInviteEmail({
    recipientName: fullName,
    actionLink: buildPasswordSetupUrl({
      redirectTo,
      hashedToken: linkData.properties.hashed_token,
      type: 'invite',
    }),
    groupName: context.groupName,
    lgaName: context.lgaName,
    stateName: context.stateName,
  });

  try {
    await sendEmail({
      to: email,
      subject: template.subject,
      html: template.html,
      text: template.text,
      tags: ['invite'],
    });
  } catch (error) {
    // generateLink creates the invite user, so surface its id for rollback.
    error.createdAuthUserId = linkData.user?.id ?? null;
    throw error;
  }

  return linkData.user;
}

async function sendPasswordResetEmail({ email, recipientName, redirectTo }) {
  const linkData = await generateAuthLink({ type: 'recovery', email });

  const template = buildPasswordResetEmail({
    recipientName,
    actionLink: buildPasswordSetupUrl({
      redirectTo,
      hashedToken: linkData.properties.hashed_token,
      type: 'recovery',
    }),
  });

  await sendEmail({
    to: email,
    subject: template.subject,
    html: template.html,
    text: template.text,
    tags: ['password-reset'],
  });

  return linkData.user;
}

async function getActorMembershipId({ groupId, actorId }) {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('member_id')
    .eq('id', actorId)
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile?.member_id) return null;

  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id')
    .eq('member_id', profile.member_id)
    .eq('cds_group_id', groupId)
    .eq('status', 'active')
    .maybeSingle();

  if (membershipError) throw membershipError;
  return membership?.id ?? null;
}

async function revokeAdminRoleDirect({ adminId, actorId }) {
  const { error } = await supabase
    .from('cds_group_admins')
    .update({ revoked_at: new Date().toISOString(), revoked_by: actorId })
    .eq('id', adminId);

  if (error) throw error;
}

// After a transfer, the outgoing holder keeps read-only access to the group
// (role "viewer") until an admin revokes it from Leadership & Admin.
// Skipped if the membership is inactive, if they already have an active role,
// or if they already hold a viewer grant.
async function grantReadOnlyAccessAfterTransfer({ groupId, membershipId, actorId }) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, status')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (!membership || membership.status !== 'active') return null;

  const { data: activeRoles, error: activeRolesError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', membershipId)
    .is('revoked_at', null);

  if (activeRolesError) throw activeRolesError;

  const existingViewer = (activeRoles || []).find((row) => row.role === 'viewer');
  if (existingViewer) return existingViewer;

  // Never create a second concurrent role; a viewer grant must replace the
  // role that was just handed over, not stack on top of another one.
  if ((activeRoles || []).length > 0) return null;

  const { data: viewer, error: viewerError } = await supabase
    .from('cds_group_admins')
    .insert({
      membership_id: membershipId,
      role: 'viewer',
      granted_by: actorId,
    })
    .select('id, role')
    .single();

  if (viewerError) throw viewerError;
  return viewer;
}

async function tryGrantReadOnlyAccessAfterTransfer({ groupId, membershipId, actorId }) {
  try {
    return await grantReadOnlyAccessAfterTransfer({ groupId, membershipId, actorId });
  } catch (error) {
    console.error('Failed to grant read-only access after transfer:', error.message);
    return null;
  }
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
  actorIsPlatformAdmin = false,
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

  if (!actorIsPlatformAdmin) {
    const actorMembershipId = await getActorMembershipId({ groupId, actorId });
    if (!actorMembershipId || actorMembershipId !== existing.membership_id) {
      const err = new Error('You can only transfer your own role or position.');
      err.statusCode = 403;
      throw err;
    }
  }

  if (targetMembershipId === existing.membership_id) {
    const err = new Error(
      actorIsPlatformAdmin
        ? 'This position is already held by the selected member'
        : 'You cannot transfer this position to yourself'
    );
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

  const { data: targetActivePosition, error: targetActivePosError } = await supabase
    .from('leadership_assignments')
    .select('id, position')
    .eq('membership_id', targetMembershipId)
    .is('ends_on', null)
    .maybeSingle();

  if (targetActivePosError) throw targetActivePosError;
  if (targetActivePosition) {
    const err = new Error(
      `The incoming member already holds an active position ("${targetActivePosition.position}"). A member cannot hold more than one position.`
    );
    err.statusCode = 409;
    throw err;
  }

  const { data: outgoingAdmins, error: outgoingAdminsError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', existing.membership_id)
    .is('revoked_at', null);

  if (outgoingAdminsError) throw outgoingAdminsError;

  // Read-only (viewer) access is never handed to the incoming holder; the
  // outgoing holder simply keeps it (see grantReadOnlyAccessAfterTransfer).
  const rolesToTransfer = (outgoingAdmins || []).filter((row) => row.role !== 'viewer');

  // If the outgoing holder has admin role(s) to transfer, ensure target doesn't already hold a role and has a login/email before mutating anything.
  if (rolesToTransfer.length > 0) {
    const { data: targetActiveRole, error: targetActiveRoleError } = await supabase
      .from('cds_group_admins')
      .select('id, role')
      .eq('membership_id', targetMembershipId)
      .is('revoked_at', null)
      .maybeSingle();

    if (targetActiveRoleError) throw targetActiveRoleError;
    if (targetActiveRole) {
      const err = new Error(
        `The incoming member already holds an active role ("${targetActiveRole.role}"). A member cannot hold more than one role.`
      );
      err.statusCode = 409;
      throw err;
    }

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
        isTransfer: true,
      });
      if (granted?.inviteSent) inviteSent = true;
    } catch (grantErr) {
      // Ignore if target member already holds this exact role.
      if (grantErr.statusCode !== 409) {
        throw grantErr;
      }
    }

    await revokeAdminRoleDirect({ adminId: adminRow.id, actorId });

    transferredRoles.push(adminRow.role);
  }

  // Keep the outgoing holder read-only in this group until an admin revokes
  // it. GrantReadOnlyAccessAfterTransfer is a no-op if the outgoing holder
  // already holds another active role, so a position-only holder (no system
  // role to hand over) ends up view-only here as well.
  const readOnlyAccess = await tryGrantReadOnlyAccessAfterTransfer({
    groupId,
    membershipId: existing.membership_id,
    actorId,
  });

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
      outgoing_read_only_access_id: readOnlyAccess?.id ?? null,
    },
  });

  if (auditError) {
    console.error('Failed to log leadership transfer:', auditError.message);
  }

  return {
    previousAssignmentId: assignmentId,
    newAssignment,
    transferredRoles,
    readOnlyAccess,
    inviteSent,
    targetMember: {
      membershipId: targetMembershipId,
      stateCode: targetMembership.members?.state_code,
      fullName: targetMembership.members?.full_name,
    },
  };
}

export async function transferGroupAdminRole({
  groupId,
  adminId,
  targetMembershipId,
  email,
  password,
  actorId,
  actorRole,
  actorIsPlatformAdmin = false,
}) {
  const { data: existing, error: findError } = await supabase
    .from('cds_group_admins')
    .select(
      `
        id,
        membership_id,
        role,
        revoked_at,
        memberships!inner (
          cds_group_id,
          member_id,
          members!inner (
            state_code,
            full_name
          )
        )
      `
    )
    .eq('id', adminId)
    .eq('memberships.cds_group_id', groupId)
    .maybeSingle();

  if (findError) throw findError;

  if (!existing) {
    const err = new Error('Administrator role assignment not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  if (existing.revoked_at !== null) {
    const err = new Error('Only an active role can be transferred.');
    err.statusCode = 400;
    throw err;
  }

  if (existing.role === 'viewer') {
    const err = new Error(
      'Read-only access cannot be transferred. It can only be revoked from Leadership & Admin.'
    );
    err.statusCode = 400;
    throw err;
  }

  if (!actorIsPlatformAdmin) {
    const actorMembershipId = await getActorMembershipId({ groupId, actorId });
    if (!actorMembershipId || actorMembershipId !== existing.membership_id) {
      const err = new Error('You can only transfer your own role or position.');
      err.statusCode = 403;
      throw err;
    }
  }

  if (targetMembershipId === existing.membership_id) {
    const err = new Error(
      actorIsPlatformAdmin
        ? 'This role is already held by the selected member'
        : 'You cannot transfer this role to yourself'
    );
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

  const { data: targetActiveRole, error: targetActiveRoleError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', targetMembershipId)
    .is('revoked_at', null)
    .maybeSingle();

  if (targetActiveRoleError) throw targetActiveRoleError;
  if (targetActiveRole) {
    const err = new Error(
      `The incoming member already holds an active role ("${targetActiveRole.role}"). A member cannot hold more than one role.`
    );
    err.statusCode = 409;
    throw err;
  }

  const { data: targetActivePosition, error: targetActivePositionError } = await supabase
    .from('leadership_assignments')
    .select('id, position')
    .eq('membership_id', targetMembershipId)
    .is('ends_on', null)
    .maybeSingle();

  if (targetActivePositionError) throw targetActivePositionError;
  if (targetActivePosition) {
    const err = new Error(
      `The incoming member already holds an active position ("${targetActivePosition.position}") and cannot receive a role.`
    );
    err.statusCode = 409;
    throw err;
  }

  const granted = await grantGroupAdminRole({
    groupId,
    membershipId: targetMembershipId,
    role: existing.role,
    email,
    password,
    actorId,
    actorRole,
    actorIsPlatformAdmin,
    isTransfer: true,
  });

  try {
    await revokeAdminRoleDirect({ adminId, actorId });
  } catch (revokeError) {
    await supabase
      .from('cds_group_admins')
      .update({ revoked_at: new Date().toISOString(), revoked_by: actorId })
      .eq('id', granted.id)
      .catch(() => {});
    throw revokeError;
  }

  // Keep the outgoing holder read-only in this group until an admin revokes it.
  const readOnlyAccess = await tryGrantReadOnlyAccessAfterTransfer({
    groupId,
    membershipId: existing.membership_id,
    actorId,
  });

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'admin_role_transferred',
    entity_type: 'cds_group_admin',
    entity_id: granted.id,
    old_values: {
      previous_admin_id: adminId,
      from_membership_id: existing.membership_id,
      role: existing.role,
    },
    new_values: {
      new_admin_id: granted.id,
      to_membership_id: targetMembershipId,
      role: existing.role,
      outgoing_read_only_access_id: readOnlyAccess?.id ?? null,
    },
  });

  if (auditError) {
    console.error('Failed to log admin role transfer:', auditError.message);
  }

  return {
    previousAdminId: adminId,
    newAdmin: granted,
    transferredRole: existing.role,
    readOnlyAccess,
    inviteSent: Boolean(granted?.inviteSent),
    targetMember: {
      membershipId: targetMembershipId,
      stateCode: targetMembership.members?.state_code,
      fullName: targetMembership.members?.full_name,
    },
  };
}

export async function getGroupAdmins(groupId, { includeEmails = false } = {}) {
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
          member_id,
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

  const emailMap = includeEmails
    ? await getEmailsByMemberIds((admins || []).map((row) => row.memberships?.member_id))
    : new Map();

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
    ...(includeEmails ? { email: emailMap.get(row.memberships.member_id) ?? null } : {}),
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
  actorIsPlatformAdmin = false,
  isTransfer = false,
}) {
  if (!isTransfer) {
    assertActorCanAssignRole({ actorRole, actorIsPlatformAdmin, role });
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

  const { data: existingActiveRole, error: activeRoleCheckError } = await supabase
    .from('cds_group_admins')
    .select('id, role')
    .eq('membership_id', membershipId)
    .is('revoked_at', null)
    .maybeSingle();

  if (activeRoleCheckError) throw activeRoleCheckError;
  if (existingActiveRole) {
    const err = new Error(
      `This member already holds an active administrative role ("${existingActiveRole.role}"). A member cannot hold more than one role.`
    );
    err.statusCode = 409;
    throw err;
  }

  // Non-transfer grants cannot take a singular role another member holds,
  // unless the actor is Platform Admin/Admin, who may reassign it: the
  // current holder's grant is revoked and the role goes to the new member.
  // Transfers skip this because the outgoing holder is revoked right after.
  if (!isTransfer) {
    const takenHolder = await findActiveSingularRoleHolder({ groupId, role, membershipId });
    if (takenHolder) {
      if (canReassignTakenRole({ actorRole, actorIsPlatformAdmin })) {
        await revokeAdminRoleDirect({ adminId: takenHolder.id, actorId });
      } else {
        throw roleTakenError(role, takenHolder);
      }
    }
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

  if (existingProfile) {
    // Re-enable login if previously banned on revocation, and resend invite if still unconfirmed.
    try {
      const { data: existingUserData } = await supabase.auth.admin.getUserById(existingProfile.id);
      const existingUser = existingUserData?.user;
      if (existingUser?.banned_until) {
        await supabase.auth.admin.updateUserById(existingProfile.id, { ban_duration: 'none' });
      }
      if (existingUser && !existingUser.email_confirmed_at) {
        const targetEmail =
          (typeof email === 'string' && email.trim().toLowerCase()) || existingUser.email;
        if (targetEmail) {
          const recipientName =
            existingUser.user_metadata?.full_name ||
            membership.members?.full_name?.trim() ||
            'CDS Administrator';
          try {
            await sendPasswordResetEmail({
              email: targetEmail,
              recipientName,
              redirectTo: getClientInviteRedirectUrl(),
            });
            inviteSent = true;
            normalizedEmail = targetEmail;
          } catch {
            // Non-fatal: the role can still be granted even if the invite email fails.
          }
        }
      }
    } catch {
      // Non-fatal: proceed with role grant even if invite resend check fails
    }
  } else {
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

    let authData;
    if (rawPassword) {
      if (rawPassword.length < 8) {
        const err = new Error('Password must be at least 8 characters.');
        err.statusCode = 400;
        throw err;
      }
      const { data, error: createError } = await supabase.auth.admin.createUser({
        email: normalizedEmail,
        password: rawPassword,
        email_confirm: true,
        user_metadata: {
          full_name: memberFullName,
        },
      });
      if (createError) {
        const err = new Error(`Login invite failed: ${createError.message}`);
        err.statusCode = 400;
        throw err;
      }
      authData = data;
    } else {
      try {
        const inviteUser = await sendInviteEmail({
          email: normalizedEmail,
          fullName: memberFullName,
          redirectTo: getClientInviteRedirectUrl(),
          groupId,
        });

        if (!inviteUser?.id) {
          const err = new Error('Login invite failed: the invite user was not created.');
          err.statusCode = 400;
          throw err;
        }

        authData = { user: inviteUser };
        inviteSent = true;
      } catch (sendError) {
        if (sendError.createdAuthUserId) {
          await supabase.auth.admin.deleteUser(sendError.createdAuthUserId).catch(() => {});
        }
        const err = new Error(`Login invite failed: ${sendError.message}`);
        err.statusCode = 400;
        throw err;
      }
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
      await supabase
        .from('profiles')
        .delete()
        .eq('id', createdAuthUserId)
        .catch(() => {});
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

export async function revokeGroupAdminRole({
  groupId,
  adminId,
  actorId,
  actorRole,
  actorIsPlatformAdmin = false,
}) {
  const { data: target, error: findError } = await supabase
    .from('cds_group_admins')
    .select(
      `
        id,
        membership_id,
        role,
        revoked_at,
        memberships!inner (
          cds_group_id,
          member_id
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

  if (!actorIsPlatformAdmin) {
    if (actorRole === 'vice_president' && target.role !== 'viewer') {
      const err = new Error('A Vice President can only revoke the "viewer" role.');
      err.statusCode = 403;
      throw err;
    }

    if (actorRole === 'president' && !['viewer', 'payment_recorder', 'pro'].includes(target.role)) {
      const err = new Error('A President can only revoke "viewer", "payment_recorder", and "pro" roles.');
      err.statusCode = 403;
      throw err;
    }

    if (actorRole === 'admin' && target.role === 'admin') {
      const err = new Error('Only a Platform Admin can revoke an "admin" role.');
      err.statusCode = 403;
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

  // If the member has no remaining active admin roles (and is not a Platform Admin), disable their auth login and sign out active sessions.
  const memberId = target.memberships?.member_id;
  if (memberId) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, is_platform_admin')
        .eq('member_id', memberId)
        .maybeSingle();

      if (profile && !profile.is_platform_admin) {
        const { count: remainingActiveCount } = await supabase
          .from('cds_group_admins')
          .select('id, memberships!inner(member_id)', { count: 'exact', head: true })
          .eq('memberships.member_id', memberId)
          .is('revoked_at', null);

        if ((remainingActiveCount ?? 0) === 0) {
          await supabase.auth.admin.updateUserById(profile.id, { ban_duration: '876000h' });
          await supabase.auth.admin.signOut(profile.id).catch(() => {});
        }
      }
    } catch (banErr) {
      console.error('Failed to disable auth login after role revocation:', banErr.message);
    }
  }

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

export async function updateMemberLoginEmail({ groupId, membershipId, email, actorId }) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    const err = new Error('Please provide a valid email address.');
    err.statusCode = 400;
    throw err;
  }

  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, member_id, members!inner(state_code, full_name)')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, is_platform_admin')
    .eq('member_id', membership.member_id)
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile) {
    const err = new Error('This member does not have a login account attached.');
    err.statusCode = 404;
    throw err;
  }

  const { data: existingUserData, error: userFetchError } = await supabase.auth.admin.getUserById(
    profile.id
  );
  if (userFetchError || !existingUserData?.user) {
    const err = new Error('Auth account not found for this member.');
    err.statusCode = 404;
    throw err;
  }

  const oldEmail = existingUserData.user.email || null;
  const { error: updateAuthError } = await supabase.auth.admin.updateUserById(profile.id, {
    email: normalizedEmail,
    email_confirm: true,
  });

  if (updateAuthError) {
    const err = new Error(`Failed to update email: ${updateAuthError.message}`);
    err.statusCode = 400;
    throw err;
  }

  let setupEmailSent = false;
  if (!existingUserData.user.last_sign_in_at) {
    try {
      await sendPasswordResetEmail({
        email: normalizedEmail,
        recipientName: membership.members?.full_name?.trim(),
        redirectTo: getClientInviteRedirectUrl(),
      });
      setupEmailSent = true;
    } catch {
      setupEmailSent = false;
    }
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_login_email_updated',
    entity_type: 'profile',
    entity_id: profile.id,
    old_values: { membership_id: membershipId, email: oldEmail },
    new_values: {
      membership_id: membershipId,
      email: normalizedEmail,
      setup_email_sent: setupEmailSent,
    },
  });

  if (auditError) {
    console.error('Failed to log login email update:', auditError.message);
  }

  return {
    membershipId,
    email: normalizedEmail,
    setupEmailSent,
  };
}

export async function unlinkMemberLogin({ groupId, membershipId, actorId }) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, member_id')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
    err.statusCode = 404;
    throw err;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, is_platform_admin')
    .eq('member_id', membership.member_id)
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile) {
    const err = new Error('This member does not have a login account attached.');
    err.statusCode = 404;
    throw err;
  }

  if (profile.is_platform_admin) {
    const err = new Error('Cannot unlink a Platform Admin account from a CDS group.');
    err.statusCode = 403;
    throw err;
  }

  const { data: existingUserData } = await supabase.auth.admin.getUserById(profile.id);
  const oldEmail = existingUserData?.user?.email || null;

  const { error: unlinkErr } = await supabase
    .from('profiles')
    .update({ member_id: null })
    .eq('id', profile.id);

  if (unlinkErr) throw unlinkErr;

  let authDeleted = false;
  if (existingUserData?.user && !existingUserData.user.last_sign_in_at) {
    await supabase
      .from('profiles')
      .delete()
      .eq('id', profile.id)
      .catch(() => {});
    const { error: delErr } = await supabase.auth.admin.deleteUser(profile.id);
    if (!delErr) authDeleted = true;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_login_unlinked',
    entity_type: 'profile',
    entity_id: profile.id,
    old_values: { membership_id: membershipId, email: oldEmail },
    new_values: { auth_deleted: authDeleted },
  });

  if (auditError) {
    console.error('Failed to log login unlink:', auditError.message);
  }

  return {
    membershipId,
    unlinkedEmail: oldEmail,
    authDeleted,
  };
}

export async function resendMemberInvite({ groupId, membershipId, actorId }) {
  const { data: membership, error: membershipError } = await supabase
    .from('memberships')
    .select('id, member_id, members!inner(full_name)')
    .eq('id', membershipId)
    .eq('cds_group_id', groupId)
    .maybeSingle();

  if (membershipError) throw membershipError;
  if (!membership) {
    const err = new Error('Membership not found in this CDS group.');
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
    const err = new Error('This member does not have a login account attached yet.');
    err.statusCode = 404;
    throw err;
  }

  const { data: userData, error: userErr } = await supabase.auth.admin.getUserById(profile.id);
  const authUser = userData?.user;
  if (userErr || !authUser?.email) {
    const err = new Error('No email address found for this member login account.');
    err.statusCode = 404;
    throw err;
  }

  const redirectTo = getClientInviteRedirectUrl();
  const recipientName =
    authUser.user_metadata?.full_name ||
    membership.members?.full_name?.trim() ||
    'CDS Administrator';

  try {
    await sendPasswordResetEmail({
      email: authUser.email,
      recipientName,
      redirectTo,
    });
  } catch (sendError) {
    const err = new Error(`Failed to send invite link: ${sendError.message}`);
    err.statusCode = 400;
    throw err;
  }

  const { error: auditError } = await supabase.from('audit_logs').insert({
    cds_group_id: groupId,
    actor_id: actorId,
    action: 'member_invite_resent',
    entity_type: 'profile',
    entity_id: profile.id,
    new_values: { membership_id: membershipId },
  });

  if (auditError) {
    console.error('Failed to log invite resend:', auditError.message);
  }

  return { membershipId, sent: true };
}
