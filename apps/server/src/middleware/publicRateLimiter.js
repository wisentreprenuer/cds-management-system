import { rateLimit } from 'express-rate-limit';
import { recordActivityEvent } from '../services/platformAnalyticsService.js';

export const publicRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    status: 'error',
    message: 'Too many lookup attempts. Please try again later.',
  },
  handler(req, res) {
    void recordActivityEvent({
      eventType: 'lookup_rate_limited',
      success: false,
      failureReason: 'rate_limited',
      metadata: {
        endpoint: 'public_lookup',
        path: String(req.originalUrl || '').split('?')[0].slice(0, 200),
      },
    });
    return res.status(429).json({
      status: 'error',
      message: 'Too many lookup attempts. Please try again later.',
    });
  },
});
