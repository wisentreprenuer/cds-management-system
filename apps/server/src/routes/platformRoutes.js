import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { requirePlatformAdmin } from '../middleware/requirePlatformAdmin.js';
import {
  getPlatformGroupsController,
  createPlatformGroupController,
} from '../controllers/platformController.js';

const router = Router();

router.get('/platform/groups', authenticateUser, requirePlatformAdmin, getPlatformGroupsController);

router.post(
  '/platform/groups',
  authenticateUser,
  requirePlatformAdmin,
  createPlatformGroupController
);

export default router;
