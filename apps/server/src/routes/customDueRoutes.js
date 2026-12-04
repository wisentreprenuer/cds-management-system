//  customDueRoutes.js

import { Router } from 'express';

import {
    createCustomDueController
} from '../controllers/customDueController.js';

import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';

const router = Router();

router.post(
    '/groups/:groupId/dues',
    authenticateUser,
    authorizeGroupRole('owner', 'admin'),
    createCustomDueController
);

export default router;