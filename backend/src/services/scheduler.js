import cron from 'node-cron';
import { Automation } from '../models/Automation.js';
import { UserSettings } from '../models/UserSettings.js';
import { resolveTargetDevicesForTrigger, startExecution } from './executionEngine.js';

const scheduledJobs = new Map(); // id -> { signature, task }
const oneTimeTimers = new Map(); // id -> { signature, timer }
let refreshTask = null;
let syncPromise = null;

const DAY_NAMES = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6
};

function parseDayList(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized || normalized === 'daily' || normalized === 'every day') return '*';
  if (normalized === 'weekdays' || normalized === 'weekday') return '1-5';
  if (normalized === 'weekends' || normalized === 'weekend') return '0,6';

  const days = new Set();
  for (const part of normalized.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^[0-6]$/.test(trimmed)) {
      days.add(Number(trimmed));
      continue;
    }
    const [startName, endName] = trimmed.split(/\s*-\s*/);
    const start = DAY_NAMES[startName];
    const end = endName ? DAY_NAMES[endName] : start;
    if (start === undefined || end === undefined) throw new Error('Schedule contains an unknown weekday.');
    if (start <= end) {
      for (let day = start; day <= end; day += 1) days.add(day);
    } else {
      for (let day = start; day <= 6; day += 1) days.add(day);
      for (let day = 0; day <= end; day += 1) days.add(day);
    }
  }
  if (!days.size) throw new Error('Schedule must include at least one weekday.');
  return [...days].sort((a, b) => a - b).join(',');
}

export function parseSchedule(value) {
  const text = String(value || '').trim().replace(/^cron\s+/i, '');
  if (cron.validate(text) && text.split(/\s+/).length === 5) return text;

  const twelveHour = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s*\(([^)]+)\))?$/i);
  const twentyFourHour = text.match(/^(\d{1,2}):(\d{2})(?:\s*\(([^)]+)\))?$/);
  const match = twelveHour || twentyFourHour;
  if (!match) {
    throw new Error('Use a five-field cron expression or a time such as "09:00 AM (Mon-Fri)".');
  }

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59 || hour > (twelveHour ? 12 : 23) || hour < 0 || (twelveHour && hour < 1)) {
    throw new Error('Schedule time is outside the valid range.');
  }
  if (twelveHour) {
    const meridiem = match[3].toUpperCase();
    hour = (hour % 12) + (meridiem === 'PM' ? 12 : 0);
  }

  const days = parseDayList(twelveHour ? match[4] || '' : match[3] || '');
  const expression = `${minute} ${hour} * * ${days}`;
  if (!cron.validate(expression)) throw new Error('Schedule expression is invalid.');
  return expression;
}

export function normalizeTimezone(value) {
  const timezone = String(value || 'Asia/Kolkata').trim().split(/\s+\(/, 1)[0];
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone;
  } catch {
    throw new Error('User timezone is not a valid IANA timezone.');
  }
}

export function resolveScheduleDefinition(configuration = {}, fallbackTimezone = 'Asia/Kolkata') {
  const cfg = configuration || {};
  const scheduleType = String(cfg.scheduleType || '').toLowerCase();
  const timezone = normalizeTimezone(cfg.timezone || fallbackTimezone);
  const scheduleEnabled = cfg.scheduleEnabled !== false;

  if (cfg.startDate && Number.isNaN(new Date(cfg.startDate).getTime())) {
    throw new Error('Schedule startDate must be a valid ISO date.');
  }
  if (cfg.endDate && Number.isNaN(new Date(cfg.endDate).getTime())) {
    throw new Error('Schedule endDate must be a valid ISO date.');
  }
  if (cfg.startDate && cfg.endDate && new Date(cfg.endDate).getTime() < new Date(cfg.startDate).getTime()) {
    throw new Error('Schedule endDate must be on or after startDate.');
  }

  if (scheduleType === 'once' || (!cfg.time && cfg.runAt)) {
    const runAtDate = new Date(cfg.runAt || cfg.time);
    if (Number.isNaN(runAtDate.getTime())) {
      throw new Error('One-time schedules require a valid runAt date/time.');
    }
    return {
      mode: 'once',
      runAt: runAtDate,
      timezone,
      startDate: cfg.startDate ? new Date(cfg.startDate) : null,
      endDate: cfg.endDate ? new Date(cfg.endDate) : null,
      scheduleEnabled
    };
  }

  let timeInput = String(cfg.cron || cfg.time || '').trim();
  if (scheduleType === 'weekdays' && /^\d{1,2}:\d{2}(\s*(AM|PM))?$/i.test(timeInput)) {
    timeInput = `${timeInput} (Mon-Fri)`;
  } else if (scheduleType === 'weekly' && Array.isArray(cfg.weekdays) && cfg.weekdays.length > 0 && /^\d{1,2}:\d{2}(\s*(AM|PM))?$/i.test(timeInput)) {
    timeInput = `${timeInput} (${cfg.weekdays.join(',')})`;
  } else if (scheduleType === 'daily' && /^\d{1,2}:\d{2}(\s*(AM|PM))?$/i.test(timeInput)) {
    timeInput = `${timeInput} (Daily)`;
  }

  const expression = parseSchedule(timeInput);
  return {
    mode: 'cron',
    expression,
    timezone,
    startDate: cfg.startDate ? new Date(cfg.startDate) : null,
    endDate: cfg.endDate ? new Date(cfg.endDate) : null,
    scheduleEnabled
  };
}

function isWithinDateWindow(def, date = new Date()) {
  const nowMs = date.getTime();
  if (def.startDate && nowMs < def.startDate.getTime()) return false;
  if (def.endDate && nowMs > def.endDate.getTime()) return false;
  return true;
}

function formatTimezoneTime(date, timezone) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZoneName: 'short'
  }).format(date);
}

function getLocalMinuteKey(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

async function executeScheduledAutomation(automationId, timezone, { oneTime = false } = {}) {
  const firedAt = new Date();
  console.log(`[Scheduler] Job triggered automation=${automationId} oneTime=${oneTime} time=${formatTimezoneTime(firedAt, timezone)} timezone=${timezone}`);
  try {
    const automation = await Automation.findOne({
      _id: automationId,
      enabled: true,
      paused: { $ne: true },
      'trigger.type': 'time_based'
    }).select('+userId');
    if (!automation) {
      console.log(`[Scheduler] Skipping automation=${automationId}: automation is disabled, paused, missing, or no longer time-based.`);
      return;
    }
    if (!automation.userId) {
      console.error(`[Scheduler] Skipping automation=${automationId}: owner is missing.`);
      return;
    }

    if (automation.trigger.configuration?.scheduleEnabled === false) return;
    if (oneTime && automation.scheduleState?.completedOnce) return;

    const def = resolveScheduleDefinition(automation.trigger.configuration, timezone);
    if (!isWithinDateWindow(def, firedAt)) {
      console.log(`[Scheduler] Skipping automation=${automationId}: outside configured startDate/endDate window.`);
      return;
    }

    const minuteKey = getLocalMinuteKey(firedAt, timezone);
    const targetDevices = await resolveTargetDevicesForTrigger({
      userId: automation.userId,
      automation
    });
    const baseDedupeKey = oneTime
      ? `schedule-once:${automation._id}`
      : `schedule:${automation._id}:${minuteKey}`;

    let result = null;
    let lastDedupeKey = baseDedupeKey;
    for (const targetDeviceId of targetDevices) {
      const dedupeKey = targetDevices.length > 1 && targetDeviceId
        ? `${baseDedupeKey}:${targetDeviceId}`
        : baseDedupeKey;
      lastDedupeKey = dedupeKey;
      result = await startExecution({
        automation,
        userId: automation.userId,
        deviceId: targetDeviceId,
        triggerSource: oneTime ? 'scheduled (one-time)' : 'scheduled',
        triggerContext: {
          scheduledAt: firedAt.toISOString(),
          timezone,
          oneTime
        },
        dedupeKey
      });
    }

    await Automation.updateOne(
      { _id: automation._id },
      {
        $set: {
          'scheduleState.lastFiredAt': firedAt,
          'scheduleState.lastMinuteKey': minuteKey,
          ...(oneTime ? { 'scheduleState.completedOnce': true } : {})
        }
      }
    ).catch(() => {});

    if (result?.duplicate) {
      console.log(`[Scheduler] Duplicate prevented automation=${automationId} key=${lastDedupeKey}`);
    } else if (result?.execution) {
      console.log(`[Scheduler] Success queued scheduled execution automation=${automationId} execution=${result.execution._id}`);
    }
  } catch (error) {
    if (error.code !== 'EXECUTION_IN_PROGRESS' && error.code !== 'AUTOMATIONS_PAUSED') {
      console.error(`[Scheduler] Failure automation=${automationId}: ${error.message}`);
    } else {
      console.warn(`[Scheduler] Skipped automation=${automationId}: ${error.message}`);
    }
  }
}

async function syncAutomationSchedulesLocked() {
  const [automations, totalTimeAutomations] = await Promise.all([
    Automation.find({
      enabled: true,
      paused: { $ne: true },
      'trigger.type': 'time_based'
    }).select('+userId'),
    Automation.countDocuments({ 'trigger.type': 'time_based' })
  ]);
  console.log(`[Scheduler] Sync enabled=${automations.length} timeBasedTotal=${totalTimeAutomations}`);

  const userIds = [...new Set(automations.map((automation) => automation.userId?.toString()).filter(Boolean))];
  const settings = userIds.length
    ? await UserSettings.find({ userId: { $in: userIds } }).select('+userId timezone').lean()
    : [];
  const timezoneByUserId = new Map(settings.map((item) => [item.userId.toString(), item.timezone]));
  const desiredCron = new Map();
  const desiredOnce = new Map();
  const nowMs = Date.now();

  for (const automation of automations) {
    const userId = automation.userId?.toString();
    if (!userId) continue;

    try {
      const def = resolveScheduleDefinition(automation.trigger.configuration, timezoneByUserId.get(userId));
      if (!def.scheduleEnabled) continue;

      const id = automation._id.toString();
      if (def.mode === 'once') {
        if (automation.scheduleState?.completedOnce) continue;
        const targetMs = def.runAt.getTime();
        const catchUpWindowMs = 24 * 60 * 60 * 1000;
        if (targetMs < nowMs - catchUpWindowMs) continue;
        if (targetMs <= nowMs) {
          void executeScheduledAutomation(id, def.timezone, { oneTime: true });
          continue;
        }
        const delayMs = targetMs - nowMs;
        if (delayMs <= 6 * 60 * 60 * 1000) {
          desiredOnce.set(id, {
            signature: `${def.runAt.toISOString()}|${def.timezone}`,
            delayMs,
            timezone: def.timezone,
            runAt: def.runAt
          });
        }
        continue;
      }

      if (def.endDate && nowMs > def.endDate.getTime()) continue;

      const signature = `${def.expression}|${def.timezone}|${def.startDate?.toISOString() || ''}|${def.endDate?.toISOString() || ''}`;
      desiredCron.set(id, { expression: def.expression, timezone: def.timezone, signature });
    } catch (error) {
      console.error(`[Scheduler] Skipping invalid schedule for automation ${automation._id}: ${error.message}`);
    }
  }

  for (const [id, job] of scheduledJobs) {
    if (!desiredCron.has(id) || desiredCron.get(id).signature !== job.signature) {
      job.task.stop();
      scheduledJobs.delete(id);
      console.log(`[Scheduler] Removed job automation=${id}`);
    }
  }

  for (const [id, timerEntry] of oneTimeTimers) {
    if (!desiredOnce.has(id) || desiredOnce.get(id).signature !== timerEntry.signature) {
      clearTimeout(timerEntry.timer);
      oneTimeTimers.delete(id);
    }
  }

  for (const [id, schedule] of desiredCron) {
    if (scheduledJobs.has(id)) continue;
    const task = cron.schedule(
      schedule.expression,
      () => {
        executeScheduledAutomation(id, schedule.timezone, { oneTime: false }).catch((error) => {
          console.error(`[Scheduler] Failure automation=${id}: ${error.message}`);
        });
      },
      { timezone: schedule.timezone }
    );
    scheduledJobs.set(id, { ...schedule, task });
    let nextRun = null;
    try {
      nextRun = task.getNextRun();
    } catch {
      // Optional depending on node-cron version
    }
    if (nextRun) {
      await Automation.updateOne({ _id: id }, { $set: { 'scheduleState.nextRunAt': nextRun } }).catch(() => {});
    }
    console.log(
      `[Scheduler] Registered automation=${id} cron="${schedule.expression}" timezone=${schedule.timezone}` +
      (nextRun ? ` next=${formatTimezoneTime(nextRun, schedule.timezone)}` : '')
    );
  }

  for (const [id, once] of desiredOnce) {
    if (oneTimeTimers.has(id)) continue;
    await Automation.updateOne({ _id: id }, { $set: { 'scheduleState.nextRunAt': once.runAt } }).catch(() => {});
    const timer = setTimeout(() => {
      oneTimeTimers.delete(id);
      executeScheduledAutomation(id, once.timezone, { oneTime: true }).catch((error) => {
        console.error(`[Scheduler] One-time schedule failure automation=${id}: ${error.message}`);
      });
    }, once.delayMs);
    oneTimeTimers.set(id, { signature: once.signature, timer });
    console.log(`[Scheduler] Registered one-time automation=${id} runAt=${once.runAt.toISOString()} in ${once.delayMs}ms`);
  }

  console.log(`[Scheduler] Sync complete registered=${scheduledJobs.size} oneTime=${oneTimeTimers.size}`);
}

export async function syncAutomationSchedules() {
  if (syncPromise) return syncPromise;
  syncPromise = syncAutomationSchedulesLocked().finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}

export async function checkApproachingCalendarEvents() {
  const now = Date.now();
  const calendarAutomations = await Automation.find({
    enabled: true,
    paused: { $ne: true },
    'trigger.type': 'calendar_approaching'
  }).select('+userId');

  if (!calendarAutomations.length) return;

  const userIds = [...new Set(calendarAutomations.map((a) => a.userId?.toString()).filter(Boolean))];
  const settingsList = await UserSettings.find({ userId: { $in: userIds } })
    .select('+userId calendarEvents globalPaused permissions')
    .lean();
  const settingsByUser = new Map(settingsList.map((s) => [s.userId.toString(), s]));

  for (const automation of calendarAutomations) {
    const uid = automation.userId?.toString();
    const userSettings = settingsByUser.get(uid);
    if (!userSettings || userSettings.globalPaused || userSettings.permissions?.calendar === false) {
      continue;
    }

    const minutesBefore = Math.max(1, Math.min(120, Number(automation.trigger.configuration?.minutesBefore) || 5));
    const tagFilter = String(automation.trigger.configuration?.tag || '').trim().toLowerCase();
    const windowEnd = now + minutesBefore * 60 * 1000;

    for (const ev of userSettings.calendarEvents || []) {
      const startMs = new Date(ev.startTime).getTime();
      if (Number.isNaN(startMs) || startMs < now - 60_000 || startMs > windowEnd) continue;

      if (tagFilter) {
        const tags = Array.isArray(ev.tags) ? ev.tags.map((t) => String(t).toLowerCase()) : [];
        const matchesTag = tags.includes(tagFilter) || String(ev.title || '').toLowerCase().includes(tagFilter);
        if (!matchesTag) continue;
      }

      try {
        const targetDevices = await resolveTargetDevicesForTrigger({
          userId: automation.userId,
          automation
        });
        for (const targetDeviceId of targetDevices) {
          const baseKey = `calendar:${automation._id}:${ev.id}`;
          await startExecution({
            automation,
            userId: automation.userId,
            deviceId: targetDeviceId,
            triggerSource: `calendar_approaching (${ev.title})`,
            triggerContext: {
              eventId: ev.id,
              title: ev.title,
              startTime: ev.startTime,
              meetingUrl: ev.meetingUrl,
              notesUrl: ev.notesUrl,
              tags: ev.tags
            },
            dedupeKey: targetDevices.length > 1 && targetDeviceId ? `${baseKey}:${targetDeviceId}` : baseKey
          });
        }
      } catch (error) {
        if (!['EXECUTION_IN_PROGRESS', 'AUTOMATIONS_PAUSED', 'COOLDOWN_ACTIVE'].includes(error.code)) {
          console.error(`[Scheduler] Calendar execution error for ${automation._id}: ${error.message}`);
        }
      }
    }
  }
}

export async function startScheduler() {
  if (refreshTask) {
    console.log('[Scheduler] Already initialized; keeping existing scheduler instance.');
    return;
  }
  console.log('[Scheduler] Initializing scheduler timezone default=Asia/Kolkata');
  await syncAutomationSchedules();
  await checkApproachingCalendarEvents().catch(() => {});
  refreshTask = cron.schedule('* * * * *', () => {
    syncAutomationSchedules().catch((error) => {
      console.error(`[Scheduler] Schedule refresh failed: ${error.message}`);
    });
    checkApproachingCalendarEvents().catch((error) => {
      console.error(`[Scheduler] Calendar trigger check failed: ${error.message}`);
    });
  }, { timezone: 'Asia/Kolkata' });
  refreshTask.on?.('start', () => {
    console.log('[Scheduler] Schedule refresh job initialized cron="* * * * *" timezone=Asia/Kolkata');
  });
}

export function stopScheduler() {
  refreshTask?.stop();
  refreshTask = null;
  for (const job of scheduledJobs.values()) job.task.stop();
  scheduledJobs.clear();
  for (const entry of oneTimeTimers.values()) clearTimeout(entry.timer);
  oneTimeTimers.clear();
}
