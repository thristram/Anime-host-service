import express from 'express';
import http from 'http';
import https from 'https';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
dotenv.config();

// Import configurations
import database from './config/database.js';
import sslManager from './config/ssl.js';

// Import routes
import animeRoutes from './routes/anime.js';
import userRoutes from './routes/users.js';
import episodeRoutes from './routes/episodes.js';
import collectionRoutes from './routes/collection.js';
import downloadsRoutes from './routes/downloads.js';
import sslRoutes from './routes/ssl.js';

class Server {
  constructor() {
    this.app = express();
    this.httpServer = null;
    this.httpsServer = null;
    this.port = process.env.PORT || 3008;
    this.httpsPort = sslManager.getHTTPSPort();
  }

  async initialize() {
    try {
      // Connect to MongoDB
      await database.connect();

      // Setup middleware
      this.setupMiddleware();

      // Setup routes
      this.setupRoutes();

      // Setup error handling
      this.setupErrorHandling();

      console.log('🚀 Server initialized successfully');
    } catch (error) {
      console.error('❌ Failed to initialize server:', error.message);
      process.exit(1);
    }
  }

  setupMiddleware() {
    // Security middleware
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

    // CORS configuration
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

    // Body parsing middleware
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Static file serving
    this.app.use('/uploads', express.static('uploads'));
    this.app.use('/certs', express.static('certs'));

    // Request logging middleware
    this.app.use((req, res, next) => {
      const timestamp = new Date().toISOString();
      console.log(`📝 ${timestamp} - ${req.method} ${req.path} - ${req.ip}`);
      next();
    });
  }

  setupRoutes() {
    // Health check endpoint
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

    // API routes
    this.app.use('/api/anime', animeRoutes);
    this.app.use('/api/collection', collectionRoutes);
    this.app.use('/api/downloads', downloadsRoutes);
    this.app.use('/api/users', userRoutes);
    this.app.use('/api/episodes', episodeRoutes);
    this.app.use('/api/ssl', sslRoutes);

    // Root endpoint
    this.app.get('/', (req, res) => {
      res.json({
        success: true,
        message: 'Anime Host Service API',
        version: '1.0.0',
        endpoints: {
          health: '/health',
          anime: '/api/anime',
          collection: '/api/collection',
          downloads: '/api/downloads',
          users: '/api/users',
          episodes: '/api/episodes',
          ssl: '/api/ssl'
        },
        documentation: 'See README.md for API documentation'
      });
    });

    // 404 handler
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
    // Global error handler
    this.app.use((error, req, res, next) => {
      console.error('🚨 Unhandled error:', error);

      // Multer errors
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'File too large',
          error: 'File size exceeds the limit'
        });
      }

      // Default error response
      res.status(error.status || 500).json({
        success: false,
        message: error.message || 'Internal server error',
        ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
      });
    });

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      console.error('🚨 Uncaught Exception:', error);
      this.gracefulShutdown();
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason, promise) => {
      console.error('🚨 Unhandled Rejection at:', promise, 'reason:', reason);
      this.gracefulShutdown();
    });
  }

  async start() {
    try {
      await this.initialize();

      // Start HTTP server
      this.httpServer = http.createServer(this.app);
      this.httpServer.listen(this.port, () => {
        console.log(`🌐 HTTP Server running on port ${this.port}`);
        console.log(`📡 Health check: http://localhost:${this.port}/health`);
        console.log(`📚 API Documentation: http://localhost:${this.port}/`);
      });

      // Start HTTPS server if enabled and certificates are available
      if (sslManager.isHTTPSEnabled()) {
        const sslOptions = await sslManager.loadCertificates();
        
        if (sslOptions) {
          this.httpsServer = https.createServer(sslOptions, this.app);
          this.httpsServer.listen(this.httpsPort, () => {
            console.log(`🔒 HTTPS Server running on port ${this.httpsPort}`);
            console.log(`📡 Health check: https://localhost:${this.httpsPort}/health`);
            console.log(`📚 API Documentation: https://localhost:${this.httpsPort}/`);
          });
        } else {
          console.warn('⚠️  HTTPS is enabled but certificates are not available. Running HTTP only.');
        }
      } else {
        console.log('ℹ️  HTTPS is disabled. Running HTTP only.');
      }

      // Setup graceful shutdown
      this.setupGracefulShutdown();

    } catch (error) {
      console.error('❌ Failed to start server:', error.message);
      process.exit(1);
    }
  }

  setupGracefulShutdown() {
    const shutdown = async (signal) => {
      console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

      // Close HTTP server
      if (this.httpServer) {
        this.httpServer.close(() => {
          console.log('🔌 HTTP server closed');
        });
      }

      // Close HTTPS server
      if (this.httpsServer) {
        this.httpsServer.close(() => {
          console.log('🔌 HTTPS server closed');
        });
      }

      // Close database connection
      await database.disconnect();

      console.log('✅ Graceful shutdown completed');
      process.exit(0);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }

  gracefulShutdown() {
    this.setupGracefulShutdown();
  }
}

// Start the server
const server = new Server();
server.start().catch((error) => {
  console.error('❌ Failed to start application:', error);
  process.exit(1);
});

export default Server;
