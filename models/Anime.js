import mongoose from 'mongoose';

const animeSchema = new mongoose.Schema({
  id: {
    type: Number,
    required: true,
    unique: true,
    index: true
  },
  type: {
    type: Number,
    required: true,
    enum: [1, 2, 3, 4, 6], // 1表示漫画，2表示动画，3表示音乐，4表示游戏，6表示三次元
  },
  nameAlias: {
    type: [String],
    required: true,
    default: []
  },
  name: {
    type: String,
    required: true,
  },
  locale: {
    type: String,
    required: true,
  },
  duration: {
    type: Number,
    required: false,
    default: ""
  },
  officialWebsite: {
    type: String,
    required: false,
  },
  copyright: {
    type: String,
    required: false,
  },
  totalEpisodes: {
    type: Number,
    required: false,
  },
  score: {
    type: Number,
    required: false,
  },
  date: {
    type: Date,
    required: false,
  },
  nsfw: {
    type: Boolean,
    required: true,
  },
  platform: {
    type: Number,
    required: true,
  },
  series: {
    type: Boolean,
    required: true,
  },
  bgmId: {
    type: String,
    index: true
  },
  tmdbId: {
    type: String,
  },
  images: {
    type: Object,
    required: true,
    default: {}
  },
  tmdbSeasonId: {
    type: Number,
    required: false,
  },
  tmdbStartYear: {
    type: Number,
    required: false,
  },
  tmdbOriginalName: {
    type: String,
    required: false,
  },
  tmdbEpisodeOffset: {
    type: Number,
    required: false,
  },
  preferredFileName: {
    type: String,
    required: false,
  },
  preferredFolderPath: {
    type: String,
    required: false,
  },
  nsfwFolder: {
    type: Boolean,
    required: true,
    default: false,
  },

});

// Indexes for better performance
animeSchema.index({ title: 'text'});

export default mongoose.model('Anime', animeSchema, 'anime_info');
