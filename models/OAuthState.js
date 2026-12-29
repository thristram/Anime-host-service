import mongoose from 'mongoose';

const oauthStateSchema = new mongoose.Schema({
  state: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  customerId: {
    type: String,
    required: true,
  },
  provider: {
    type: String,
    required: true,
  },
  codeVerifier: {
    type: String,
    default: null,
  },
  redirectUri: {
    type: String,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: { expireAfterSeconds: 0 },
  },
});

export default mongoose.model('OAuthState', oauthStateSchema, 'oauth_states');
