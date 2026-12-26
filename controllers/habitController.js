const Habit = require('../models/Habit');

function getTodayVN() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vnTime.toISOString().split('T')[0];
}

function getLastNDates(n = 7) {
  const dates = [];
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(vnTime.getTime() - i * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().split('T')[0]);
  }
  return dates;
}

function calculateStreak(completedDates, today) {
  if (!Array.isArray(completedDates) || completedDates.length === 0) return 0;
  const set = new Set(completedDates);
  const now = new Date(today + 'T00:00:00Z');
  let cursor = new Date(now.getTime());

  // If today isn't completed yet, allow streak to continue from yesterday
  if (!set.has(today)) {
    cursor = new Date(cursor.getTime() - 86400000);
  }

  let streak = 0;
  while (set.has(cursor.toISOString().split('T')[0])) {
    streak++;
    cursor = new Date(cursor.getTime() - 86400000);
  }
  return streak;
}

function serializeHabit(h, today, last7) {
  const dates = h.completedDates || [];
  const dateSet = new Set(dates);
  return {
    _id: h._id,
    title: h.title,
    icon: h.icon || '✅',
    category: h.category || 'health',
    targetPerWeek: h.targetPerWeek || 7,
    color: h.color || '#166534',
    completedToday: dateSet.has(today),
    streak: calculateStreak(dates, today),
    totalCompletions: dates.length,
    weekProgress: last7.filter((d) => dateSet.has(d)).length,
    weekGrid: last7.map((d) => ({
      date: d,
      label: d.slice(5),
      done: dateSet.has(d)
    })),
    createdAt: h.createdAt
  };
}

// GET /api/habits
exports.getHabits = async (req, res) => {
  try {
    const today = getTodayVN();
    const last7 = getLastNDates(7);
    const habits = await Habit.find({ user: req.user.id }).sort({ createdAt: 1 }).lean();

    const data = habits.map((h) => serializeHabit(h, today, last7));
    const completedTodayCount = data.filter((h) => h.completedToday).length;
    const bestStreak = data.reduce((m, h) => Math.max(m, h.streak), 0);

    res.status(200).json({
      today,
      last7,
      summary: {
        total: data.length,
        completedToday: completedTodayCount,
        completionRate: data.length > 0 ? Math.round((completedTodayCount / data.length) * 100) : 0,
        bestStreak
      },
      data
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load habits: ' + err.message });
  }
};

// POST /api/habits
exports.createHabit = async (req, res) => {
  try {
    const { title, icon, category, targetPerWeek, color } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Habit title is required' });
    }

    const habit = await Habit.create({
      user: req.user.id,
      title: title.trim(),
      icon: icon || '🌱',
      category: ['health', 'study', 'mindfulness', 'fitness', 'general'].includes(category) ? category : 'health',
      targetPerWeek: Math.min(Math.max(Number(targetPerWeek) || 7, 1), 7),
      color: color || '#166534',
      completedDates: []
    });

    const today = getTodayVN();
    const last7 = getLastNDates(7);
    res.status(201).json({
      message: `Habit "${habit.title}" created!`,
      data: serializeHabit(habit.toObject(), today, last7)
    });
  } catch (err) {
    res.status(400).json({ error: 'Failed to create habit: ' + err.message });
  }
};

// POST /api/habits/:id/toggle   { date?: 'YYYY-MM-DD' }
exports.toggleHabit = async (req, res) => {
  try {
    const targetDate = req.body && req.body.date ? req.body.date : getTodayVN();
    const habit = await Habit.findOne({ _id: req.params.id, user: req.user.id });
    if (!habit) return res.status(404).json({ error: 'Habit not found' });

    const idx = habit.completedDates.indexOf(targetDate);
    let completed = false;
    if (idx >= 0) {
      habit.completedDates.splice(idx, 1);
      completed = false;
    } else {
      habit.completedDates.push(targetDate);
      completed = true;
    }

    await habit.save();
    const today = getTodayVN();
    const last7 = getLastNDates(7);
    res.status(200).json({
      message: completed ? 'Marked complete! Keep the streak going 🔥' : 'Unchecked habit',
      data: serializeHabit(habit.toObject(), today, last7)
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update habit: ' + err.message });
  }
};

// DELETE /api/habits/:id
exports.deleteHabit = async (req, res) => {
  try {
    const deleted = await Habit.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!deleted) return res.status(404).json({ error: 'Habit not found' });
    res.status(200).json({ message: 'Habit deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete habit: ' + err.message });
  }
};
