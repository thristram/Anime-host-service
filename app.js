import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';

import database from './config/database.js';
import { createOidcAuthMiddleware } from './middleware/oidcAuth.js';
import animeRoutes from './routes/anime.js';
import collectionRoutes from './routes/collection.js';
import downloadsRoutes from './routes/downloads.js';
import { createAppRouter } from './routes/app.js';
import { createIntegrationsRouter } from './routes/integrations.js';
import defaultSyncDispatcher from './lib/integrations/syncDispatcher.js';

dotenv.config();

function resolveCorsOrigin() {
  const raw = String(process.env.CORS_ORIGIN || '*').trim();
  if (!raw || raw === '*') return '*';
  const origins = raw.split(',').map((item) => item.trim()).filter(Boolean);
  return origins.length === 1 ? origins[0] : origins;
}

export function createApp({
  db = database,
  authMiddleware,
  appRouter,
  integrationsRouter,
} = {}) {
  const app = express();
  const resolveAuth = authMiddleware || createOidcAuthMiddleware();
  const resolvedAppRouter = appRouter || createAppRouter({ syncDispatcher: defaultSyncDispatcher });
  const resolvedIntegrationsRouter = integrationsRouter || createIntegrationsRouter();

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'],
      },
    },
  }));

  app.use(cors({
    origin: resolveCorsOrigin(),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'customer-id',
      'Customer-Id',
    ],
    credentials: true,
  }));

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  app.use((req, res, next) => {
    const timestamp = new Date().toISOString();
    console.log(`📝 ${timestamp} - ${req.method} ${req.path}`);
    next();
  });

  app.get('/health', async (req, res) => {
    try {
      await db.connect();
    } catch {
      // Liveness stays readable even when MongoDB is temporarily unreachable.
    }
    res.json({
      success: true,
      message: 'Server is healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || 'development',
      database: db.isConnected() ? 'connected' : 'disconnected',
    });
  });

  app.get('/', (req, res) => {
    res.json({
      success: true,
      message: 'Anime Host Service API',
      version: '1.0.0',
      endpoints: {
        health: '/health',
        me: '/api/me',
        anime: '/api/anime',
        collection: '/api/collection',
        downloads: '/api/downloads',
        app: '/api/app',
        integrations: '/api/integrations',
      },
      documentation: 'See README.md and docs/api-contract.md',
    });
  });

  app.get('/oauth/callback/:provider', (req, res) => {
    const provider = String(req.params.provider || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(provider)) {
      return res.status(400).json({ success: false, message: 'Invalid provider' });
    }
    const params = new URLSearchParams();
    for (const key of ['code', 'state', 'error', 'error_description']) {
      const val = req.query[key];
      if (typeof val === 'string' && val.length > 0) {
        params.set(key, val);
      }
    }
    const qs = params.toString();
    const target = `com.thenoirclub.cour://oauth-callback/${encodeURIComponent(provider)}${qs ? `?${qs}` : ''}`;
    return res.redirect(302, target);
  });

  const ensureDatabase = async (req, res, next) => {
    try {
      await db.connect();
      return next();
    } catch (error) {
      return res.status(503).json({
        success: false,
        code: 'DB_UNAVAILABLE',
        message: 'Database connection unavailable',
        error: error.message,
      });
    }
  };

  app.use('/api', ensureDatabase);
  app.get('/api/me', resolveAuth, (req, res) => {
    res.json({
      success: true,
      data: req.auth,
    });
  });

  app.use('/api/anime', resolveAuth, animeRoutes);
  app.use('/api/collection', resolveAuth, collectionRoutes);
  app.use('/api/downloads', resolveAuth, downloadsRoutes);
  app.use('/api/app', resolveAuth, resolvedAppRouter);
  app.use('/api/integrations', resolveAuth, resolvedIntegrationsRouter);

  app.use('*', (req, res) => {
    res.status(404).json({
      success: false,
      message: 'Endpoint not found',
      path: req.originalUrl,
      method: req.method,
    });
  });

  app.use((error, req, res, _next) => {
    console.error('🚨 Unhandled error:', error);
    res.status(error.status || 500).json({
      success: false,
      message: error.message || 'Internal server error',
      ...(process.env.NODE_ENV === 'development' && { stack: error.stack }),
    });
  });

  return app;
}

const app = createApp();
export default app;
