// paymentRoutes.js

import { Router } from 'express';

import { createPayment } from '../controllers/paymentController.js';

import { authenticateUser } from '../middleware/authenticateUser.js';

import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';

import { createPaymentAllocation } from '../controllers/paymentAllocationController.js';

import { getFinancialSummary } from '../controllers/paymentQueryController.js';

import { getMonthlyDuesAnalyticsController } from '../controllers/monthlyDuesAnalyticsController.js';

const router = Router();

router.post(
  '/groups/:groupId/payments',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder'),
  createPayment
);

router.post(
  '/groups/:groupId/payments/:paymentId/allocations',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder'),
  createPaymentAllocation
);

router.get(
  '/groups/:groupId/members/:stateCode/financial-summary',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getFinancialSummary
);

router.get(
  '/groups/:groupId/analytics/monthly-dues',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getMonthlyDuesAnalyticsController
);

export default router;
