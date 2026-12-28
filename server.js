import http from 'http';
import app from './app.js';
import database from './config/database.js';

const port = process.env.PORT || 3008;
let httpServer = null;
let shuttingDown = false;

async function gracefulShutdown(signal = 'shutdown', exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

  if (httpServer) {
    await new Promise((resolve) => {
      httpServer.close(() => {
        console.log('🔌 HTTP server closed');
        resolve();
      });
    });
  }

  await database.disconnect();
  console.log('✅ Graceful shutdown completed');
  process.exit(exitCode);
}

async function start() {
  try {
    await database.connect();
    httpServer = http.createServer(app);
    httpServer.listen(port, () => {
      console.log(`🌐 HTTP Server running on port ${port}`);
      console.log(`📡 Health check: http://localhost:${port}/health`);
      console.log(`📚 API Info: http://localhost:${port}/`);
    });

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
    process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));
    process.on('uncaughtException', (error) => {
      console.error('🚨 Uncaught Exception:', error);
      gracefulShutdown('uncaughtException', 1);
    });
    process.on('unhandledRejection', (reason, promise) => {
      console.error('🚨 Unhandled Rejection at:', promise, 'reason:', reason);
      gracefulShutdown('unhandledRejection', 1);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error.message);
    process.exit(1);
  }
}

start();
