import mongoose from 'mongoose';

const episodeSchema = new mongoose.Schema({
  animeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Anime',
    required: true
  },
  season: {
    type: Number,
    required: true,
    min: 1,
    default: 1
  },
  episode: {
    type: Number,
    required: true,
    min: 1
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    maxlength: 2000
  },
  duration: {
    type: Number, // in seconds
    required: true,
    min: 1
  },
  videoUrl: {
    type: String,
    required: true
  },
  thumbnailUrl: {
    type: String,
    default: ''
  },
  airDate: {
    type: Date,
    required: true
  },
  quality: {
    type: String,
    enum: ['360p', '480p', '720p', '1080p', '4K'],
    default: '720p'
  },
  subtitles: [{
    language: {
      type: String,
      required: true
    },
    url: {
      type: String,
      required: true
    },
    format: {
      type: String,
      enum: ['srt', 'vtt', 'ass'],
      default: 'srt'
    }
  }],
  audioTracks: [{
    language: {
      type: String,
      required: true
    },
    url: {
      type: String,
      required: true
    },
    format: {
      type: String,
      enum: ['mp3', 'aac', 'flac'],
      default: 'mp3'
    }
  }],
  fileSize: {
    type: Number, // in bytes
    default: 0
  },
  views: {
    type: Number,
    default: 0
  },
  likes: {
    type: Number,
    default: 0
  },
  dislikes: {
    type: Number,
    default: 0
  },
  isActive: {
    type: Boolean,
    default: true
  },
  uploadStatus: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed'],
    default: 'pending'
  },
  metadata: {
    resolution: {
      width: Number,
      height: Number
    },
    bitrate: Number,
    codec: String,
    container: String
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for episode number with season
episodeSchema.virtual('episodeNumber').get(function() {
  return `S${this.season.toString().padStart(2, '0')}E${this.episode.toString().padStart(2, '0')}`;
});

// Virtual for duration in human readable format
episodeSchema.virtual('durationFormatted').get(function() {
  const hours = Math.floor(this.duration / 3600);
  const minutes = Math.floor((this.duration % 3600) / 60);
  const seconds = this.duration % 60;
  
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
});

// Virtual for file size in human readable format
episodeSchema.virtual('fileSizeFormatted').get(function() {
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  if (this.fileSize === 0) return '0 Bytes';
  
  const i = Math.floor(Math.log(this.fileSize) / Math.log(1024));
  return Math.round(this.fileSize / Math.pow(1024, i) * 100) / 100 + ' ' + sizes[i];
});

// Compound indexes
episodeSchema.index({ animeId: 1, season: 1, episode: 1 }, { unique: true });
episodeSchema.index({ animeId: 1, airDate: -1 });
episodeSchema.index({ uploadStatus: 1 });
episodeSchema.index({ isActive: 1 });

// Pre-save middleware
episodeSchema.pre('save', function(next) {
  if (this.isModified('title')) {
    this.title = this.title.trim();
  }
  next();
});

// Static method to get episodes by anime
episodeSchema.statics.getByAnime = function(animeId, options = {}) {
  const query = { animeId, isActive: true };
  
  if (options.season) {
    query.season = options.season;
  }
  
  return this.find(query)
    .sort({ season: 1, episode: 1 })
    .populate('animeId', 'title posterUrl');
};

// Instance method to increment views
episodeSchema.methods.incrementViews = function() {
  this.views += 1;
  return this.save();
};

export default mongoose.model('Episode', episodeSchema);
