import { Router } from 'express';
import { publicRateLimiter } from '../middleware/publicRateLimiter.js';

import {
    publicMemberLookupController
} from '../controllers/publicMemberLookupController.js';

const router = Router();

router.post(
    '/members/lookup',
    publicRateLimiter,
    publicMemberLookupController
);

export default router;