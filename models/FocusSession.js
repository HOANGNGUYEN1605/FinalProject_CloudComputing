const mongoose = require('mongoose');

const focusSessionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    task: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null
    },
    taskTitle: {
      type: String,
      default: ''
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 180
    },
    mode: {
      type: String,
      enum: ['focus', 'short_break', 'long_break'],
      default: 'focus'
    },
    date: {
      type: String, // YYYY-MM-DD (Vietnam local date)
      required: true,
      index: true
    },
    completedAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('FocusSession', focusSessionSchema);
