// paymentRoutes.js

import { Router } from 'express';

import { createPayment, createMemberAdvanceMonth } from '../controllers/paymentController.js';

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
  getMonthlyDuesPerformanceController,
  getMonthlyDefaultersController,
} from '../controllers/monthlyDuesAnalyticsController.js';

import {
  aiParseBulkPaymentController,
  aiExecuteBulkPaymentController,
  aiAssistRunController,
  aiAssistChatController,
  aiAssistReverseController,
} from '../controllers/aiAssistController.js';

const router = Router();

router.post(
  '/groups/:groupId/payments',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  createPayment
);

router.post(
  '/groups/:groupId/members/:stateCode/advance-month',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  createMemberAdvanceMonth
);

router.post(
  '/groups/:groupId/payments/:paymentId/allocations',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  createPaymentAllocation
);

router.get(
  '/groups/:groupId/payments',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getGroupPaymentsController
);

router.get(
  '/groups/:groupId/payments/:paymentId',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getPaymentDetailsController
);

router.get(
  '/groups/:groupId/members/:stateCode/financial-summary',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getFinancialSummary
);

router.get(
  '/groups/:groupId/analytics/monthly-dues/performance',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getMonthlyDuesPerformanceController
);

router.get(
  '/groups/:groupId/analytics/monthly-dues',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getMonthlyDuesAnalyticsController
);

router.get(
  '/groups/:groupId/analytics/monthly-defaulters',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getMonthlyDefaultersController
);

router.get(
  '/groups/:groupId/analytics/dashboard',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder', 'viewer', 'pro'),
  getGroupDashboardSummaryController
);

router.post(
  '/groups/:groupId/ai-assist/run',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder'),
  aiAssistRunController
);

router.post(
  '/groups/:groupId/ai-assist/chat',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder'),
  aiAssistChatController
);

router.post(
  '/groups/:groupId/ai-assist/reverse',
  authenticateUser,
  authorizeGroupRole('admin', 'president', 'vice_president', 'secretary', 'treasurer', 'payment_recorder'),
  aiAssistReverseController
);

router.post(
  '/groups/:groupId/payments/ai-parse',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  aiParseBulkPaymentController
);

router.post(
  '/groups/:groupId/payments/ai-execute',
  authenticateUser,
  authorizeGroupRole('treasurer', 'payment_recorder'),
  aiExecuteBulkPaymentController
);

export default router;
