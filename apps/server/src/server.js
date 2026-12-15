// server.js

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { supabase } from './config/supabase.js';
import { authenticateUser } from './middleware/authenticateUser.js';
import { authorizeGroupRole } from './middleware/authorizeGroupRole.js';
import paymentRoutes from './routes/paymentRoutes.js';
import geographyRoutes from './routes/geographyRoutes.js';
import memberRoutes from './routes/memberRoutes.js';
import publicMemberRoutes from './routes/publicMemberRoutes.js';
import customDueRoutes from './routes/customDueRoutes.js';
import authRoutes from './routes/authRoutes.js';
import monthlyDueRoutes from './routes/monthlyDueRoutes.js';
import governanceRoutes from './routes/governanceRoutes.js';
import platformRoutes from './routes/platformRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import { recordActivityEvent } from './services/platformAnalyticsService.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  : null;

app.use(
  cors(
    allowedOrigins
      ? {
          origin: allowedOrigins,
          credentials: true,
        }
      : undefined
  )
);
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  const start = performance.now();
  res.on('finish', () => {
    const durationMs = Math.round(performance.now() - start);
    if (durationMs >= 200) {
      console.log(`[perf] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms`);
    }
    // Platform analytics: record 5xx errors and slow requests (best-effort).
    if (res.statusCode >= 500 || durationMs >= 3000) {
      void recordActivityEvent({
        eventType: res.statusCode >= 500 ? 'api_error' : 'api_slow_request',
        actorId: req.user?.id ?? null,
        success: res.statusCode < 500,
        failureReason: res.statusCode >= 500 ? `http_${res.statusCode}` : null,
        durationMs,
        metadata: {
          method: req.method,
          path: String(req.originalUrl || req.path || '').split('?')[0].slice(0, 200),
          status: res.statusCode,
        },
      });
    }
  });
  next();
});
app.use('/api', paymentRoutes);
app.use('/api/geography', geographyRoutes);
app.use('/api', memberRoutes);
app.use('/api', publicMemberRoutes);
app.use('/api', customDueRoutes);
app.use('/api', authRoutes);
app.use('/api', monthlyDueRoutes);
app.use('/api', governanceRoutes);
app.use('/api', platformRoutes);
app.use('/api', activityRoutes);

app.get('/api', (req, res) => {
  res.json({
    message: 'CDS Management API is running',
    status: 'success',
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/health/database', async (req, res) => {
  const { data, error } = await supabase.from('cds_groups').select('id').limit(1);

  if (error) {
    console.error('Database connection failed:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Database connection failed',
    });
  }

  res.json({
    status: 'ok',
    message: 'Database connection successful',
  });
});

app.get('/api/auth/me', authenticateUser, (req, res) => {
  res.json({
    status: 'success',
    user: {
      id: req.user.id,
      email: req.user.email,
    },
  });
});

app.get(
  '/api/groups/:groupId/admin-test',
  authenticateUser,
  authorizeGroupRole('president', 'admin'),
  (req, res) => {
    res.json({
      status: 'success',
      message: 'You have administrative access to this CDS group.',
      role: req.groupAdmin.role,
    });
  }
);

app.use('/api', (req, res) => {
  res.status(404).json({
    status: 'error',
    message: 'API endpoint not found.',
  });
});

app.use((err, req, res, next) => {
  console.error('Unhandled API error:', err);

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid JSON request body.',
    });
  }

  const statusCode =
    err?.statusCode ||
    (err?.code === '23505' ? 409 : err?.code === 'P0001' || err?.code === '22P02' ? 400 : 500);

  const isProduction = process.env.NODE_ENV === 'production';
  const safeMessage = err?.expose
    ? err.message // Sanitized, client-safe messages (e.g. AI provider billing/quota) pass through.
    : statusCode >= 500 && isProduction
      ? 'An unexpected internal server error occurred.'
      : err?.message || 'An unexpected error occurred.';

  return res.status(statusCode).json({
    status: 'error',
    message: safeMessage,
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
