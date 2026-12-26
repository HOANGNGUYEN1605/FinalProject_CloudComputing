const Task = require('../models/Task');
const Project = require('../models/Project');
const WellnessLog = require('../models/WellnessLog');
const Habit = require('../models/Habit');
const User = require('../models/User');
const { addQueueJob, sendNotificationEmail } = require('../services/queueService');

function getTodayVN() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vnTime.toISOString().split('T')[0];
}

async function buildDigestHtml(user) {
  const today = getTodayVN();
  const userId = user._id || user.id;

  const projects = await Project.find({
    $or: [{ owner: userId }, { members: userId }]
  }).select('_id');
  const projectIds = projects.map((p) => p._id);

  const [tasks, wellness, habits] = await Promise.all([
    Task.find({
      $or: [{ creator: userId }, { assignee: userId }, { project: { $in: projectIds } }]
    }).lean(),
    WellnessLog.findOne({ user: userId, date: today }).lean(),
    Habit.find({ user: userId }).lean()
  ]);

  const active = tasks.filter((t) => t.status !== 'DONE');
  const overdue = active.filter((t) => t.dueDate && t.dueDate < today);
  const dueToday = active.filter((t) => t.dueDate === today);
  const urgent = active.filter((t) => t.priority === 'Urgent');

  const habitsDone = habits.filter((h) => (h.completedDates || []).includes(today)).length;
  const waterMl = wellness ? wellness.waterMl || 0 : 0;
  const waterGoal = wellness ? wellness.waterGoalMl || 2000 : 2000;
  const sleepHours = wellness ? wellness.sleepHours || 0 : 0;

  const listItems = (arr, emptyMsg) =>
    arr.length === 0
      ? `<p style="color:#6b7280;font-size:13px;margin:4px 0;">${emptyMsg}</p>`
      : `<ul style="padding-left:18px;margin:6px 0;color:#111827;font-size:13.5px;">${arr
          .slice(0, 6)
          .map((t) => `<li style="margin-bottom:4px;"><b>${t.title}</b> (${t.priority}${t.dueDate ? ` · Due ${t.dueDate}` : ''})</li>`)
          .join('')}</ul>`;

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f5f6f7;padding:24px;border-radius:16px;">
      <div style="background:linear-gradient(135deg,#1b7a43,#0f4627);color:#ffffff;padding:22px 24px;border-radius:14px;margin-bottom:16px;">
        <h2 style="margin:0 0 4px;font-size:20px;">☁️ CloudBoard Daily Digest</h2>
        <p style="margin:0;font-size:13px;opacity:0.9;">Good morning, ${user.name || 'there'} · ${today}</p>
      </div>
      <div style="background:#ffffff;padding:18px 20px;border-radius:14px;border:1px solid #e5e7eb;margin-bottom:14px;">
        <h3 style="margin:0 0 8px;color:#b91c1c;font-size:15px;">🚨 Overdue Tasks (${overdue.length})</h3>
        ${listItems(overdue, 'Great job! No overdue tasks.')}
      </div>
      <div style="background:#ffffff;padding:18px 20px;border-radius:14px;border:1px solid #e5e7eb;margin-bottom:14px;">
        <h3 style="margin:0 0 8px;color:#166534;font-size:15px;">📅 Due Today (${dueToday.length})</h3>
        ${listItems(dueToday, 'No tasks due today.')}
      </div>
      <div style="background:#ffffff;padding:18px 20px;border-radius:14px;border:1px solid #e5e7eb;margin-bottom:14px;">
        <h3 style="margin:0 0 8px;color:#c2410c;font-size:15px;">🔥 Urgent Priorities (${urgent.length})</h3>
        ${listItems(urgent, 'No urgent tasks pending.')}
      </div>
      <div style="background:#ecfdf5;padding:16px 20px;border-radius:14px;border:1px solid #bbf7d0;margin-bottom:14px;">
        <h3 style="margin:0 0 8px;color:#14532d;font-size:15px;">💚 Wellness & Habits Snapshot</h3>
        <p style="margin:4px 0;font-size:13.5px;color:#14532d;">💧 Hydration: <b>${waterMl} / ${waterGoal} ml</b></p>
        <p style="margin:4px 0;font-size:13.5px;color:#14532d;">😴 Sleep: <b>${sleepHours > 0 ? `${sleepHours}h` : 'Not logged'}</b></p>
        <p style="margin:4px 0;font-size:13.5px;color:#14532d;">🔥 Habits completed today: <b>${habitsDone} / ${habits.length}</b></p>
      </div>
      <p style="text-align:center;font-size:12px;color:#6b7280;margin:14px 0 0;">
        Open <a href="https://finalproject-cloudcomputing.onrender.com" style="color:#166534;font-weight:700;">CloudBoard Assistant</a> to manage your day.
      </p>
    </div>
  `;

  return {
    today,
    subject: `[CloudBoard] Daily Digest — ${dueToday.length} due today, ${overdue.length} overdue (${today})`,
    html,
    summary: {
      overdueCount: overdue.length,
      dueTodayCount: dueToday.length,
      urgentCount: urgent.length,
      habitsDone,
      habitsTotal: habits.length,
      waterMl,
      waterGoal
    }
  };
}

// POST /api/digest/send  (Manual trigger for live demo!)
exports.sendDigestNow = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    if (!user || !user.email) {
      return res.status(400).json({ error: 'No email address associated with this account' });
    }

    const digest = await buildDigestHtml(user);

    // Send directly so we can return Ethereal preview URL if in Cloud Simulation mode
    let previewUrl = null;
    let deliveryMode = process.env.SMTP_HOST ? 'SMTP' : 'Cloud Simulation (Ethereal)';
    try {
      const info = await sendNotificationEmail({
        to: user.email,
        subject: digest.subject,
        html: digest.html
      });
      const nodemailer = require('nodemailer');
      previewUrl = nodemailer.getTestMessageUrl(info) || null;
    } catch (mailErr) {
      // Fall back to queue job if direct Ethereal call fails transiently
      await addQueueJob('send-email', {
        to: user.email,
        subject: digest.subject,
        html: digest.html
      });
      deliveryMode = 'Queued (Fallback)';
    }

    res.status(200).json({
      message: `Daily Digest prepared & sent to ${user.email}`,
      deliveryMode,
      previewUrl,
      summary: digest.summary
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to send Daily Digest: ' + err.message });
  }
};

// Lightweight Daily Scheduler (runs check every 15 min, fires once per day at 07:00 VN time)
let lastScheduledDate = null;
function startDailyDigestScheduler() {
  setInterval(async () => {
    try {
      const now = new Date();
      const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
      const today = vnTime.toISOString().split('T')[0];
      const hour = vnTime.getUTCHours();

      if (hour === 7 && lastScheduledDate !== today) {
        lastScheduledDate = today;
        const users = await User.find({ email: { $exists: true, $ne: '' } }).lean();
        console.log(`[Digest Scheduler] 📧 Dispatching daily digest for ${users.length} users (${today})`);
        for (const u of users) {
          const digest = await buildDigestHtml(u);
          await addQueueJob('send-email', {
            to: u.email,
            subject: digest.subject,
            html: digest.html
          });
        }
      }
    } catch (err) {
      console.warn('[Digest Scheduler] Error:', err.message);
    }
  }, 15 * 60 * 1000);
}

exports.startDailyDigestScheduler = startDailyDigestScheduler;
