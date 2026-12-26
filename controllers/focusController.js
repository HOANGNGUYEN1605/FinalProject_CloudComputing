const FocusSession = require('../models/FocusSession');
const Task = require('../models/Task');

function getTodayVN() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vnTime.toISOString().split('T')[0];
}

// POST /api/focus/sessions
exports.createSession = async (req, res) => {
  try {
    const { taskId, taskTitle, durationMinutes, mode } = req.body;
    const duration = Math.min(Math.max(Number(durationMinutes) || 25, 1), 180);

    let resolvedTitle = taskTitle || '';
    if (taskId && !resolvedTitle) {
      const task = await Task.findById(taskId).select('title').lean();
      if (task) resolvedTitle = task.title;
    }

    const session = await FocusSession.create({
      user: req.user.id,
      task: taskId || null,
      taskTitle: resolvedTitle,
      durationMinutes: duration,
      mode: ['focus', 'short_break', 'long_break'].includes(mode) ? mode : 'focus',
      date: getTodayVN(),
      completedAt: new Date()
    });

    res.status(201).json({ message: 'Focus session saved!', data: session });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save focus session: ' + err.message });
  }
};

// GET /api/focus/stats
exports.getStats = async (req, res) => {
  try {
    const today = getTodayVN();
    const now = new Date();
    const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const weekDates = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(vnTime.getTime() - i * 24 * 60 * 60 * 1000);
      weekDates.push(d.toISOString().split('T')[0]);
    }

    const [recentSessions, weekSessions] = await Promise.all([
      FocusSession.find({ user: req.user.id }).sort({ completedAt: -1 }).limit(10).lean(),
      FocusSession.find({ user: req.user.id, mode: 'focus', date: { $in: weekDates } }).lean()
    ]);

    const todaySessions = weekSessions.filter((s) => s.date === today);
    const todayMinutes = todaySessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const weekMinutes = weekSessions.reduce((sum, s) => sum + s.durationMinutes, 0);

    res.status(200).json({
      today,
      todayCount: todaySessions.length,
      todayMinutes,
      weekCount: weekSessions.length,
      weekMinutes,
      recentSessions
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load focus stats: ' + err.message });
  }
};
