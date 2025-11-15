import mongoose from 'mongoose';

const animeSchema = new mongoose.Schema({

  contentType: {
    type: Number,
    required: true,
    enum: [1, 2, 3, 4, 6, 7], // 1表示漫画，2表示动画，3表示音乐，4表示游戏，6表示三次元, 7表示epsoides
    index: true,
  },
  contentId: {
    type: Number,
    required: true,
    index: true,
  },
  refId: {
    type: Number,
    required: true,
    index: true,
  },
  customerId: {
    type: Number,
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

// Indexes for better performance
animeSchema.index({ title: 'text'});

export default mongoose.model('Collection', animeSchema, 'anime_collection_status');
