import mongoose from 'mongoose';

const collectionSchema = new mongoose.Schema({
  contentType: {
    type: Number,
    required: true,
    enum: [1, 2, 3, 4, 6, 7], // 2 = subject (aks_subj_*), 7 = episode (aks_ep_*)
    index: true,
  },
  contentId: {
    type: String,
    required: true,
    index: true,
  },
  refId: {
    type: String,
    required: true,
    index: true,
  },
  customerId: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
    index: true,
  },
  statusType: {
    type: Number,
    required: true,
    index: true,
  },
  status: {
    type: Number,
    required: true,
  },
  context: {
    type: String,
    required: false,
  },
  date: {
    type: Date,
    required: false,
  },
});

collectionSchema.index({ customerId: 1, contentType: 1, contentId: 1, refId: 1, statusType: 1 });
collectionSchema.index({ customerId: 1, refId: 1 });
collectionSchema.index({ customerId: 1, statusType: 1 });

export default mongoose.model('Collection', collectionSchema, 'anime_collection_status');
