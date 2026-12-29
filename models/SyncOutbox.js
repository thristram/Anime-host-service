import mongoose from 'mongoose';

const syncOutboxSchema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    provider: {
      type: String,
      required: true,
      index: true,
    },
    eventType: {
      type: String,
      enum: ['episode_watch', 'season_status'],
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'done', 'dead'],
      default: 'pending',
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    nextRetryAt: {
      type: Date,
      default: () => new Date(),
      index: true,
    },
    lastError: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model('SyncOutbox', syncOutboxSchema, 'sync_outbox');
