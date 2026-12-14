import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import {
  getLeadershipController,
  assignLeadershipController,
  endLeadershipController,
  transferLeadershipController,
  transferGroupAdminController,
  getGroupAdminsController,
  grantGroupAdminController,
  revokeGroupAdminController,
  getGroupAuditLogsController,
  updateMemberLoginEmailController,
  unlinkMemberLoginController,
} from '../controllers/governanceController.js';

const router = Router();

router.get(
  '/groups/:groupId/leadership',
  authenticateUser,
  authorizeGroupRole(
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'viewer',
    'pro'
  ),
  getLeadershipController
);

router.post(
  '/groups/:groupId/leadership',
  authenticateUser,
  authorizeGroupRole('admin', 'president'),
  assignLeadershipController
);

router.patch(
  '/groups/:groupId/leadership/:assignmentId/end',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president'),
  endLeadershipController
);

router.post(
  '/groups/:groupId/leadership/:assignmentId/transfer',
  authenticateUser,
  authorizeGroupRole(
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'pro',
    'viewer'
  ),
  transferLeadershipController
);

router.get(
  '/groups/:groupId/admins',
  authenticateUser,
  authorizeGroupRole(
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'viewer',
    'pro'
  ),
  getGroupAdminsController
);

router.post(
  '/groups/:groupId/admins',
  authenticateUser,
  authorizeGroupRole('admin', 'president'),
  grantGroupAdminController
);

router.patch(
  '/groups/:groupId/admins/:adminId/revoke',
  authenticateUser,
  authorizeGroupRole('admin', 'president'),
  revokeGroupAdminController
);

router.post(
  '/groups/:groupId/admins/:adminId/transfer',
  authenticateUser,
  authorizeGroupRole(
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'pro',
    'viewer'
  ),
  transferGroupAdminController
);

router.get(
  '/groups/:groupId/audit-logs',
  authenticateUser,
  authorizeGroupRole(
    'admin',
    'president',
    'vice_president',
    'secretary',
    'treasurer',
    'payment_recorder',
    'viewer',
    'pro'
  ),
  getGroupAuditLogsController
);

router.patch(
  '/groups/:groupId/members/:membershipId/login-email',
  authenticateUser,
  requirePlatformAdmin,
  updateMemberLoginEmailController
);

router.delete(
  '/groups/:groupId/members/:membershipId/login',
  authenticateUser,
  requirePlatformAdmin,
  unlinkMemberLoginController
);

export default router;
