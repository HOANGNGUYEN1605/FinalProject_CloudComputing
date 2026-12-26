const WellnessLog = require('../models/WellnessLog');
const Task = require('../models/Task');
const FocusSession = require('../models/FocusSession');
const Project = require('../models/Project');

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

// GET /api/wellness/today
exports.getTodayWellness = async (req, res) => {
  try {
    const today = req.query.date || getTodayVN();
    let log = await WellnessLog.findOne({ user: req.user.id, date: today });

    if (!log) {
      // Carry over last known height/weight/waterGoal if available
      const latest = await WellnessLog.findOne({ user: req.user.id }).sort({ date: -1 });
      log = {
        user: req.user.id,
        date: today,
        waterMl: 0,
        waterGoalMl: latest && latest.waterGoalMl ? latest.waterGoalMl : 2000,
        sleepHours: 0,
        sleepQuality: '',
        steps: 0,
        exerciseMinutes: 0,
        mood: '',
        energy: 0,
        heightCm: latest && latest.heightCm ? latest.heightCm : 0,
        weightKg: latest && latest.weightKg ? latest.weightKg : 0,
        note: ''
      };
    }

    res.status(200).json({ date: today, data: log });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load wellness data: ' + err.message });
  }
};

// POST /api/wellness/water  { amountMl: 250, reset?: false }
exports.logWater = async (req, res) => {
  try {
    const today = req.body.date || getTodayVN();
    const { amountMl, reset, waterGoalMl } = req.body;

    let log = await WellnessLog.findOne({ user: req.user.id, date: today });
    if (!log) {
      const latest = await WellnessLog.findOne({ user: req.user.id }).sort({ date: -1 });
      log = new WellnessLog({
        user: req.user.id,
        date: today,
        waterGoalMl: latest && latest.waterGoalMl ? latest.waterGoalMl : 2000,
        heightCm: latest && latest.heightCm ? latest.heightCm : 0,
        weightKg: latest && latest.weightKg ? latest.weightKg : 0
      });
    }

    if (waterGoalMl && Number(waterGoalMl) >= 500) {
      log.waterGoalMl = Math.min(Number(waterGoalMl), 10000);
    }

    if (reset === true) {
      log.waterMl = 0;
    } else if (typeof amountMl === 'number' || !isNaN(Number(amountMl))) {
      log.waterMl = Math.max(0, (log.waterMl || 0) + Number(amountMl));
    }

    await log.save();
    res.status(200).json({ message: 'Hydration updated!', data: log });
  } catch (err) {
    res.status(500).json({ error: 'Failed to log water intake: ' + err.message });
  }
};

// PUT /api/wellness/log  (sleep, steps, exercise, mood, energy, heightCm, weightKg, note, waterGoalMl)
exports.upsertWellnessLog = async (req, res) => {
  try {
    const today = req.body.date || getTodayVN();
    const allowed = [
      'waterMl',
      'waterGoalMl',
      'sleepHours',
      'sleepQuality',
      'steps',
      'exerciseMinutes',
      'mood',
      'energy',
      'heightCm',
      'weightKg',
      'note'
    ];

    const updates = {};
    allowed.forEach((field) => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    const log = await WellnessLog.findOneAndUpdate(
      { user: req.user.id, date: today },
      { $set: updates, $setOnInsert: { user: req.user.id, date: today } },
      { new: true, upsert: true, runValidators: true }
    );

    res.status(200).json({ message: 'Wellness log saved!', data: log });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save wellness log: ' + err.message });
  }
};

// GET /api/wellness/history?days=7
exports.getWellnessHistory = async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 30);
    const dates = getLastNDates(days);

    const logs = await WellnessLog.find({
      user: req.user.id,
      date: { $in: dates }
    }).lean();

    const byDate = new Map(logs.map((l) => [l.date, l]));
    const history = dates.map((date) => {
      const existing = byDate.get(date);
      return {
        date,
        label: date.slice(5), // MM-DD
        waterMl: existing ? existing.waterMl || 0 : 0,
        waterGoalMl: existing ? existing.waterGoalMl || 2000 : 2000,
        sleepHours: existing ? existing.sleepHours || 0 : 0,
        steps: existing ? existing.steps || 0 : 0,
        exerciseMinutes: existing ? existing.exerciseMinutes || 0 : 0,
        mood: existing ? existing.mood || '' : '',
        energy: existing ? existing.energy || 0 : 0
      };
    });

    res.status(200).json({ days, data: history });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load wellness history: ' + err.message });
  }
};

// GET /api/wellness/analytics  (Unified Productivity + Wellness Analytics for Charts)
exports.getUnifiedAnalytics = async (req, res) => {
  try {
    const userId = req.user.id;
    const dates = getLastNDates(7);
    const today = dates[dates.length - 1];

    // Projects & Tasks accessible to user
    const accessibleProjects = await Project.find({
      $or: [{ owner: userId }, { members: userId }]
    }).select('_id');
    const projectIds = accessibleProjects.map((p) => p._id);

    let taskFilter = {
      $or: [{ creator: userId }, { assignee: userId }, { project: { $in: projectIds } }]
    };
    if (req.user.role === 'admin') taskFilter = {};

    const [tasks, focusSessions, wellnessLogs] = await Promise.all([
      Task.find(taskFilter).lean(),
      FocusSession.find({ user: userId, mode: 'focus', date: { $in: dates } }).lean(),
      WellnessLog.find({ user: userId, date: { $in: dates } }).lean()
    ]);

    // Task status & priority breakdown
    const statusCounts = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    const priorityCounts = { Low: 0, Medium: 0, High: 0, Urgent: 0 };
    let overdueCount = 0;
    let dueTodayCount = 0;

    tasks.forEach((t) => {
      const s = t.status || 'TODO';
      statusCounts[s] = (statusCounts[s] || 0) + 1;
      const p = t.priority || 'Medium';
      priorityCounts[p] = (priorityCounts[p] || 0) + 1;
      if (s !== 'DONE' && t.dueDate) {
        if (t.dueDate < today) overdueCount++;
        else if (t.dueDate === today) dueTodayCount++;
      }
    });

    // Focus minutes per day (last 7 days)
    const focusMap = new Map();
    focusSessions.forEach((f) => {
      focusMap.set(f.date, (focusMap.get(f.date) || 0) + f.durationMinutes);
    });
    const wellnessMap = new Map(wellnessLogs.map((w) => [w.date, w]));

    const daily = dates.map((date) => {
      const w = wellnessMap.get(date);
      return {
        date,
        label: date.slice(5),
        focusMinutes: focusMap.get(date) || 0,
        waterMl: w ? w.waterMl || 0 : 0,
        waterGoalMl: w ? w.waterGoalMl || 2000 : 2000,
        sleepHours: w ? w.sleepHours || 0 : 0,
        exerciseMinutes: w ? w.exerciseMinutes || 0 : 0
      };
    });

    const todayFocusMinutes = focusMap.get(today) || 0;
    const weekFocusMinutes = daily.reduce((sum, d) => sum + d.focusMinutes, 0);
    const todayLog = wellnessMap.get(today);

    // Composite Productivity & Wellness Score (0-100)
    const totalTasks = tasks.length;
    const taskRate = totalTasks > 0 ? statusCounts.DONE / totalTasks : 0;
    const waterRate = todayLog ? Math.min((todayLog.waterMl || 0) / (todayLog.waterGoalMl || 2000), 1) : 0;
    const sleepRate = todayLog ? Math.min((todayLog.sleepHours || 0) / 8, 1) : 0;
    const focusRate = Math.min(todayFocusMinutes / 100, 1); // 100 min = full daily focus bar
    const overallScore = Math.round(taskRate * 40 + focusRate * 25 + waterRate * 20 + sleepRate * 15);

    res.status(200).json({
      today,
      totals: {
        tasks: totalTasks,
        done: statusCounts.DONE,
        inProgress: statusCounts.IN_PROGRESS,
        overdue: overdueCount,
        dueToday: dueTodayCount,
        todayFocusMinutes,
        weekFocusMinutes,
        overallScore
      },
      statusCounts,
      priorityCounts,
      daily
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load analytics: ' + err.message });
  }
};
