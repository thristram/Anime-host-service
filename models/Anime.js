import mongoose from 'mongoose';

// Slim personal preference model keyed strictly by AKS Subject ID.
// All public metadata (names, images, episodes, external links) is served by AKS.
const animeSchema = new mongoose.Schema({
  aksSubjectId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  preferredFileName: {
    type: String,
    required: false,
    default: '',
  },
  preferredFolderPath: {
    type: String,
    required: false,
    default: '',
  },
  nsfwFolder: {
    type: Boolean,
    required: true,
    default: false,
  },
}, {
  timestamps: true,
});

export default mongoose.model('Anime', animeSchema, 'anime_info');
