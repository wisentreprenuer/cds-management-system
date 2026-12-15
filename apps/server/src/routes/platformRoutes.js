import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import {
  getPlatformGroupsController,
  createPlatformGroupController,
  getPublicLookupAnalyticsController,
  getPlatformAnalyticsController,
} from '../controllers/platformController.js';

const router = Router();

router.get('/platform/groups', authenticateUser, requirePlatformAdmin, getPlatformGroupsController);

router.get(
  '/platform/analytics/public-lookups',
  authenticateUser,
  requirePlatformAdmin,
  getPublicLookupAnalyticsController
);

router.get(
  '/platform/analytics',
  authenticateUser,
  requirePlatformAdmin,
  getPlatformAnalyticsController
);

router.post(
  '/platform/groups',
  authenticateUser,
  requirePlatformAdmin,
  createPlatformGroupController
);

export default router;
