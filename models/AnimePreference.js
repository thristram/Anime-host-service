import mongoose from 'mongoose';

// Per-anime personal download & file-organization preferences keyed strictly by AKS Subject ID.
// Public metadata and cross-platform external IDs (BGM/TMDB/Mikanani) live in AKS.
// BT filename matching keywords (with BT->BGM episode offsets) live in anime_file_keywords.
const animePreferenceSchema = new mongoose.Schema({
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
  preferredSubtitle: {
    type: String,
    required: false,
    default: '',
  },
}, {
  timestamps: true,
});

export default mongoose.model('AnimePreference', animePreferenceSchema, 'anime_preferences');
