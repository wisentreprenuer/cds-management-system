// paymentRoutes.js

import { Router } from 'express';

import { createPayment } from '../controllers/paymentController.js';

import { authenticateUser } from '../middleware/authenticateUser.js';

import { authorizeGroupRole } from '../middleware/authorizeGroupRole.js';

import { createPaymentAllocation } from '../controllers/paymentAllocationController.js';

import {
  getFinancialSummary,
  getGroupPaymentsController,
  getPaymentDetailsController,
} from '../controllers/paymentQueryController.js';

import {
  getMonthlyDuesAnalyticsController,
  getGroupDashboardSummaryController,
} from '../controllers/monthlyDuesAnalyticsController.js';

import {
  aiParseBulkPaymentController,
  aiExecuteBulkPaymentController,
} from '../controllers/aiBulkPaymentController.js';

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
  '/groups/:groupId/payments',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupPaymentsController
);

router.get(
  '/groups/:groupId/payments/:paymentId',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getPaymentDetailsController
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

router.get(
  '/groups/:groupId/analytics/dashboard',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder', 'viewer'),
  getGroupDashboardSummaryController
);

router.post(
  '/groups/:groupId/payments/ai-parse',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder'),
  aiParseBulkPaymentController
);

router.post(
  '/groups/:groupId/payments/ai-execute',
  authenticateUser,
  authorizeGroupRole('owner', 'admin', 'treasurer', 'payment_recorder'),
  aiExecuteBulkPaymentController
);

export default router;
