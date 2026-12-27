const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { env } = require('./config/env');
const { authenticate } = require('./middleware/auth');
const { createAuthRouter } = require('./routes/authRoutes');
const { createProjectRouter } = require('./routes/projectRoutes');
const { createWorkRouter, createTaskCommentRouter } = require('./routes/workRoutes');
const { createNotificationRouter } = require('./routes/notificationRoutes');
const { errorHandler } = require('./utils/errors');

function createApp(options = {}) {
  const authenticateMiddleware = env.nodeEnv === 'test' && options.authenticate ? options.authenticate : authenticate;
  const authRoutes = createAuthRouter(authenticateMiddleware);
  const projectRoutes = createProjectRouter(authenticateMiddleware);
  const workRoutes = createWorkRouter(authenticateMiddleware);
  const taskCommentRoutes = createTaskCommentRouter(authenticateMiddleware);
  const notificationRoutes = createNotificationRouter(authenticateMiddleware);
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], connectSrc: ["'self'", 'ws:', 'wss:', ...(env.supabaseUrl ? [env.supabaseUrl] : [])] } } }));
  app.use(cors({ origin: env.allowedOrigin === '*' ? false : env.allowedOrigin, methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Authorization', 'Content-Type'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }), authRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/projects', workRoutes);
  app.use('/api/tasks', taskCommentRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.get('/api/health', (req, res) => res.json({ success: true, data: { status: 'ok', supabaseConfigured: Boolean(env.supabaseUrl && env.supabaseAnonKey) } }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use((req, res) => res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
