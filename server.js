import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
dotenv.config();

import database from './config/database.js';
import { createOidcAuthMiddleware } from './middleware/oidcAuth.js';
import animeRoutes from './routes/anime.js';
import collectionRoutes from './routes/collection.js';
import downloadsRoutes from './routes/downloads.js';

class Server {
  constructor() {
    this.app = express();
    this.httpServer = null;
    this.port = process.env.PORT || 3008;
    this.shuttingDown = false;
  }

  async initialize() {
    try {
      await database.connect();
      this.setupMiddleware();
      this.setupRoutes();
      this.setupErrorHandling();
      console.log('🚀 Server initialized successfully');
    } catch (error) {
      console.error('❌ Failed to initialize server:', error.message);
      process.exit(1);
    }
  }

  setupMiddleware() {
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "https:"],
        },
      },
    }));

    this.app.use(cors({
      origin: process.env.CORS_ORIGIN || '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'customer-id',
        'Customer-Id'
      ],
      credentials: true
    }));

    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    this.app.use((req, res, next) => {
      const timestamp = new Date().toISOString();
      console.log(`📝 ${timestamp} - ${req.method} ${req.path} - ${req.ip}`);
      next();
    });
  }

  setupRoutes() {
    this.app.get('/health', (req, res) => {
      res.json({
        success: true,
        message: 'Server is healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV || 'development',
        database: database.isConnected() ? 'connected' : 'disconnected'
      });
    });

    const authMiddleware = createOidcAuthMiddleware();
    this.app.get('/api/me', authMiddleware, (req, res) => {
      res.json({
        success: true,
        data: req.auth,
      });
    });

    this.app.use('/api/anime', authMiddleware, animeRoutes);
    this.app.use('/api/collection', authMiddleware, collectionRoutes);
    this.app.use('/api/downloads', authMiddleware, downloadsRoutes);

    this.app.get('/', (req, res) => {
      res.json({
        success: true,
        message: 'Anime Host Service API',
        version: '1.0.0',
        endpoints: {
          health: '/health',
          anime: '/api/anime',
          collection: '/api/collection',
          downloads: '/api/downloads'
        },
        documentation: 'See README.md for API documentation'
      });
    });

    this.app.use('*', (req, res) => {
      res.status(404).json({
        success: false,
        message: 'Endpoint not found',
        path: req.originalUrl,
        method: req.method
      });
    });
  }

  setupErrorHandling() {
    this.app.use((error, req, res, next) => {
      console.error('🚨 Unhandled error:', error);
      res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Internal server error',
        ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
      });
    });

    process.on('uncaughtException', (error) => {
      console.error('🚨 Uncaught Exception:', error);
      this.gracefulShutdown('uncaughtException', 1);
    });

    process.on('unhandledRejection', (reason, promise) => {
      console.error('🚨 Unhandled Rejection at:', promise, 'reason:', reason);
      this.gracefulShutdown('unhandledRejection', 1);
    });
  }

  async start() {
    try {
      await this.initialize();

      this.httpServer = http.createServer(this.app);
      this.httpServer.listen(this.port, () => {
        console.log(`🌐 HTTP Server running on port ${this.port}`);
        console.log(`📡 Health check: http://localhost:${this.port}/health`);
        console.log(`📚 API Documentation: http://localhost:${this.port}/`);
      });

      this.setupGracefulShutdown();
    } catch (error) {
      console.error('❌ Failed to start server:', error.message);
      process.exit(1);
    }
  }

  setupGracefulShutdown() {
    process.on('SIGTERM', () => this.gracefulShutdown('SIGTERM', 0));
    process.on('SIGINT', () => this.gracefulShutdown('SIGINT', 0));
  }

  async gracefulShutdown(signal = 'shutdown', exitCode = 0) {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

    if (this.httpServer) {
      await new Promise((resolve) => this.httpServer.close(() => {
        console.log('🔌 HTTP server closed');
        resolve();
      }));
    }

    await database.disconnect();
    console.log('✅ Graceful shutdown completed');
    process.exit(exitCode);
  }
}

const server = new Server();
server.start().catch((error) => {
  console.error('❌ Failed to start application:', error);
  process.exit(1);
});

export default Server;
