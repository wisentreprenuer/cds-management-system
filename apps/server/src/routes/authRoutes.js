import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { getMyGroupsController } from '../controllers/authController.js';

const router = Router();

router.get('/auth/groups', authenticateUser, getMyGroupsController);

export default router;
