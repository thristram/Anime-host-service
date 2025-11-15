import mongoose from 'mongoose';

const bgmEpisodeSchema = new mongoose.Schema({
  id: {
    type: Number,
    required: true,
    unique: true,
    index: true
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
    default: ''
  },
  description: {
    type: String,
    default: '',
    maxlength: 2000
  },
  airdate: {
    type: String,
    default: '',
    trim: true
  },
  disc: {
    type: Number,
    default: 0,
    min: 0
  },
  duration: {
    type: String,
    default: '',
    trim: true
  },
  subject_id: {
    type: Number,
    required: true,
    index: true
  },
  sort: {
    type: Number,
    default: 0,
    min: 0
  },
  type: {
    type: Number,
    default: 0,
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for display name (prefer Chinese name if available)
bgmEpisodeSchema.virtual('displayName').get(function() {
  return this.name_cn || this.name || 'Unknown Episode';
});

// Virtual for formatted duration
bgmEpisodeSchema.virtual('durationFormatted').get(function() {
  if (!this.duration) return '';
  
  // Try to parse duration if it's in a standard format
  const durationMatch = this.duration.match(/(\d+):(\d+)/);
  if (durationMatch) {
    const minutes = parseInt(durationMatch[1]);
    const seconds = parseInt(durationMatch[2]);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
  
  return this.duration;
});

// Virtual for episode number with sort
bgmEpisodeSchema.virtual('episodeNumber').get(function() {
  return this.sort > 0 ? `EP${this.sort}` : `EP${this.id}`;
});

// Text search index
bgmEpisodeSchema.index({ 
  name: 'text', 
  name_cn: 'text'
});

// Compound indexes for better query performance
bgmEpisodeSchema.index({ subject_id: 1, sort: 1 });
bgmEpisodeSchema.index({ subject_id: 1, type: 1 });
// Pre-save middleware
bgmEpisodeSchema.pre('save', function(next) {
  // Trim string fields
  if (this.isModified('name') && typeof this.name === 'string') {
    this.name = this.name.trim();
  }
  if (this.isModified('name_cn') && typeof this.name_cn === 'string') {
    this.name_cn = this.name_cn.trim();
  }
  if (this.isModified('description') && typeof this.description === 'string') {
    this.description = this.description.trim();
  }
  if (this.isModified('airdate') && typeof this.airdate === 'string') {
    this.airdate = this.airdate.trim();
  }
  if (this.isModified('duration') && typeof this.duration === 'string') {
    this.duration = this.duration.trim();
  }
  
  next();
});

// Static methods
bgmEpisodeSchema.statics.findBySubjectId = function(subjectId) {
  return this.find({ subject_id: subjectId }).sort({ sort: 1 });
};

bgmEpisodeSchema.statics.findByType = function(type) {
  return this.find({ type }).sort({ sort: 1 });
};

bgmEpisodeSchema.statics.searchByName = function(query) {
  return this.find({
    $or: [
      { name: { $regex: query, $options: 'i' } },
      { name_cn: { $regex: query, $options: 'i' } }
    ]
  }).sort({ sort: 1 });
};

bgmEpisodeSchema.statics.findByAirdate = function(startDate, endDate) {
  const query = {};
  if (startDate) query.airdate = { $gte: startDate };
  if (endDate) {
    query.airdate = query.airdate || {};
    query.airdate.$lte = endDate;
  }
  return this.find(query).sort({ airdate: 1 });
};

// Instance methods
bgmEpisodeSchema.methods.updateSort = function(newSort) {
  this.sort = newSort;
  return this.save();
};

bgmEpisodeSchema.methods.updateDuration = function(newDuration) {
  this.duration = newDuration;
  return this.save();
};

bgmEpisodeSchema.methods.setAirdate = function(newAirdate) {
  this.airdate = newAirdate;
  return this.save();
};

export default mongoose.model('BGMEpisode', bgmEpisodeSchema, 'anime_bgm_episode');
