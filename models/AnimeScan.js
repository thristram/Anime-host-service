import mongoose from 'mongoose';

const animeScanSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true,
    unique: true,
  },
  type: {
    type: String,
    required: true,
    enum: ['newanime', 'check'],
  },
  pathConfig: {
    type: mongoose.Schema.Types.Mixed,
    required: false,
    default: {},
  },
  fileScan: {
    type: mongoose.Schema.Types.Mixed,
    required: false,
    default: {},
  },
  dirPath: {
    type: String,
    required: false,
    default: "",
  },
  status: {
    type: Number,
    required: false,
    default: 0,
  },
  timestamp: {
    type: Date,
    required: false,
    default: Date.now,
  },
});

animeScanSchema.index({ timestamp: -1 });
animeScanSchema.index({ type: 1, status: 1, timestamp: 1 });

export default mongoose.model('AnimeScan', animeScanSchema, 'anime_scan');
