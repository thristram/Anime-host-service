import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const globalCache = globalThis.__ahsMongooseCache ?? { conn: null, promise: null };
globalThis.__ahsMongooseCache = globalCache;

class Database {
  async connect() {
    if (mongoose.connection.readyState === 1) {
      globalCache.conn = mongoose;
      return globalCache.conn;
    }

    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/anime_data';
    if (!globalCache.promise) {
      const options = {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
        family: 4,
      };
      globalCache.promise = mongoose.connect(mongoUri, options).catch((error) => {
        globalCache.promise = null;
        throw error;
      });
    }

    try {
      globalCache.conn = await globalCache.promise;
      return globalCache.conn;
    } catch (error) {
      globalCache.promise = null;
      console.error('❌ MongoDB connection error:', error.message);
      throw error;
    }
  }

  async disconnect() {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      globalCache.conn = null;
      globalCache.promise = null;
      console.log('🔌 MongoDB disconnected');
    }
  }

  getConnection() {
    return globalCache.conn;
  }

  isConnected() {
    return mongoose.connection.readyState === 1;
  }
}

export default new Database();
