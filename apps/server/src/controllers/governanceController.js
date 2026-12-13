import {
  getLeadershipAssignments,
  assignLeadershipPosition,
  endLeadershipAssignment,
  transferLeadershipPosition,
  transferGroupAdminRole,
  getGroupAdmins,
  grantGroupAdminRole,
  revokeGroupAdminRole,
  getGroupAuditLogs,
  updateMemberLoginEmail,
  unlinkMemberLogin,
} from '../services/governanceService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_ROLES = [
  'admin',
  'president',
  'vice_president',
  'secretary',
  'treasurer',
  'payment_recorder',
  'pro',
  'viewer',
];

function isValidIsoDate(dateString) {
  if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return false;
  }
  const parsed = new Date(`${dateString}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateString;
}

export async function getLeadershipController(req, res, next) {
  try {
    const data = await getLeadershipAssignments(req.params.groupId, {
      includeEmails: Boolean(req.groupAdmin?.isPlatformAdmin),
    });
    return res.status(200).json({
      status: 'success',
      message: 'Leadership assignments retrieved successfully.',
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function assignLeadershipController(req, res, next) {
  try {
    const { groupId } = req.params;
    const {
      membershipId,
      position,
      monthlyDuesExempt = true,
      startsOn,
      endsOn,
      role,
      email,
      password,
    } = req.body;

    if (!membershipId || !UUID_REGEX.test(membershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid membershipId UUID is required.',
      });
    }

    if (typeof position !== 'string' || !position.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Leadership position name is required.',
      });
    }

    if (role !== undefined && role !== null && role !== '' && !ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({
        status: 'error',
        message: `Role must be one of: ${ALLOWED_ROLES.join(', ')}.`,
      });
    }

    if (!isValidIsoDate(startsOn)) {
      return res.status(400).json({
        status: 'error',
        message: 'startsOn must be a valid date in YYYY-MM-DD format.',
      });
    }

    if (endsOn !== undefined && endsOn !== null && !isValidIsoDate(endsOn)) {
      return res.status(400).json({
        status: 'error',
        message: 'endsOn must be a valid date in YYYY-MM-DD format.',
      });
    }

    const result = await assignLeadershipPosition({
      groupId,
      membershipId,
      position,
      monthlyDuesExempt,
      startsOn,
      endsOn,
      role: role || null,
      email,
      password,
      actorId: req.user.id,
      actorRole: req.groupAdmin.role,
      actorIsPlatformAdmin: Boolean(req.groupAdmin?.isPlatformAdmin),
    });

    return res.status(201).json({
      status: 'success',
      message: 'Leadership position assigned successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function endLeadershipController(req, res, next) {
  try {
    const { groupId, assignmentId } = req.params;
    const { endsOn } = req.body;

    if (!UUID_REGEX.test(assignmentId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid assignmentId UUID is required.',
      });
    }

    const effectiveEnd = endsOn || new Date().toISOString().slice(0, 10);
    if (!isValidIsoDate(effectiveEnd)) {
      return res.status(400).json({
        status: 'error',
        message: 'endsOn must be a valid date in YYYY-MM-DD format.',
      });
    }

    const result = await endLeadershipAssignment({
      groupId,
      assignmentId,
      endsOn: effectiveEnd,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Leadership assignment ended successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function transferLeadershipController(req, res, next) {
  try {
    const { groupId, assignmentId } = req.params;
    const {
      targetMembershipId,
      transferDate = new Date().toISOString().slice(0, 10),
      email,
      password,
    } = req.body;

    if (!assignmentId || !UUID_REGEX.test(assignmentId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid assignmentId UUID is required.',
      });
    }

    if (!targetMembershipId || !UUID_REGEX.test(targetMembershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid targetMembershipId UUID is required.',
      });
    }

    if (!isValidIsoDate(transferDate)) {
      return res.status(400).json({
        status: 'error',
        message: 'transferDate must be a valid date in YYYY-MM-DD format.',
      });
    }

    const result = await transferLeadershipPosition({
      groupId,
      assignmentId,
      targetMembershipId,
      transferDate,
      email,
      password,
      actorId: req.user.id,
      actorRole: req.groupAdmin.role,
      actorIsPlatformAdmin: Boolean(req.groupAdmin?.isPlatformAdmin),
    });

    return res.status(200).json({
      status: 'success',
      message: [
        `Position transferred to ${result.targetMember.fullName || result.targetMember.stateCode}.`,
        result.inviteSent ? 'An invite link was sent to set their own password.' : '',
        result.readOnlyAccess
          ? 'The previous holder now has read-only access until it is revoked.'
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function transferGroupAdminController(req, res, next) {
  try {
    const { groupId, adminId } = req.params;
    const { targetMembershipId, email, password } = req.body;

    if (!adminId || !UUID_REGEX.test(adminId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid adminId UUID is required.',
      });
    }

    if (!targetMembershipId || !UUID_REGEX.test(targetMembershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid targetMembershipId UUID is required.',
      });
    }

    const result = await transferGroupAdminRole({
      groupId,
      adminId,
      targetMembershipId,
      email,
      password,
      actorId: req.user.id,
      actorRole: req.groupAdmin.role,
      actorIsPlatformAdmin: Boolean(req.groupAdmin?.isPlatformAdmin),
    });

    return res.status(200).json({
      status: 'success',
      message: [
        `Role "${result.transferredRole}" transferred to ${result.targetMember.fullName || result.targetMember.stateCode}.`,
        result.inviteSent ? 'An invite link was sent to set their own password.' : '',
        result.readOnlyAccess
          ? 'The previous holder now has read-only access until it is revoked.'
          : '',
      ]
        .filter(Boolean)
        .join(' '),
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getGroupAdminsController(req, res, next) {
  try {
    const admins = await getGroupAdmins(req.params.groupId, {
      includeEmails: Boolean(req.groupAdmin?.isPlatformAdmin),
    });
    return res.status(200).json({
      status: 'success',
      message: 'Group administrators retrieved successfully.',
      data: admins,
    });
  } catch (error) {
    next(error);
  }
}

export async function grantGroupAdminController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { membershipId, role, email, password } = req.body;

    if (!membershipId || !UUID_REGEX.test(membershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid membershipId UUID is required.',
      });
    }

    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({
        status: 'error',
        message: `Role must be one of: ${ALLOWED_ROLES.join(', ')}.`,
      });
    }

    const result = await grantGroupAdminRole({
      groupId,
      membershipId,
      role,
      email,
      password,
      actorId: req.user.id,
      actorRole: req.groupAdmin.role,
      actorIsPlatformAdmin: Boolean(req.groupAdmin?.isPlatformAdmin),
    });

    return res.status(201).json({
      status: 'success',
      message: result.loginCreated
        ? 'Administrative role granted and login account created.'
        : 'Administrative role granted successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function revokeGroupAdminController(req, res, next) {
  try {
    const { groupId, adminId } = req.params;

    if (!UUID_REGEX.test(adminId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid adminId UUID is required.',
      });
    }

    const result = await revokeGroupAdminRole({
      groupId,
      adminId,
      actorId: req.user.id,
      actorRole: req.groupAdmin.role,
      actorIsPlatformAdmin: Boolean(req.groupAdmin?.isPlatformAdmin),
    });

    return res.status(200).json({
      status: 'success',
      message: 'Administrative role revoked successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getGroupAuditLogsController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { page = '1', limit = '25' } = req.query;

    const parsedPage = Number(page);
    const parsedLimit = Number(limit);

    if (
      !Number.isInteger(parsedPage) ||
      parsedPage < 1 ||
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 100
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'Page must be a positive integer and limit must be between 1 and 100.',
      });
    }

    const result = await getGroupAuditLogs({
      groupId,
      page: parsedPage,
      limit: parsedLimit,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Audit logs retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateMemberLoginEmailController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;
    const { email } = req.body;

    if (!UUID_REGEX.test(membershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid membershipId UUID is required.',
      });
    }

    const result = await updateMemberLoginEmail({
      groupId,
      membershipId,
      email,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: result.setupEmailSent
        ? `Login email updated to ${result.email} and password setup link sent.`
        : `Login email updated to ${result.email}.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function unlinkMemberLoginController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;

    if (!UUID_REGEX.test(membershipId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid membershipId UUID is required.',
      });
    }

    const result = await unlinkMemberLogin({
      groupId,
      membershipId,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Login account unlinked from member.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
