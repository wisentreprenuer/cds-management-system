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


const app = express();
const PORT = process.env.PORT || 3000;


app.use(cors());
app.use(express.json());
app.use('/api', paymentRoutes);
app.use('/api/geography', geographyRoutes);
app.use('/api', memberRoutes);
app.use('/api', publicMemberRoutes);
app.use('/api', customDueRoutes);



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
  authorizeGroupRole('owner', 'admin'),
  (req, res) => {
    res.json({
      status: 'success',
      message: 'You have administrative access to this CDS group.',
      role: req.groupAdmin.role,
    });
  }
);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
