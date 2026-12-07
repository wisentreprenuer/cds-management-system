import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import {
  getMyGroupsController,
  requestPasswordResetController,
} from '../controllers/authController.js';

const router = Router();

router.get('/auth/groups', authenticateUser, getMyGroupsController);
router.post('/auth/request-password-reset', requestPasswordResetController);

export default router;
