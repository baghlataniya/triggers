import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import mongoose from 'mongoose';

import automationRoutes from './routes/automationRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import authRoutes from './routes/authRoutes.js';
import executionRoutes from './routes/executionRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import pushRoutes from './routes/pushRoutes.js';
import triggerRoutes from './routes/triggerRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import patternRoutes from './routes/patternRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import deviceRoutes from './routes/deviceRoutes.js';
import systemRoutes from './routes/systemRoutes.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { isOriginAllowed } from './config/env.js';

export function createApp() {
  const app = express();

  if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS policy blocked access from origin: ${origin}`));
        }
      },
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-TriggerX-Webhook-Secret',
        'X-Webhook-Event-Id',
        'X-TriggerX-Agent-Token',
        'X-TriggerX-Device-Id'
      ],
      credentials: true
    })
  );

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    const isDbConnected = mongoose.connection.readyState === 1;
    res.status(isDbConnected ? 200 : 503).json({
      success: isDbConnected,
      data: {
        status: isDbConnected ? 'ok' : 'degraded',
        database: isDbConnected ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        service: 'TriggerX Express API'
      }
    });
  });

  app.get('/api/ready', (req, res) => {
    const isDbConnected = mongoose.connection.readyState === 1;
    res.status(isDbConnected ? 200 : 503).json({
      success: isDbConnected,
      ready: isDbConnected,
      database: isDbConnected ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString()
    });
  });

  const apiBaselineLimiter = createRateLimiter({ windowMs: 60_000, max: 300, keyPrefix: 'api-global' });
  app.use('/api', apiBaselineLimiter);

  app.use('/api/auth', authRoutes);
  app.use('/api/automations', automationRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/executions', executionRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/triggers', triggerRoutes);
  app.use('/api/webhooks', webhookRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/patterns', patternRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/devices', deviceRoutes);
  app.use('/api/system', systemRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
