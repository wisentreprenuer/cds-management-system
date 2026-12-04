import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import {
  getLeadershipController,
  assignLeadershipController,
  endLeadershipController,
  getGroupAdminsController,
  grantGroupAdminController,
  revokeGroupAdminController,
  getGroupAuditLogsController,
} from '../controllers/governanceController.js';

const router = Router();

router.get(
  '/groups/:groupId/leadership',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getLeadershipController
);

router.post(
  '/groups/:groupId/leadership',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  assignLeadershipController
);

router.patch(
  '/groups/:groupId/leadership/:assignmentId/end',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  endLeadershipController
);

router.get(
  '/groups/:groupId/admins',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupAdminsController
);

router.post(
  '/groups/:groupId/admins',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  grantGroupAdminController
);

router.patch(
  '/groups/:groupId/admins/:adminId/revoke',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  revokeGroupAdminController
);

router.get(
  '/groups/:groupId/audit-logs',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'viewer'),
  getGroupAuditLogsController
);

export default router;
