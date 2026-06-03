import mongoose from 'mongoose';

const animeTasksSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true,
    unique: true,
  },
  fileId: {
    type: String,
    required: false,
  },
  status: {
    type: Number,
    required: true,
    enum: [0, 1, 2, 3],
  },
  fileManagerId: {
    type: String,
    required: false,
  },
  fileManagerType: {
    type: String,
    required: true,
  },
  taskType: {
    type: String,
    required: true,
  },
  fileName: {
    type: String,
    required: false,
  },
  fullPath: {
    type: String,
    required: false,
  },
  extension: {
    type: String,
    required: false,
  },
  size: {
    type: Number,
    required: false,
  },
  modifiedAt: {
    type: Date,
    required: false,
  },
  displayName: {
    type: String,
    required: false,
  },
  episodeNumber: {
    type: Number,
    required: false,
  },
  animeId: {
    type: Number,
    required: false,
    index: true,
  },
  isPreferred: {
    type: Boolean,
    required: false,
    default: false,
  },
  preferredFileName: {
    type: String,
    required: false,
  },
  episodeId: {
    type: Number,
    required: false,
    index: true,
  },
  source: {
    type: String,
    required: false,
  },
  destination: {
    type: String,
    required: false,
  },
  workerId: {
    type: String,
    required: false,
  },
  workerType: {
    type: String,
    required: false,
  },
  workerStatus: {
    type: Number,
    required: false,
    enum: [0, 1, 2, 3],
  },
  timestamp: {
    type: Date,
    required: false,
    default: Date.now,
  },
});

animeTasksSchema.index({ fileManagerId: 1 });
animeTasksSchema.index({ fileId: 1, taskType: 1 });
animeTasksSchema.index({ id: 1, type: 1 });
animeTasksSchema.index({ animeId: 1, episodeId: 1 });
animeTasksSchema.index({ animeId: 1, fileId: 1 });

export default mongoose.model('AnimeTasks', animeTasksSchema, 'anime_tasks');
