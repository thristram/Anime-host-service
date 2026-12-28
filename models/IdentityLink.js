import mongoose from 'mongoose';

// Maps external OIDC (issuer, subject) identities to stable internal customerId values.
// Switching OIDC providers later only requires adding a new link row pointing to the same customerId.
const identityLinkSchema = new mongoose.Schema({
  issuer: {
    type: String,
    required: true,
    trim: true,
  },
  subject: {
    type: String,
    required: true,
    trim: true,
  },
  customerId: {
    type: String,
    required: true,
    index: true,
  },
  email: {
    type: String,
    default: '',
    index: true,
  },
  name: {
    type: String,
    default: '',
  },
}, {
  timestamps: true,
});

identityLinkSchema.index({ issuer: 1, subject: 1 }, { unique: true });

export default mongoose.model('IdentityLink', identityLinkSchema, 'identity_links');
