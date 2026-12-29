import mongoose from 'mongoose';

const externalIntegrationSchema = new mongoose.Schema(
  {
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
    externalUserId: {
      type: String,
      default: '',
    },
    externalUsername: {
      type: String,
      default: '',
    },
    accessTokenEnc: {
      type: String,
      required: true,
    },
    refreshTokenEnc: {
      type: String,
      default: '',
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    scopes: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ['active', 'needs_reauth'],
      default: 'active',
    },
    lastPullAt: {
      type: Date,
      default: null,
    },
    lastPushAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 1,
    },
  },
  { timestamps: true }
);

externalIntegrationSchema.index({ customerId: 1, provider: 1 }, { unique: true });

export default mongoose.model('ExternalIntegration', externalIntegrationSchema, 'external_integrations');
