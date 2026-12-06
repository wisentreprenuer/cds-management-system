// customDueRoutes.js

import { Router } from 'express';

import {
  createCustomDueController,
  getCustomDuesController,
  getCustomDueDetailsController,
} from '../controllers/customDueController.js';

import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';

const router = Router();

router.post(
  '/groups/:groupId/dues',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president'),
  createCustomDueController
);

router.get(
  '/groups/:groupId/dues',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getCustomDuesController
);

router.get(
  '/groups/:groupId/dues/:dueId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getCustomDueDetailsController
);

export default router;
