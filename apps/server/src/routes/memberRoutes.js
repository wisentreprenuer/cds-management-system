import { Router } from 'express';

import {
  registerMemberController,
  markMemberRelocatedController,
  updateMemberController,
  clearMemberController,
  waiveMemberObligationsController,
  updateObligationStatusController,
} from '../controllers/memberController.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import {
  getGroupMembersController,
  getGroupMemberDetailsController,
  getClearanceMembersController,
} from '../controllers/memberQueryController.js';

const router = Router();

router.post(
  '/groups/:groupId/members',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary'),
  registerMemberController
);

router.get(
  '/groups/:groupId/members',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getGroupMembersController
);

router.get(
  '/groups/:groupId/members/clearance',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getClearanceMembersController
);

router.get(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getGroupMemberDetailsController
);

router.patch(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary'),
  updateMemberController
);

router.patch(
  '/groups/:groupId/members/:membershipId/relocate',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary'),
  markMemberRelocatedController
);

router.post(
  '/groups/:groupId/members/:membershipId/clear',
  authenticateUser,
  authorizeGroupRole('treasurer'),
  clearMemberController
);

router.post(
  '/groups/:groupId/members/:membershipId/obligations/waive',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  waiveMemberObligationsController
);

router.patch(
  '/groups/:groupId/members/:membershipId/obligations/:obligationId/status',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  updateObligationStatusController
);

export default router;
