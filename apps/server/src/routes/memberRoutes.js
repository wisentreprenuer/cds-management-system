import { Router } from 'express';

import {
  registerMemberController,
  markMemberRelocatedController,
} from '../controllers/memberController.js';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import { getGroupMembersController } from '../controllers/memberQueryController.js';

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

router.patch(
  '/groups/:groupId/members/:membershipId/relocate',
  authenticateUser,
  authorizeGroupRole('owner', 'admin'),
  markMemberRelocatedController
);

export default router;
