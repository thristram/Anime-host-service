import mongoose from 'mongoose';

const bgmAnimeSchema = new mongoose.Schema({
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
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
  },
  name_cn: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  infobox: {
    type: String,
    default: ''
  },
  platform: {
    type: Number,
    default: 1002 // Default platform ID
  },
  summary: {
    type: String,
    default: ''
  },
  nsfw: {
    type: Boolean,
    default: false,
  },
  tags: [{
    name: {
      type: String,
      required: true,
      trim: true
    },
    count: {
      type: Number,
      required: true,
      min: 0
    }
  }],
  meta_tags: [{
    type: String,
    trim: true
  }],
  score: {
    type: Number,
    min: 0,
    max: 10,
    default: 0,
  },
  score_details: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  rank: {
    type: Number,
    min: 1,
  },
  date: {
    type: Date,
  },
  favorite: {
    wish: {
      type: Number,
      default: 0,
      min: 0
    },
    done: {
      type: Number,
      default: 0,
      min: 0
    },
    doing: {
      type: Number,
      default: 0,
      min: 0
    },
    on_hold: {
      type: Number,
      default: 0,
      min: 0
    },
    dropped: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  series: {
    type: Boolean,
    default: false,
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for total favorites
bgmAnimeSchema.virtual('totalFavorites').get(function() {
  return this.favorite.wish + this.favorite.done + this.favorite.doing + 
         this.favorite.on_hold + this.favorite.dropped;
});

// Virtual for completion rate
bgmAnimeSchema.virtual('completionRate').get(function() {
  const total = this.totalFavorites;
  if (total === 0) return 0;
  return Math.round((this.favorite.done / total) * 100);
});

// Virtual for average score calculation
bgmAnimeSchema.virtual('calculatedScore').get(function() {
  const details = this.score_details;
  let totalVotes = 0;
  let weightedSum = 0;
  
  for (let i = 1; i <= 10; i++) {
    const votes = details[i.toString()] || 0;
    totalVotes += votes;
    weightedSum += votes * i;
  }
  
  return totalVotes > 0 ? Math.round((weightedSum / totalVotes) * 10) / 10 : 0;
});

// Text search index
bgmAnimeSchema.index({ 
  name: 'text', 
  name_cn: 'text'
});


// Pre-save middleware
bgmAnimeSchema.pre('save', function(next) {
  // Trim string fields
  if (this.isModified('name')) {
    this.name = this.name.trim();
  }
  if (this.isModified('name_cn')) {
    this.name_cn = this.name_cn.trim();
  }
  
  // Parse date string if it's a string
  if (this.isModified('date') && typeof this.date === 'string') {
    this.date = new Date(this.date);
  }
  
  next();
});

// Static methods
bgmAnimeSchema.statics.findByType = function(type) {
  return this.find({ type }).sort({ score: -1 });
};

bgmAnimeSchema.statics.findTopRated = function(limit = 10) {
  return this.find({ score: { $gt: 0 } })
    .sort({ score: -1 })
    .limit(limit);
};

bgmAnimeSchema.statics.searchByName = function(query) {
  return this.find({
    $or: [
      { name: { $regex: query, $options: 'i' } },
      { name_cn: { $regex: query, $options: 'i' } }
    ]
  }).sort({ score: -1 });
};

// Instance methods
bgmAnimeSchema.methods.updateScore = function(newScore) {
  this.score = newScore;
  return this.save();
};

bgmAnimeSchema.methods.addTag = function(tagName, count = 1) {
  const existingTag = this.tags.find(tag => tag.name === tagName);
  if (existingTag) {
    existingTag.count += count;
  } else {
    this.tags.push({ name: tagName, count });
  }
  return this.save();
};

export default mongoose.model('BGMAnime', bgmAnimeSchema,'anime_bgm_subject');
