import { Router } from 'express';

import {
  registerMemberController,
  markMemberRelocatedController,
  updateMemberController,
  clearMemberController,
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
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary'),
  registerMemberController
);

router.get(
  '/groups/:groupId/members',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupMembersController
);

router.get(
  '/groups/:groupId/members/clearance',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getClearanceMembersController
);

router.get(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupMemberDetailsController
);

router.patch(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary'),
  updateMemberController
);

router.patch(
  '/groups/:groupId/members/:membershipId/relocate',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary'),
  markMemberRelocatedController
);

router.post(
  '/groups/:groupId/members/:membershipId/clear',
  authenticateUser,
  authorizeGroupRole('treasurer'),
  clearMemberController
);

export default router;
