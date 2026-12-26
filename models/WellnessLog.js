const mongoose = require('mongoose');

const wellnessLogSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    date: {
      type: String, // YYYY-MM-DD (Vietnam local date)
      required: true,
      index: true
    },
    waterMl: {
      type: Number,
      default: 0,
      min: 0
    },
    waterGoalMl: {
      type: Number,
      default: 2000,
      min: 500
    },
    sleepHours: {
      type: Number,
      default: 0,
      min: 0,
      max: 24
    },
    sleepQuality: {
      type: String,
      enum: ['poor', 'fair', 'good', 'excellent', ''],
      default: ''
    },
    steps: {
      type: Number,
      default: 0,
      min: 0
    },
    exerciseMinutes: {
      type: Number,
      default: 0,
      min: 0
    },
    mood: {
      type: String,
      enum: ['great', 'good', 'okay', 'tired', 'stressed', ''],
      default: ''
    },
    energy: {
      type: Number,
      min: 0,
      max: 5,
      default: 0
    },
    heightCm: {
      type: Number,
      default: 0,
      min: 0
    },
    weightKg: {
      type: Number,
      default: 0,
      min: 0
    },
    note: {
      type: String,
      default: '',
      trim: true
    }
  },
  { timestamps: true }
);

// One wellness log per user per day
wellnessLogSchema.index({ user: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('WellnessLog', wellnessLogSchema);
