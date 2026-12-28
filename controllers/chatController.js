const Task = require('../models/Task');
const Project = require('../models/Project');
const WellnessLog = require('../models/WellnessLog');
const Habit = require('../models/Habit');
const FocusSession = require('../models/FocusSession');
const { clearCache } = require('../services/cacheService');

function getOffsetDateVN(daysOffset = 0) {
  const now = new Date();
  const vnTime = new Date(now.getTime() + (7 * 3600 + daysOffset * 86400) * 1000);
  return vnTime.toISOString().split('T')[0];
}

function getTodayVN() {
  return getOffsetDateVN(0);
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function getDaysDiff(dateStr, todayStr) {
  if (!dateStr) return null;
  const d1 = new Date(dateStr);
  const d2 = new Date(todayStr);
  const diffTime = d1.getTime() - d2.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

function computeHabitStreak(completedDates = [], todayStr) {
  const set = new Set(completedDates);
  let streak = 0;
  let offset = set.has(todayStr) ? 0 : -1;
  while (offset > -365) {
    const d = getOffsetDateVN(offset);
    if (set.has(d)) {
      streak++;
      offset--;
    } else {
      break;
    }
  }
  return streak;
}

function detectVietnamese(text) {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text) ||
    /\b(hôm nay|quá hạn|nhắc|công việc|tài liệu|tiến độ|sức khỏe|thói quen|lập kế hoạch|uống|ngủ|tập)\b/i.test(text);
}

// 1. Endpoint: Quick reminder counts for floating badge
exports.getReminders = async (req, res) => {
  try {
    if (!req.user) {
      return res.status(200).json({
        authenticated: false,
        overdueCount: 0,
        todayCount: 0,
        urgentCount: 0,
        attachmentsCount: 0,
        totalTasks: 0
      });
    }

    const userId = req.user.id;
    const accessibleProjects = await Project.find({
      $or: [{ owner: userId }, { members: userId }]
    }).select('_id');
    const projectIds = accessibleProjects.map(p => p._id);

    let filter = {
      $or: [
        { creator: userId },
        { assignee: userId },
        { project: { $in: projectIds } }
      ]
    };
    if (req.user.role === 'admin') filter = {};

    const tasks = await Task.find(filter);
    const today = getTodayVN();

    let overdueCount = 0;
    let todayCount = 0;
    let urgentCount = 0;
    let attachmentsCount = 0;

    tasks.forEach(t => {
      if (t.status !== 'DONE') {
        if (t.dueDate) {
          if (t.dueDate < today) overdueCount++;
          else if (t.dueDate === today) todayCount++;
        }
        if (t.priority === 'Urgent') urgentCount++;
      }
      if (t.attachments && t.attachments.length > 0) {
        attachmentsCount += t.attachments.length;
      }
    });

    res.status(200).json({
      authenticated: true,
      userName: req.user.name || 'there',
      overdueCount,
      todayCount,
      urgentCount,
      attachmentsCount,
      totalTasks: tasks.length
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load reminders: ' + err.message });
  }
};

// 2. Endpoint: Upgraded Agentic AI Assistant
exports.processMessage = async (req, res) => {
  try {
    const rawMessage = (req.body && req.body.message) ? String(req.body.message).trim() : '';
    const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-10) : [];
    const lowerMsg = rawMessage.toLowerCase();
    const isVi = detectVietnamese(rawMessage);

    // Unauthenticated guard
    if (!req.user) {
      return res.status(200).json({
        reply: isVi
          ? `Xin chào bạn! Tôi là **Trợ lý AI CloudBoard** 🤖.\n\nHiện tại bạn **chưa đăng nhập**, nên tôi chưa thể truy xuất công việc, sức khỏe và thói quen của bạn.\n\n👉 Vui lòng nhấn **"Sign In"** ở góc trên bên phải để mở khóa toàn bộ tính năng trợ lý thông minh!`
          : `Hello! I am your **CloudBoard AI Assistant** 🤖.\n\nYou are **currently not signed in**, so I cannot access your private tasks, habits, or wellness logs.\n\n👉 Please click **"Sign In"** (or Continue with Google) at the top-right to unlock full AI commands!`,
        suggestions: ['What is CloudBoard?', 'How to sign in with Google?'],
        documents: [],
        quickActions: []
      });
    }

    const userId = req.user.id;
    const userName = req.user.name || 'there';
    const today = getTodayVN();

    // Load 360° user context in parallel
    const accessibleProjects = await Project.find({
      $or: [{ owner: userId }, { members: userId }]
    }).select('_id name owner members');
    const projectIds = accessibleProjects.map(p => p._id);

    let taskFilter = {
      $or: [
        { creator: userId },
        { assignee: userId },
        { project: { $in: projectIds } }
      ]
    };
    if (req.user.role === 'admin') taskFilter = {};

    const [tasks, wellnessLog, habits, todayFocusSessions] = await Promise.all([
      Task.find(taskFilter)
        .populate('assignee', 'name email avatar')
        .populate('creator', 'name email')
        .populate('project', 'name')
        .sort({ createdAt: -1 }),
      WellnessLog.findOne({ user: userId, date: today }),
      Habit.find({ user: userId }).sort({ createdAt: 1 }),
      FocusSession.find({ user: userId, date: today, mode: 'focus' }).lean()
    ]);

    const focusMinutesToday = todayFocusSessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);

    // Classify tasks
    const overdueTasks = [];
    const todayTasks = [];
    const upcomingTasks = [];
    const urgentTasks = [];
    const inProgressTasks = [];
    const openTasks = [];
    const doneTasks = [];
    const allAttachments = [];

    tasks.forEach(t => {
      const diff = getDaysDiff(t.dueDate, today);
      const isDone = t.status === 'DONE';

      if (!isDone) {
        openTasks.push(t);
        if (t.dueDate) {
          if (t.dueDate < today) overdueTasks.push({ task: t, daysLate: Math.abs(diff) });
          else if (t.dueDate === today) todayTasks.push(t);
          else if (diff > 0 && diff <= 3) upcomingTasks.push({ task: t, daysLeft: diff });
        }
        if (t.priority === 'Urgent') urgentTasks.push(t);
        if (t.status === 'IN_PROGRESS') inProgressTasks.push(t);
      } else {
        doneTasks.push(t);
      }

      if (t.attachments && t.attachments.length > 0) {
        t.attachments.forEach(att => {
          allAttachments.push({
            fileName: att.fileName,
            fileUrl: att.fileUrl,
            fileSize: att.fileSize,
            fileType: att.fileType,
            uploadedAt: att.uploadedAt,
            taskTitle: t.title,
            taskId: t._id,
            project: t.project ? t.project.name : 'Personal'
          });
        });
      }
    });

    const habitsSummary = habits.map(h => {
      const doneToday = (h.completedDates || []).includes(today);
      return {
        id: h._id.toString(),
        title: h.title,
        icon: h.icon || '✅',
        category: h.category,
        doneToday,
        streak: computeHabitStreak(h.completedDates, today)
      };
    });

    // Helper: ensure wellness doc exists
    const getOrCreateWellness = async () => {
      if (wellnessLog) return wellnessLog;
      return new WellnessLog({ user: userId, date: today, waterGoalMl: 2000, waterMl: 0 });
    };

    // =========================================================
    // ACTIONABLE COMMANDS (Real DB & UI Control!)
    // =========================================================

    // ACTION 1: Log Water ("/water 300", "log 500ml water", "drank 250ml", "uống 300ml nước")
    const waterMatch = rawMessage.match(/(?:^\/water\s+|(?:log|drink|drank|add|uống|thêm)\s+)(\d{2,4})\s*(?:ml|mL)?(?:\s*(?:water|nước))?/i);
    if (waterMatch && (lowerMsg.startsWith('/water') || lowerMsg.includes('water') || lowerMsg.includes('nước') || lowerMsg.includes('ml') || lowerMsg.includes('drank') || lowerMsg.includes('drink') || lowerMsg.includes('uống'))) {
      const amountMl = Math.min(Math.max(parseInt(waterMatch[1], 10) || 250, 50), 3000);
      const log = await getOrCreateWellness();
      log.waterMl = (log.waterMl || 0) + amountMl;
      await log.save();
      const pct = Math.min(Math.round((log.waterMl / (log.waterGoalMl || 2000)) * 100), 100);
      return res.status(200).json({
        reply: isVi
          ? `💧 **Đã ghi nhận lượng nước!** Cộng thêm **+${amountMl} ml**.\n\nTổng hôm nay: **${log.waterMl} / ${log.waterGoalMl} ml** (**${pct}%** mục tiêu). ${pct >= 100 ? '🎉 Bạn đã đạt mục tiêu hôm nay!' : 'Tiếp tục duy trì nhé!'}`
          : `💧 **Hydration Logged!** Added **+${amountMl} ml**.\n\nToday's total: **${log.waterMl} / ${log.waterGoalMl} ml** (**${pct}%** of daily goal). ${pct >= 100 ? '🎉 Daily goal reached!' : 'Keep staying hydrated!'}`,
        suggestions: ['🗓️ Plan my day', '💚 My Health Status', '🔥 My Habits', '🔴 Urgent & Overdue'],
        documents: [],
        quickActions: [{ label: '💧 +250ml Water', command: 'Log 250ml water' }],
        action: { type: 'wellness_updated', waterMl: log.waterMl }
      });
    }

    // ACTION 2: Log Sleep ("/sleep 7.5", "slept 7.5 hours", "ngủ 8 tiếng")
    const sleepMatch = rawMessage.match(/(?:^\/sleep\s+|(?:slept|sleep|log\s+sleep|ngủ)\s+)(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours|tiếng|giờ)?/i);
    if (sleepMatch) {
      const hours = Math.min(Math.max(parseFloat(sleepMatch[1]) || 0, 0.5), 24);
      const log = await getOrCreateWellness();
      log.sleepHours = hours;
      if (!log.sleepQuality) {
        log.sleepQuality = hours >= 7.5 ? 'excellent' : hours >= 6.5 ? 'good' : hours >= 5 ? 'fair' : 'poor';
      }
      await log.save();
      return res.status(200).json({
        reply: isVi
          ? `😴 **Đã lưu giấc ngủ!** Bạn đã ngủ **${hours} giờ** (chất lượng: **${log.sleepQuality}**).\n\n${hours >= 7 ? '✨ Tuyệt vời! Giấc ngủ đủ giúp tăng khả năng tập trung.' : '💡 Hôm nay nhớ nghỉ ngơi sớm hơn để bù lại năng lượng nhé!'}`
          : `😴 **Sleep Logged!** Recorded **${hours} hours** (quality: **${log.sleepQuality}**).\n\n${hours >= 7 ? '✨ Great rest! Your focus score will thank you.' : '💡 Try winding down a bit earlier tonight to recharge!'}`,
        suggestions: ['🗓️ Plan my day', '💚 My Health Status', '💧 Log 250ml water', '⏱️ Start 25m focus'],
        documents: [],
        quickActions: [],
        action: { type: 'wellness_updated', sleepHours: hours }
      });
    }

    // ACTION 3: Log Exercise ("/exercise 30", "log 30 min exercise", "workout 45m", "tập 30 phút")
    const exerciseMatch = rawMessage.match(/(?:^\/exercise\s+|(?:exercise|workout|run|gym|log\s+exercise|tập|tập\s+thể\s+dục)\s+)(\d{1,3})\s*(?:m|min|mins|minutes|phút)?/i) ||
                          rawMessage.match(/(?:log|add|did)\s+(\d{1,3})\s*(?:m|min|mins|minutes)\s*(?:of\s+)?(?:exercise|workout|cardio|running)/i);
    if (exerciseMatch) {
      const mins = Math.min(Math.max(parseInt(exerciseMatch[1], 10) || 15, 1), 300);
      const log = await getOrCreateWellness();
      log.exerciseMinutes = (log.exerciseMinutes || 0) + mins;
      await log.save();
      return res.status(200).json({
        reply: isVi
          ? `🏃 **Đã ghi nhận tập luyện!** Cộng thêm **+${mins} phút**.\n\nTổng thời gian vận động hôm nay: **${log.exerciseMinutes} phút**. Đừng quên bổ sung nước nhé!`
          : `🏃 **Exercise Logged!** Added **+${mins} min**.\n\nTotal active time today: **${log.exerciseMinutes} min**. Don't forget to hydrate!`,
        suggestions: ['💧 Log 250ml water', '💚 My Health Status', '🔥 My Habits', '🗓️ Plan my day'],
        documents: [],
        quickActions: [{ label: '💧 Log 250ml Water', command: 'Log 250ml water' }],
        action: { type: 'wellness_updated', exerciseMinutes: log.exerciseMinutes }
      });
    }

    // ACTION 4: Log Mood ("/mood great", "mood tired", "feeling good")
    const moodMatch = rawMessage.match(/(?:^\/mood\s+|(?:mood|feeling|tâm\s+trạng)\s*:?\s*)(great|good|okay|tired|stressed|tuyệt|tốt|ổn|mệt|căng thẳng)/i);
    if (moodMatch) {
      const mapMood = {
        great: 'great', tuyệt: 'great',
        good: 'good', tốt: 'good',
        okay: 'okay', ổn: 'okay',
        tired: 'tired', mệt: 'tired',
        stressed: 'stressed', 'căng thẳng': 'stressed'
      };
      const moodVal = mapMood[moodMatch[1].toLowerCase()] || 'good';
      const log = await getOrCreateWellness();
      log.mood = moodVal;
      await log.save();
      const tip = (moodVal === 'tired' || moodVal === 'stressed')
        ? (isVi ? '🌿 Gợi ý: Hãy thử bài tập thở **4-7-8** trong tab **Health & Wellness** để thư giãn 2 phút nhé!' : '🌿 Tip: Try the **4-7-8 Breathing Exercise** in **Health & Wellness** for 2 minutes to reset!')
        : (isVi ? '✨ Năng lượng tích cực rất tốt cho phiên học tập hôm nay!' : '✨ Awesome energy — great momentum for a focused session!');
      return res.status(200).json({
        reply: isVi
          ? `😊 **Đã cập nhật tâm trạng:** **${moodVal}**.\n\n${tip}`
          : `😊 **Mood Updated:** **${moodVal}**.\n\n${tip}`,
        suggestions: ['🗓️ Plan my day', '⏱️ Start 25m focus', '💚 My Health Status'],
        documents: [],
        quickActions: [],
        action: { type: 'wellness_updated', mood: moodVal }
      });
    }

    // ACTION 5: Start Pomodoro Focus Timer ("/focus 25", "start focus", "start 15m focus", "pomodoro")
    const focusMatch = rawMessage.match(/^(?:\/focus|start\s+(?:a\s+)?(?:\d+\s*(?:m|min|mins|minutes)\s+)?focus|start\s+pomodoro|bắt\s+đầu\s+focus|pomodoro)/i);
    if (focusMatch) {
      const numM = rawMessage.match(/(\d{1,2})\s*(?:m|min|mins|minutes|phút)?/);
      const minutes = numM ? Math.min(Math.max(parseInt(numM[1], 10), 5), 90) : 25;
      return res.status(200).json({
        reply: isVi
          ? `⏱️ **Đang khởi động Focus Timer (${minutes} phút)!**\n\nChúc bạn có một phiên tập trung sâu hiệu quả. Hãy tắt thông báo gây xao nhãng và nhớ quy tắc **20-20-20** bảo vệ mắt nhé!`
          : `⏱️ **Starting Focus Timer (${minutes} minutes)!**\n\nDeep focus mode activated. Minimize distractions and remember the **20-20-20** eye-care rule!`,
        suggestions: ['🗓️ Plan my day', '💚 My Health Status', '🔥 My Habits'],
        documents: [],
        quickActions: [],
        action: { type: 'start_focus', minutes }
      });
    }

    // ACTION 6: Trigger Daily Email Digest ("/digest", "send digest", "send daily digest")
    if (/^\/digest\b|send\s+(?:my\s+)?(?:daily\s+)?digest|gửi\s+(?:email\s+)?digest|gửi\s+email\s+tổng\s+kết/i.test(rawMessage)) {
      return res.status(200).json({
        reply: isVi
          ? `📧 **Đang gửi Daily Email Digest ngay bây giờ...**\n\nHệ thống sẽ tổng hợp các task quá hạn, hạn hôm nay, lượng nước, giấc ngủ và thói quen của bạn rồi gửi qua email (hoặc link xem trước Ethereal).`
          : `📧 **Sending your Daily Email Digest now...**\n\nCompiling your overdue tasks, today's deadlines, hydration, sleep, and habit progress into an HTML summary email.`,
        suggestions: ['🗓️ Plan my day', '📊 Progress Report', '💚 My Health Status'],
        documents: [],
        quickActions: [],
        action: { type: 'send_digest' }
      });
    }

    // ACTION 7: Complete or Move Task ("/done report", "complete task report", "finish task ...", "move task ... to in progress")
    const completeTaskMatch = rawMessage.match(/^(?:\/done|complete\s+task|finish\s+task|mark\s+done|done\s+task|hoàn\s+thành\s+task|xong\s+task)\s+(.+)/i);
    if (completeTaskMatch && completeTaskMatch[1]) {
      const kw = completeTaskMatch[1].trim().replace(/^["']|["']$/g, '').toLowerCase();
      const target = openTasks.find(t => t.title.toLowerCase().includes(kw));
      if (target) {
        target.status = 'DONE';
        target.completed = true;
        await target.save();
        await clearCache('tasks_');
        return res.status(200).json({
          reply: isVi
            ? `🎉 **Đã đánh dấu hoàn thành!**\n\n• **Công việc:** ${target.title}\n• **Trạng thái:** DONE ✅\n\nBảng Kanban và điểm Daily Score của bạn đã được cập nhật!`
            : `🎉 **Task Marked Complete!**\n\n• **Task:** ${target.title}\n• **Status:** DONE ✅\n\nYour Kanban Board and Daily Score have been updated!`,
          suggestions: ['🗓️ Plan my day', '🔴 Urgent & Overdue', '📊 Progress Report'],
          documents: [],
          quickActions: [],
          action: { type: 'task_updated', taskId: target._id }
        });
      }
      return res.status(200).json({
        reply: isVi
          ? `🔍 Không tìm thấy công việc nào đang mở khớp với *"${kw}"*.`
          : `🔍 Could not find an open task matching *"${kw}"*.`,
        suggestions: ['🔴 Urgent & Overdue', '📅 Due Today', '📊 Progress Report'],
        documents: [],
        quickActions: openTasks.slice(0, 3).map(t => ({
          label: `✅ Done: ${t.title.slice(0, 24)}`,
          command: `Complete task ${t.title}`
        }))
      });
    }

    // ACTION 8: Move Task Status ("move task X to in progress / in review / todo / done")
    const moveTaskMatch = rawMessage.match(/^move\s+task\s+(.+?)\s+to\s+(todo|to\s+do|in\s+progress|in_progress|in\s+review|in_review|done)/i);
    if (moveTaskMatch) {
      const kw = moveTaskMatch[1].trim().toLowerCase();
      const rawStatus = moveTaskMatch[2].toLowerCase().replace(/\s+/g, '_');
      const statusMap = { todo: 'TODO', to_do: 'TODO', in_progress: 'IN_PROGRESS', in_review: 'IN_REVIEW', done: 'DONE' };
      const newStatus = statusMap[rawStatus] || 'IN_PROGRESS';
      const target = tasks.find(t => t.title.toLowerCase().includes(kw));
      if (target) {
        target.status = newStatus;
        target.completed = newStatus === 'DONE';
        await target.save();
        await clearCache('tasks_');
        return res.status(200).json({
          reply: `🔄 **Task Updated!**\n\n• **Task:** ${target.title}\n• **New Status:** \`${newStatus}\``,
          suggestions: ['🗓️ Plan my day', '📊 Progress Report'],
          documents: [],
          quickActions: [],
          action: { type: 'task_updated', taskId: target._id }
        });
      }
    }

    // ACTION 9: Check-in Habit ("/habit reading", "check in habit water", "tick habit ...")
    const habitActionMatch = rawMessage.match(/^(?:\/habit|check\s*in\s+habit|tick\s+habit|complete\s+habit|done\s+habit|check\s+habit|tick\s+thói\s+quen)\s+(.+)/i);
    if (habitActionMatch && habitActionMatch[1]) {
      const kw = habitActionMatch[1].trim().toLowerCase();
      const targetHabit = habits.find(h => h.title.toLowerCase().includes(kw));
      if (targetHabit) {
        const idx = targetHabit.completedDates.indexOf(today);
        let checkedNow = false;
        if (idx >= 0) {
          targetHabit.completedDates.splice(idx, 1);
        } else {
          targetHabit.completedDates.push(today);
          checkedNow = true;
        }
        await targetHabit.save();
        const streak = computeHabitStreak(targetHabit.completedDates, today);
        return res.status(200).json({
          reply: checkedNow
            ? (isVi
                ? `🔥 **Đã check-in thói quen!**\n\n• **Thói quen:** ${targetHabit.icon || '✅'} ${targetHabit.title}\n• **Chuỗi Streak hiện tại:** **${streak} ngày** 🔥`
                : `🔥 **Habit Checked In!**\n\n• **Habit:** ${targetHabit.icon || '✅'} ${targetHabit.title}\n• **Current Streak:** **${streak} day(s)** 🔥`)
            : `↩️ Unchecked **${targetHabit.title}** for today (Streak: **${streak} day(s)**).`,
          suggestions: ['🔥 My Habits', '🗓️ Plan my day', '💚 My Health Status'],
          documents: [],
          quickActions: [],
          action: { type: 'habit_updated', habitId: targetHabit._id }
        });
      }
      return res.status(200).json({
        reply: isVi
          ? `Không tìm thấy thói quen nào khớp với *"${kw}"*.`
          : `Could not find a habit matching *"${kw}"*.`,
        suggestions: ['🔥 My Habits', '🗓️ Plan my day'],
        documents: [],
        quickActions: habitsSummary.filter(h => !h.doneToday).slice(0, 3).map(h => ({
          label: `${h.icon} Check in: ${h.title.slice(0, 22)}`,
          command: `Check in habit ${h.title}`
        }))
      });
    }

    // ACTION 10: Create Task ("/task ...", "create task ...", "add task ...", "remind me to ...")
    const createTaskMatch = rawMessage.match(/^(?:\/task|create\s+task|add\s+task|new\s+task|remind\s+me\s+to|tạo\s+task|thêm\s+task|thêm\s+công\s+việc|nhắc\s+tôi)\s+(.+)/i);
    if (createTaskMatch && createTaskMatch[1]) {
      let rawTitle = createTaskMatch[1].trim();
      let priority = 'Medium';
      let dueDate = today;

      if (/\b(urgent|asap|critical|khẩn cấp)\b/i.test(rawTitle)) {
        priority = 'Urgent';
        rawTitle = rawTitle.replace(/\b(priority\s*:?\s*)?(urgent|asap|critical|khẩn cấp)\b/gi, '').trim();
      } else if (/\b(high|quan trọng|cao)\b/i.test(rawTitle)) {
        priority = 'High';
        rawTitle = rawTitle.replace(/\b(priority\s*:?\s*)?(high|quan trọng|cao)\b/gi, '').trim();
      } else if (/\b(low|thấp)\b/i.test(rawTitle)) {
        priority = 'Low';
        rawTitle = rawTitle.replace(/\b(priority\s*:?\s*)?(low|thấp)\b/gi, '').trim();
      } else if (/\b(medium|trung bình)\b/i.test(rawTitle)) {
        priority = 'Medium';
        rawTitle = rawTitle.replace(/\b(priority\s*:?\s*)?(medium|trung bình)\b/gi, '').trim();
      }

      const explicitDate = rawTitle.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (explicitDate) {
        dueDate = explicitDate[1];
        rawTitle = rawTitle.replace(explicitDate[0], '').replace(/\b(due|by|on|hạn)\b/gi, '').trim();
      } else if (/\b(tomorrow|ngày mai)\b/i.test(rawTitle)) {
        dueDate = getOffsetDateVN(1);
        rawTitle = rawTitle.replace(/\b(due|by|on|hạn)?\s*(tomorrow|ngày mai)\b/gi, '').trim();
      } else if (/\b(today|hôm nay)\b/i.test(rawTitle)) {
        dueDate = today;
        rawTitle = rawTitle.replace(/\b(due|by|on|hạn)?\s*(today|hôm nay)\b/gi, '').trim();
      }

      rawTitle = rawTitle.replace(/^[-:,\s]+|[-:,\s]+$/g, '').replace(/\s{2,}/g, ' ').trim();

      if (rawTitle.length >= 2) {
        const createdTask = await Task.create({
          title: rawTitle,
          description: 'Created via CloudBoard AI Assistant',
          priority,
          status: 'TODO',
          dueDate,
          creator: userId,
          assignee: userId
        });
        await clearCache('tasks_');

        return res.status(200).json({
          reply: isVi
            ? `✅ **Đã tạo công việc mới!**\n\n• **Tiêu đề:** ${createdTask.title}\n• **Hạn chót:** ${createdTask.dueDate}\n• **Ưu tiên:** ${createdTask.priority}\n• **Trạng thái:** To Do`
            : `✅ **Task Created Successfully!**\n\n• **Title:** ${createdTask.title}\n• **Due Date:** ${createdTask.dueDate}\n• **Priority:** ${createdTask.priority}\n• **Status:** To Do\n\nAdded to your **My Day** and **Kanban Board**!`,
          suggestions: ['🗓️ Plan my day', '⏱️ Start 25m focus', '📅 Due Today', '📊 Progress Report'],
          documents: [],
          quickActions: [
            { label: '⏱️ Focus 25m now', command: 'Start 25m focus' },
            { label: `✅ Mark Done`, command: `Complete task ${createdTask.title}` }
          ],
          action: { type: 'task_created', taskId: createdTask._id }
        });
      }
    }

    // ACTION 11: AI Daily Planner ("/plan", "plan my day", "daily plan", "lập kế hoạch hôm nay")
    if (/^\/plan\b|plan\s+my\s+day|daily\s+plan|schedule\s+my\s+day|lập\s+kế\s+hoạch/i.test(rawMessage)) {
      const waterMl = wellnessLog ? wellnessLog.waterMl || 0 : 0;
      const waterGoal = wellnessLog ? wellnessLog.waterGoalMl || 2000 : 2000;
      const waterLeft = Math.max(0, waterGoal - waterMl);
      const pendingHabits = habitsSummary.filter(h => !h.doneToday);

      // Pick top tasks for morning / afternoon
      const priorityRank = { Urgent: 4, High: 3, Medium: 2, Low: 1 };
      const sortedOpen = [...openTasks].sort((a, b) => {
        const aOver = a.dueDate && a.dueDate < today ? 1 : 0;
        const bOver = b.dueDate && b.dueDate < today ? 1 : 0;
        if (aOver !== bOver) return bOver - aOver;
        const aTod = a.dueDate === today ? 1 : 0;
        const bTod = b.dueDate === today ? 1 : 0;
        if (aTod !== bTod) return bTod - aTod;
        return (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
      });

      const morningTasks = sortedOpen.slice(0, 2);
      const afternoonTasks = sortedOpen.slice(2, 4);
      const recommendedPomos = Math.min(Math.max(morningTasks.length * 2 + afternoonTasks.length, 2), 6);

      let planText = isVi
        ? `🗓️ **KẾ HOẠCH THÔNG MINH CHO ${userName.toUpperCase()} (${today})**\n\n`
        : `🗓️ **AI DAILY PLAN FOR ${userName.toUpperCase()} (${today})**\n\n`;

      planText += isVi ? `🌅 **BUỔI SÁNG — Ưu tiên cao nhất:**\n` : `🌅 **MORNING — High-Impact Deep Work:**\n`;
      if (morningTasks.length > 0) {
        morningTasks.forEach(t => {
          const tag = t.dueDate && t.dueDate < today ? '🚨 Overdue' : t.dueDate === today ? '📅 Today' : t.priority;
          planText += `• **${t.title}** (${tag}) — 1–2 Pomodoro (25m)\n`;
        });
      } else {
        planText += isVi ? `• Không có task gấp — tranh thủ dọn cột To Do hoặc học kỹ năng mới!\n` : `• No urgent deadlines — great time for proactive learning or reviewing upcoming goals!\n`;
      }

      planText += `\n` + (isVi ? `☀️ **BUỔI CHIỀU — Hoàn thiện & Cộng tác:**\n` : `☀️ **AFTERNOON — Execution & Collaboration:**\n`);
      if (afternoonTasks.length > 0) {
        afternoonTasks.forEach(t => {
          planText += `• **${t.title}** (${t.priority} | Due: ${t.dueDate || 'Flexible'})\n`;
        });
      } else {
        planText += isVi ? `• Kiểm tra tiến độ dự án nhóm & xem lại tài liệu đính kèm.\n` : `• Review team project updates and clear any pending invitations.\n`;
      }

      planText += `\n` + (isVi ? `🌙 **SỨC KHỎE & THÓI QUEN HÔM NAY:**\n` : `🌙 **WELLNESS & HABITS CHECKLIST:**\n`);
      planText += `• 💧 ${waterLeft > 0 ? (isVi ? `Cần uống thêm **${waterLeft} ml** nước để đạt mục tiêu ${waterGoal} ml` : `Drink **${waterLeft} ml** more water to hit ${waterGoal} ml`) : (isVi ? 'Đã đạt mục tiêu nước hôm nay 🎉' : 'Hydration goal reached 🎉')}\n`;
      planText += `• ⏱️ ${isVi ? `Đã tập trung **${focusMinutesToday} phút** (đề xuất **${recommendedPomos} phiên Pomodoro** hôm nay)` : `Focused **${focusMinutesToday} min** so far (target: **${recommendedPomos} Pomodoros** today)`}\n`;
      if (pendingHabits.length > 0) {
        planText += `• 🔥 ${isVi ? 'Thói quen chưa tick:' : 'Pending habits:'} ${pendingHabits.slice(0, 3).map(h => `${h.icon} **${h.title}**`).join(', ')}\n`;
      } else if (habitsSummary.length > 0) {
        planText += `• 🔥 ${isVi ? 'Tất cả thói quen hôm nay đã hoàn thành! 🎉' : 'All daily habits completed! 🎉'}\n`;
      }

      const quickActions = [{ label: '⏱️ Start 25m Focus', command: 'Start 25m focus' }];
      if (waterLeft > 0) quickActions.push({ label: '💧 +250ml Water', command: 'Log 250ml water' });
      if (morningTasks[0]) quickActions.push({ label: `✅ Done: ${morningTasks[0].title.slice(0, 20)}`, command: `Complete task ${morningTasks[0].title}` });

      return res.status(200).json({
        reply: planText,
        suggestions: ['⏱️ Start 25m focus', '🔥 My Habits', '💚 My Health Status', '📧 Send Daily Digest'],
        documents: [],
        quickActions
      });
    }

    // ACTION 12: View Habits & Streaks
    if (/\b(habits?|streaks?|thói quen)\b/i.test(lowerMsg)) {
      if (habitsSummary.length === 0) {
        return res.status(200).json({
          reply: isVi
            ? `🔥 Bạn chưa tạo thói quen nào.\n\n👉 Mở tab **Habits & Streaks** ở thanh bên trái để thêm thói quen hằng ngày nhé!`
            : `🔥 You haven't created any habits yet.\n\n👉 Open the **Habits & Streaks** tab in the sidebar to start building daily streaks!`,
          suggestions: ['🗓️ Plan my day', '💚 My Health Status'],
          documents: [],
          quickActions: []
        });
      }
      const doneCount = habitsSummary.filter(h => h.doneToday).length;
      let text = isVi
        ? `🔥 **THÓI QUEN & STREAK HÔM NAY (${doneCount}/${habitsSummary.length}):**\n\n`
        : `🔥 **TODAY'S HABITS & STREAKS (${doneCount}/${habitsSummary.length}):**\n\n`;
      habitsSummary.forEach(h => {
        text += `• ${h.doneToday ? '✅' : '⬜'} ${h.icon} **${h.title}** — Streak: **${h.streak} day(s)**\n`;
      });
      text += isVi
        ? `\n💡 *Bấm nút bên dưới hoặc gõ \`/habit <tên>\` để check-in nhanh!*`
        : `\n💡 *Click a quick button below or type \`/habit <name>\` to check in instantly!*`;

      return res.status(200).json({
        reply: text,
        suggestions: ['🗓️ Plan my day', '💚 My Health Status', '📊 Progress Report'],
        documents: [],
        quickActions: habitsSummary.filter(h => !h.doneToday).slice(0, 3).map(h => ({
          label: `${h.icon} Check in: ${h.title.slice(0, 20)}`,
          command: `Check in habit ${h.title}`
        }))
      });
    }

    // ACTION 13: Health / Wellness status check
    if (
      lowerMsg.includes('health') ||
      lowerMsg.includes('wellness') ||
      lowerMsg.includes('water status') ||
      lowerMsg.includes('sleep') ||
      lowerMsg.includes('mood') ||
      lowerMsg.includes('sức khỏe') ||
      lowerMsg.includes('nước uống')
    ) {
      const waterMl = wellnessLog ? wellnessLog.waterMl || 0 : 0;
      const waterGoal = wellnessLog ? wellnessLog.waterGoalMl || 2000 : 2000;
      const pct = Math.min(Math.round((waterMl / waterGoal) * 100), 100);
      const sleep = wellnessLog ? wellnessLog.sleepHours || 0 : 0;
      const exercise = wellnessLog ? wellnessLog.exerciseMinutes || 0 : 0;
      const mood = wellnessLog && wellnessLog.mood ? wellnessLog.mood : 'Not logged';
      const habitsDone = habitsSummary.filter(h => h.doneToday).length;

      return res.status(200).json({
        reply: `💚 **TODAY'S WELLNESS SUMMARY (${today}):**\n\n` +
               `• 💧 **Hydration:** ${waterMl} / ${waterGoal} ml (${pct}%)\n` +
               `• 😴 **Sleep:** ${sleep > 0 ? `${sleep} hours` : 'Not logged yet'}\n` +
               `• 🏃 **Exercise:** ${exercise} min\n` +
               `• 😊 **Mood:** ${mood}\n` +
               `• ⏱️ **Focus Today:** ${focusMinutesToday} min\n` +
               `• 🔥 **Habits Done:** ${habitsDone} / ${habitsSummary.length}\n\n` +
               `💡 *Try: \`/water 250\`, \`/sleep 7.5\`, \`/exercise 30\`, or \`/mood great\`!*`,
        suggestions: ['💧 Log 250ml water', '🗓️ Plan my day', '🔥 My Habits', '⏱️ Start 25m focus'],
        documents: [],
        quickActions: [
          { label: '💧 +250ml Water', command: 'Log 250ml water' },
          { label: '😴 Slept 7.5h', command: 'Slept 7.5 hours' },
          { label: '🏃 +30m Exercise', command: 'Log 30 min exercise' }
        ]
      });
    }

    // =========================================================
    // TIER 2: UPGRADED GEMINI CLOUD LLM (360° Context + Memory)
    // =========================================================
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '') {
      try {
        const geminiReply = await callGeminiAI(rawMessage, history, {
          userName,
          today,
          isVi,
          tasksCount: tasks.length,
          overdueTasks,
          todayTasks,
          upcomingTasks,
          urgentTasks,
          inProgressTasks,
          doneTasks,
          allAttachments,
          wellness: wellnessLog ? {
            waterMl: wellnessLog.waterMl || 0,
            waterGoalMl: wellnessLog.waterGoalMl || 2000,
            sleepHours: wellnessLog.sleepHours || 0,
            exerciseMinutes: wellnessLog.exerciseMinutes || 0,
            mood: wellnessLog.mood || ''
          } : null,
          focusMinutesToday,
          habitsSummary
        });

        if (geminiReply) {
          return res.status(200).json({
            reply: geminiReply,
            suggestions: isVi
              ? ['🗓️ Lập kế hoạch hôm nay', '🔴 Việc khẩn cấp & quá hạn', '🔥 Thói quen của tôi', '📎 Tài liệu đính kèm']
              : ['🗓️ Plan my day', '🔴 Urgent & Overdue', '🔥 My Habits', '📎 Retrieve Attachments'],
            documents: /file|attach|doc|tài liệu|đính kèm|pdf|docx|xlsx/i.test(rawMessage) ? allAttachments.slice(0, 5) : [],
            quickActions: []
          });
        }
      } catch (geminiErr) {
        console.warn('Gemini API call failed, fallback to smart rule engine:', geminiErr.message);
      }
    }

    // =========================================================
    // TIER 1 FALLBACK: BUILT-IN SMART INTENT ENGINE
    // =========================================================
    let reply = '';
    let matchedDocuments = [];
    let quickActions = [];
    const isEn = !isVi;

    let suggestions = isEn
      ? ['🗓️ Plan my day', '🔴 Urgent & Overdue', '🔥 My Habits', '📎 Retrieve Attachments']
      : ['🗓️ Lập kế hoạch hôm nay', '🔴 Việc khẩn cấp & quá hạn', '🔥 Thói quen của tôi', '📎 Truy xuất tài liệu'];

    // Intent 1: Overdue & Deadlines
    if (
      lowerMsg.includes('overdue') ||
      lowerMsg.includes('deadline') ||
      lowerMsg.includes('remind') ||
      lowerMsg.includes('quá hạn') ||
      lowerMsg.includes('trễ') ||
      lowerMsg.includes('hạn chót') ||
      lowerMsg.includes('nhắc nhở') ||
      lowerMsg.includes('nhắc việc')
    ) {
      if (isEn) {
        reply += `📋 **TASK REMINDER REPORT FOR ${userName.toUpperCase()}**\n*(Today: ${today})*\n\n`;
        if (overdueTasks.length > 0) {
          reply += `🚨 **OVERDUE (${overdueTasks.length} tasks) — ACTION REQUIRED:**\n`;
          overdueTasks.forEach(({ task, daysLate }) => {
            reply += `• **${task.title}** (${daysLate}d late | Due: ${task.dueDate} | ${task.priority})\n`;
          });
          reply += `\n`;
        } else {
          reply += `✅ Awesome! You have no overdue tasks.\n\n`;
        }
        if (todayTasks.length > 0) {
          reply += `📅 **DUE TODAY (${todayTasks.length} tasks):**\n`;
          todayTasks.forEach(t => {
            reply += `• **${t.title}** (${t.status} | ${t.priority})\n`;
          });
          reply += `\n`;
        }
        if (upcomingTasks.length > 0) {
          reply += `⏳ **UPCOMING IN NEXT 3 DAYS (${upcomingTasks.length} tasks):**\n`;
          upcomingTasks.forEach(({ task, daysLeft }) => {
            reply += `• **${task.title}** (${daysLeft}d left | Due: ${task.dueDate})\n`;
          });
        }
      } else {
        reply += `📋 **BÁO CÁO NHẮC NHỞ CÔNG VIỆC (${today})**\n\n`;
        if (overdueTasks.length > 0) {
          reply += `🚨 **ĐÃ QUÁ HẠN (${overdueTasks.length} việc):**\n`;
          overdueTasks.forEach(({ task, daysLate }) => {
            reply += `• **${task.title}** (Trễ ${daysLate} ngày | Hạn: ${task.dueDate} | ${task.priority})\n`;
          });
          reply += `\n`;
        } else {
          reply += `✅ Tuyệt vời! Bạn không có việc quá hạn.\n\n`;
        }
        if (todayTasks.length > 0) {
          reply += `📅 **HẠN HÔM NAY (${todayTasks.length} việc):**\n`;
          todayTasks.forEach(t => {
            reply += `• **${t.title}** (${t.status} | ${t.priority})\n`;
          });
          reply += `\n`;
        }
        if (upcomingTasks.length > 0) {
          reply += `⏳ **SẮP TỚI HẠN (3 ngày tới — ${upcomingTasks.length} việc):**\n`;
          upcomingTasks.forEach(({ task, daysLeft }) => {
            reply += `• **${task.title}** (Còn ${daysLeft} ngày | Hạn: ${task.dueDate})\n`;
          });
        }
      }

      const actionable = [...overdueTasks.map(o => o.task), ...todayTasks].slice(0, 3);
      quickActions = actionable.map(t => ({
        label: `✅ Done: ${t.title.slice(0, 22)}`,
        command: `Complete task ${t.title}`
      }));
    }

    // Intent 2: Priority / Today
    else if (
      lowerMsg.includes('urgent') ||
      lowerMsg.includes('today') ||
      lowerMsg.includes('priority') ||
      lowerMsg.includes('hôm nay') ||
      lowerMsg.includes('cần làm gì') ||
      lowerMsg.includes('khẩn cấp') ||
      lowerMsg.includes('ưu tiên')
    ) {
      reply += isEn
        ? `🎯 **PRIORITY TASKS FOR ${userName.toUpperCase()}:**\n\n`
        : `🎯 **VIỆC ƯU TIÊN CHO ${userName.toUpperCase()}:**\n\n`;

      if (urgentTasks.length > 0) {
        reply += `🔥 **URGENT (${urgentTasks.length}):**\n`;
        urgentTasks.forEach(t => {
          reply += `• **${t.title}** — Due: ${t.dueDate || 'None'} | ${t.status}\n`;
        });
        reply += `\n`;
      }
      if (todayTasks.length > 0) {
        reply += `📅 **DUE TODAY (${today}):**\n`;
        todayTasks.forEach(t => {
          reply += `• **${t.title}** (${t.priority})\n`;
        });
        reply += `\n`;
      }
      if (inProgressTasks.length > 0) {
        reply += `⚡ **IN PROGRESS (${inProgressTasks.length}):**\n`;
        inProgressTasks.slice(0, 3).forEach(t => {
          reply += `• **${t.title}** (${t.priority})\n`;
        });
      }
      if (urgentTasks.length === 0 && todayTasks.length === 0 && inProgressTasks.length === 0) {
        reply += isEn
          ? `✨ No urgent tasks scheduled for today. Type \`/plan\` for a smart daily schedule!`
          : `✨ Không có việc khẩn cấp hôm nay. Gõ \`/plan\` để nhận lịch trình thông minh nhé!`;
      }

      quickActions = [...urgentTasks, ...todayTasks].slice(0, 2).map(t => ({
        label: `✅ Done: ${t.title.slice(0, 22)}`,
        command: `Complete task ${t.title}`
      }));
      quickActions.push({ label: '⏱️ Start 25m Focus', command: 'Start 25m focus' });
    }

    // Intent 3: Attachments & Document Retrieval
    else if (
      lowerMsg.includes('attachment') ||
      lowerMsg.includes('document') ||
      lowerMsg.includes('tài liệu') ||
      lowerMsg.includes('file') ||
      lowerMsg.includes('đính kèm') ||
      lowerMsg.includes('download') ||
      lowerMsg.includes('pdf') ||
      lowerMsg.includes('docx') ||
      lowerMsg.includes('xlsx')
    ) {
      if (allAttachments.length === 0) {
        reply = isEn
          ? `📂 No file attachments found in your tasks yet.\n\n👉 Open any task card on the Kanban Board and click **Attach file** (up to 10MB).`
          : `📂 Hiện chưa có tệp đính kèm nào trong công việc của bạn.\n\n👉 Mở một task bất kỳ trên bảng Kanban để đính kèm tệp (tối đa 10MB).`;
      } else {
        matchedDocuments = allAttachments;
        reply += isEn
          ? `📁 **PROJECT DOCUMENTS & ATTACHMENTS (${allAttachments.length} files):**\n\n`
          : `📁 **TÀI LIỆU & TỆP ĐÍNH KÈM (${allAttachments.length} tệp):**\n\n`;
        allAttachments.forEach((doc, idx) => {
          reply += `${idx + 1}. 📄 **${doc.fileName}** (${formatBytes(doc.fileSize)})\n   • Task: *${doc.taskTitle}*\n\n`;
        });
      }
    }

    // Intent 4: Progress Report
    else if (
      lowerMsg.includes('progress') ||
      lowerMsg.includes('statistic') ||
      lowerMsg.includes('report') ||
      lowerMsg.includes('tiến độ') ||
      lowerMsg.includes('thống kê') ||
      lowerMsg.includes('tổng kết')
    ) {
      const total = tasks.length;
      const completed = doneTasks.length;
      const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
      const habitsDone = habitsSummary.filter(h => h.doneToday).length;

      reply = isEn
        ? `📊 **360° PROGRESS & WELLNESS REPORT:**\n\n` +
          `• **Tasks Completed:** ${completed} / ${total} (**${percent}%**)\n` +
          `• **In Progress:** ${inProgressTasks.length} | **Overdue:** ${overdueTasks.length} 🚨\n` +
          `• **Focus Today:** ${focusMinutesToday} min ⏱️\n` +
          `• **Habits Today:** ${habitsDone} / ${habitsSummary.length} 🔥\n` +
          `• **Attachments:** ${allAttachments.length} files 📎`
        : `📊 **BÁO CÁO TIẾN ĐỘ & SỨC KHỎE TỔNG QUAN:**\n\n` +
          `• **Công việc hoàn thành:** ${completed} / ${total} (**${percent}%**)\n` +
          `• **Đang làm:** ${inProgressTasks.length} | **Quá hạn:** ${overdueTasks.length} 🚨\n` +
          `• **Tập trung hôm nay:** ${focusMinutesToday} phút ⏱️\n` +
          `• **Thói quen hôm nay:** ${habitsDone} / ${habitsSummary.length} 🔥\n` +
          `• **Tệp đính kèm:** ${allAttachments.length} tệp 📎`;
      quickActions = [{ label: '📧 Send Daily Digest', command: 'Send daily digest' }];
    }

    // Intent 5: Search tasks
    else if (/^(find|search|tìm|tra cứu|xem task)/i.test(lowerMsg)) {
      const kw = rawMessage.replace(/^(find|search|tìm|tra cứu|xem task|tìm task)/gi, '').trim().toLowerCase();
      if (kw) {
        const found = tasks.filter(t =>
          t.title.toLowerCase().includes(kw) ||
          (t.description && t.description.toLowerCase().includes(kw))
        );
        if (found.length > 0) {
          reply = isEn
            ? `🔍 Found **${found.length} task(s)** matching *"${kw}"*:\n\n`
            : `🔍 Tìm thấy **${found.length} công việc** khớp *"${kw}"*:\n\n`;
          found.forEach(t => {
            reply += `• **${t.title}** [${t.status}] — Due: ${t.dueDate || 'None'} | ${t.priority}\n`;
          });
          quickActions = found.filter(t => t.status !== 'DONE').slice(0, 2).map(t => ({
            label: `✅ Done: ${t.title.slice(0, 22)}`,
            command: `Complete task ${t.title}`
          }));
        } else {
          reply = isEn
            ? `No tasks matched *"${kw}"* in your workspace.`
            : `Không tìm thấy công việc nào khớp *"${kw}"*.`;
        }
      } else {
        reply = isEn
          ? `What are you searching for? Try *"Search final report"*.`
          : `Bạn muốn tìm gì? Ví dụ: *"Tìm báo cáo"*.`;
      }
    }

    // Intent 6: Projects & Invitations
    else if (/project|member|invite|invitation|dự án|nhóm|lời mời|thành viên/i.test(lowerMsg)) {
      const userProjects = await Project.find({
        $or: [{ owner: userId }, { members: userId }]
      }).populate('owner', 'name email').populate('members', 'name email');

      const userEmail = (req.user.email || '').toLowerCase().trim();
      const pendingInvites = await Project.find({
        invitations: { $elemMatch: { email: userEmail, status: 'PENDING' } }
      }).populate('owner', 'name email');

      reply = isEn ? `👥 **TEAM PROJECTS & INVITATIONS:**\n\n` : `👥 **DỰ ÁN NHÓM & LỜI MỜI:**\n\n`;
      if (pendingInvites.length > 0) {
        reply += `📬 **Pending Invitations (${pendingInvites.length}):**\n`;
        pendingInvites.forEach(p => {
          reply += `• **${p.name}** (by ${p.owner ? p.owner.name : 'Owner'})\n`;
        });
        reply += `\n`;
      }
      if (userProjects.length > 0) {
        reply += `📁 **Active Projects (${userProjects.length}):**\n`;
        userProjects.forEach(p => {
          const isOwner = p.owner && p.owner._id.toString() === userId;
          reply += `• **${p.name}** [${isOwner ? '👑 Owner' : 'Member'}] — ${(p.members || []).length} members\n`;
        });
      } else {
        reply += isEn
          ? `You haven't joined any team projects yet. Click **"+ New Project"** in the sidebar!`
          : `Bạn chưa tham gia dự án nhóm nào. Nhấn **"+ New Project"** ở thanh bên trái để tạo nhé!`;
      }
    }

    // Intent 7: Help / Greeting
    else if (/^(hi|hello|hey|chào|xin chào|help|hướng dẫn|\/help)/i.test(lowerMsg) || lowerMsg.includes('làm được gì')) {
      reply = isEn
        ? `Hello **${userName}**! I am your **Upgraded CloudBoard AI Assistant** 🤖✨.\n\n` +
          `**Try typing \`/\` or speaking via 🎙️:**\n` +
          `• \`/plan\` — Smart AI Daily Planner\n` +
          `• \`/task Study Cloud due tomorrow urgent\` — Create task\n` +
          `• \`/done <task name>\` — Mark task complete\n` +
          `• \`/water 300\`, \`/sleep 7.5\`, \`/exercise 30\`, \`/mood great\` — Log wellness\n` +
          `• \`/habit <name>\` — Check in a daily habit\n` +
          `• \`/focus 25\` — Launch Pomodoro timer\n` +
          `• \`/digest\` — Send your Daily Email Digest`
        : `Xin chào **${userName}**! Tôi là **Trợ lý AI CloudBoard (Phiên bản nâng cấp)** 🤖✨.\n\n` +
          `**Gõ \`/\` hoặc bấm micro 🎙️ để ra lệnh:**\n` +
          `• \`/plan\` — Tự lập kế hoạch học tập & sức khỏe hôm nay\n` +
          `• \`/task Làm báo cáo ngày mai khẩn cấp\` — Tạo công việc mới\n` +
          `• \`/done <tên task>\` — Đánh dấu hoàn thành công việc\n` +
          `• \`/water 300\`, \`/sleep 7.5\`, \`/exercise 30\`, \`/mood great\` — Cập nhật sức khỏe\n` +
          `• \`/habit <tên thói quen>\` — Check-in thói quen hôm nay\n` +
          `• \`/focus 25\` — Khởi động đồng hồ Pomodoro\n` +
          `• \`/digest\` — Gửi Daily Email Digest ngay`;
    }

    // Default fallback
    else {
      reply = isEn
        ? `I received: *"${rawMessage}"*.\n\n` +
          `Workspace snapshot: **${tasks.length} tasks** (**${overdueTasks.length} overdue**, **${todayTasks.length} due today**), **${focusMinutesToday}m focus**, **${habitsSummary.filter(h => h.doneToday).length}/${habitsSummary.length} habits**.\n\n` +
          `💡 Type \`/\` to see all quick AI commands!`
        : `Tôi đã nhận tin nhắn: *"${rawMessage}"*.\n\n` +
          `Tổng quan nhanh: **${tasks.length} việc** (**${overdueTasks.length} quá hạn**, **${todayTasks.length} hôm nay**), **${focusMinutesToday} phút tập trung**, **${habitsSummary.filter(h => h.doneToday).length}/${habitsSummary.length} thói quen**.\n\n` +
          `💡 Gõ \`/\` để xem toàn bộ lệnh điều khiển nhanh nhé!`;
    }

    res.status(200).json({
      reply,
      suggestions,
      documents: matchedDocuments,
      quickActions
    });
  } catch (err) {
    console.error('Chat controller error:', err);
    res.status(500).json({ error: 'Assistant error: ' + err.message });
  }
};

// Upgraded Gemini Cloud LLM with 360° context + multi-turn conversation memory
async function callGeminiAI(userPrompt, history, context) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const systemInstruction = `You are the CloudBoard AI Personal Assistant & Wellness Coach (VKU Cloud Computing project).
Today (Vietnam UTC+7): ${context.today}.
Current user: ${context.userName}.
Reply in ${context.isVi ? 'Vietnamese' : 'English'} concisely using clean Markdown bullets.

User's Live 360° Data:
- Total tasks: ${context.tasksCount} | Completed: ${context.doneTasks.length} | In Progress: ${context.inProgressTasks.length}
- Overdue (${context.overdueTasks.length}): ${JSON.stringify(context.overdueTasks.slice(0, 8).map(o => ({ title: o.task.title, dueDate: o.task.dueDate, daysLate: o.daysLate, priority: o.task.priority })))}
- Due Today (${context.todayTasks.length}): ${JSON.stringify(context.todayTasks.slice(0, 8).map(t => ({ title: t.title, priority: t.priority, status: t.status })))}
- Urgent (${context.urgentTasks.length}): ${JSON.stringify(context.urgentTasks.slice(0, 8).map(t => ({ title: t.title, dueDate: t.dueDate })))}
- Wellness Today: ${JSON.stringify(context.wellness || { waterMl: 0, waterGoalMl: 2000, sleepHours: 0, exerciseMinutes: 0, mood: '' })}
- Focus Minutes Today: ${context.focusMinutesToday} min
- Habits Today: ${JSON.stringify(context.habitsSummary.map(h => ({ title: h.title, doneToday: h.doneToday, streak: h.streak })))}
- Attachments (${context.allAttachments.length}): ${JSON.stringify(context.allAttachments.slice(0, 8).map(a => ({ name: a.fileName, url: a.fileUrl, task: a.taskTitle })))}

Be supportive, actionable, and grounded ONLY in the data above. Do not invent tasks or files that are not listed.`;

  const contents = [];
  if (Array.isArray(history)) {
    history.forEach(item => {
      if (item && item.text) {
        contents.push({
          role: item.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(item.text).slice(0, 800) }]
        });
      }
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: userPrompt }]
  });

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents
        })
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (data.candidates && data.candidates[0] && data.candidates[0].content) {
        return data.candidates[0].content.parts.map(p => p.text).join('\n');
      }
    } catch (_) {
      // try next model
    }
  }
  return null;
}
