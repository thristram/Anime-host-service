import mongoose from 'mongoose';

const animeFileKeywordsSchema = new mongoose.Schema({
  keyword: {
    type: String,
    required: true,
    index: true,
  },
  animeId: {
    type: String,
    required: true,
    index: true,
  },
  offset: {
    type: Number,
    required: false,
    default: 0,
  },
  isPreferred: {
    type: Boolean,
    required: false,
    default: false,
  },
});

animeFileKeywordsSchema.index({ keyword: 1, animeId: 1 }, { unique: true });

export default mongoose.model(
  'AnimeFileKeywords',
  animeFileKeywordsSchema,
  'anime_file_keywords'
);
