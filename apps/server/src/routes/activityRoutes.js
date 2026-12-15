import { Router } from 'express';
import { recordActivityController } from '../controllers/activityController.js';

const router = Router();

// Public/auth-optional activity beacon (lookup page views, logins).
router.post('/analytics/activity', recordActivityController);

export default router;
