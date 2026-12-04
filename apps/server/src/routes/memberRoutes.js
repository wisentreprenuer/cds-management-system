import { Router } from 'express';

import {
  registerMemberController,
  markMemberRelocatedController,
  updateMemberController,
} from '../controllers/memberController.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import {
  getGroupMembersController,
  getGroupMemberDetailsController,
} from '../controllers/memberQueryController.js';

const router = Router();

router.post(
  '/groups/:groupId/members',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  registerMemberController
);

router.get(
  '/groups/:groupId/members',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupMembersController
);

router.get(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupMemberDetailsController
);

router.patch(
  '/groups/:groupId/members/:membershipId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  updateMemberController
);

router.patch(
  '/groups/:groupId/members/:membershipId/relocate',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  markMemberRelocatedController
);

export default router;
