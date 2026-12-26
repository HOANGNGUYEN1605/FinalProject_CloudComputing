const mongoose = require('mongoose');

const habitSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: [true, 'Habit title is required'],
      trim: true,
      maxlength: 80
    },
    icon: {
      type: String,
      default: '✅'
    },
    category: {
      type: String,
      enum: ['health', 'study', 'mindfulness', 'fitness', 'general'],
      default: 'health'
    },
    targetPerWeek: {
      type: Number,
      default: 7,
      min: 1,
      max: 7
    },
    completedDates: {
      type: [String], // YYYY-MM-DD (Vietnam local date)
      default: []
    },
    color: {
      type: String,
      default: '#166534'
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Habit', habitSchema);
