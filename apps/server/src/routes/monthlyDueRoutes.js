import { Router } from 'express';
import { authenticateUser } from '../middleware/authenticateUser.js';
import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';
import {
  getMonthlyDueConfigController,
  addMonthlyDueRateController,
  generateMonthlyObligationsController,
} from '../controllers/monthlyDueController.js';

const router = Router();

router.get(
  '/groups/:groupId/monthly-dues/config',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer'),
  getMonthlyDueConfigController
);

router.post(
  '/groups/:groupId/monthly-dues/rate',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president'),
  addMonthlyDueRateController
);

router.post(
  '/groups/:groupId/monthly-dues/generate',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'president', 'vice_president'),
  generateMonthlyObligationsController
);

export default router;
