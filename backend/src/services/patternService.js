import { ActivityObservation } from '../models/ActivityObservation.js';
import { Automation } from '../models/Automation.js';
import { Device } from '../models/Device.js';
import { Execution } from '../models/Execution.js';
import { PatternRecommendation } from '../models/PatternRecommendation.js';
import { UserSettings } from '../models/UserSettings.js';
import { notifyUser } from './notificationService.js';

const DEV_APPS = new Set(['VS Code', 'IntelliJ IDEA', 'Postman', 'Docker Desktop', 'Chrome', 'Windows Terminal']);

// System shell/host processes that represent OS noise rather than user intent
const DEFAULT_NOISY_APPS = new Set([
  'logonui',
  'dwm',
  'searchhost',
  'startmenuexperiencehost',
  'shellexperiencehost',
  'applicationframehost',
  'taskmgr',
  'lockapp',
  'explorer',
  'svchost',
  'conhost',
  'systemsettings',
  'textinputhost'
]);

const DEFAULT_LEARNING_CONFIG = {
  observationWindowMinutes: 10,
  minSequenceOccurrences: 2,
  minHabitOccurrences: 3,
  lookbackDays: 30,
  ignoredApps: []
};

function round2(n) {
  return Math.round(Math.max(0, Math.min(1, Number(n) || 0)) * 100) / 100;
}

function isNoisyApp(appName, ignoredSet) {
  const lower = String(appName || '').trim().toLowerCase().replace(/\.exe$/i, '');
  if (!lower || lower.length < 2) return true;
  return DEFAULT_NOISY_APPS.has(lower) || ignoredSet.has(lower);
}

function getDateKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function recordActivityObservation({ userId, deviceId = '', eventType, appName = '', category = 'General' }) {
  if (!userId || !eventType) return null;
  const settings = await UserSettings.findOne({ userId }).select('activityTrackingEnabled learningConfig').lean();
  if (settings && settings.activityTrackingEnabled === false) {
    return null;
  }

  const ignoredSet = new Set(
    (settings?.learningConfig?.ignoredApps || []).map((a) => String(a).trim().toLowerCase())
  );
  if (appName && isNoisyApp(appName, ignoredSet)) {
    return null;
  }

  // Collapse rapid consecutive duplicate pings within 3 seconds (focus jitter noise)
  const cleanApp = String(appName || '').trim().slice(0, 120);
  if (cleanApp) {
    const recentDup = await ActivityObservation.findOne({
      userId,
      eventType,
      appName: cleanApp,
      observedAt: { $gte: new Date(Date.now() - 3000) }
    }).select('_id').lean();
    if (recentDup) return null;
  }

  const now = new Date();
  return ActivityObservation.create({
    userId,
    deviceId,
    eventType,
    appName: cleanApp,
    category: String(category || 'General').trim().slice(0, 60),
    hourOfDay: now.getHours(),
    dayOfWeek: now.getDay(),
    observedAt: now
  });
}

function computeExplainableScore({
  occurrences,
  distinctDays,
  totalActiveDays,
  peakHourShare,
  weekdayShare,
  coOccurrenceRatio,
  sequenceOrderRatio,
  actionSteps,
  patternType
}) {
  const frequencyScore = round2(Math.min(1, occurrences / 6));
  const consistencyScore = round2(totalActiveDays > 0 ? Math.min(1, distinctDays / Math.max(2, totalActiveDays)) : 0.4);
  const timeRegularityScore = round2(0.65 * peakHourShare + 0.35 * weekdayShare);
  const coOccurrenceScore = round2(coOccurrenceRatio);
  const sequenceSimilarityScore = round2(sequenceOrderRatio);

  // Usefulness reflects recurring time saved & multi-step orchestration value
  const weeklyFreqEstimate = Math.max(1, occurrences * (7 / Math.max(1, totalActiveDays)));
  const estimatedMinutesSavedPerWeek = Math.round(weeklyFreqEstimate * (1.5 + actionSteps * 1.5));
  const usefulnessScore = round2(Math.min(1, (estimatedMinutesSavedPerWeek / 35) * 0.6 + Math.min(1, actionSteps / 3) * 0.4));

  let confidence;
  if (patternType === 'sequence') {
    confidence = round2(
      0.28 * frequencyScore +
      0.24 * coOccurrenceScore +
      0.22 * sequenceSimilarityScore +
      0.14 * consistencyScore +
      0.12 * usefulnessScore
    );
  } else if (patternType === 'time_habit') {
    confidence = round2(
      0.26 * frequencyScore +
      0.34 * timeRegularityScore +
      0.24 * consistencyScore +
      0.16 * usefulnessScore
    );
  } else {
    confidence = round2(
      0.35 * frequencyScore +
      0.25 * consistencyScore +
      0.20 * timeRegularityScore +
      0.20 * usefulnessScore
    );
  }

  return {
    confidence: Math.max(0.45, Math.min(0.98, confidence)),
    estimatedMinutesSavedPerWeek,
    scoreBreakdown: {
      frequencyScore,
      consistencyScore,
      timeRegularityScore,
      coOccurrenceScore,
      sequenceSimilarityScore,
      usefulnessScore
    }
  };
}

export function buildSuggestionCandidates(
  observations,
  existingAutomations,
  { config = DEFAULT_LEARNING_CONFIG, primaryDeviceId = null, executions = [] } = {}
) {
  const windowMs = Math.max(1, Number(config.observationWindowMinutes || 10)) * 60 * 1000;
  const minSeq = Math.max(2, Number(config.minSequenceOccurrences || 2));
  const minHabit = Math.max(2, Number(config.minHabitOccurrences || 3));
  const ignoredSet = new Set((config.ignoredApps || []).map((a) => String(a).trim().toLowerCase()));

  const candidates = [];
  const existingSignatures = new Set(
    existingAutomations.map((a) => `${a.trigger?.type}:${JSON.stringify(a.trigger?.configuration || {})}`.toLowerCase())
  );

  // Filter out noisy apps
  const appEvents = observations
    .filter((o) => o.appName && !isNoisyApp(o.appName, ignoredSet) && ['app_opened', 'app_focused', 'meeting_detected'].includes(o.eventType))
    .sort((a, b) => {
      const diff = new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime();
      if (diff !== 0) return diff;
      return String(a._id || '').localeCompare(String(b._id || ''));
    });

  const activeDaySet = new Set(appEvents.map((ev) => getDateKey(ev.observedAt)));
  const totalActiveDays = Math.max(1, activeDaySet.size);

  // Per-app counts and timing stats
  const appStats = new Map();
  for (const ev of appEvents) {
    const stat = appStats.get(ev.appName) || {
      count: 0,
      days: new Set(),
      hours: new Map(),
      weekdayCount: 0,
      timestamps: [],
      deviceId: ev.deviceId || primaryDeviceId || null
    };
    stat.count += 1;
    stat.days.add(getDateKey(ev.observedAt));
    stat.hours.set(ev.hourOfDay, (stat.hours.get(ev.hourOfDay) || 0) + 1);
    if (ev.dayOfWeek >= 1 && ev.dayOfWeek <= 5) stat.weekdayCount += 1;
    stat.timestamps.push(new Date(ev.observedAt));
    appStats.set(ev.appName, stat);
  }

  // 1. Co-occurrence & directed sequence similarity within observation window
  const pairStats = new Map(); // ordered "A -> B" or undirected pair
  const recentApps = new Map(); // appName -> { ts, seq }
  const lastPairCounted = new Map();
  let seq = 0;

  for (const ev of appEvents) {
    seq += 1;
    const ts = new Date(ev.observedAt).getTime();
    for (const [name, info] of recentApps.entries()) {
      if (ts - info.ts > windowMs) recentApps.delete(name);
    }

    for (const [prevApp, prevInfo] of recentApps.entries()) {
      if (prevApp === ev.appName) continue;
      const sortedPair = [prevApp, ev.appName].sort().join(' + ');
      const prevPair = lastPairCounted.get(sortedPair);
      if (!prevPair || (prevInfo.seq > prevPair.maxSeq && seq > prevPair.maxSeq)) {
        lastPairCounted.set(sortedPair, { maxSeq: seq });
        const entry = pairStats.get(sortedPair) || {
          orderedCount: new Map(),
          count: 0,
          days: new Set(),
          hours: [],
          weekdayCount: 0,
          timestamps: [],
          deviceId: ev.deviceId || primaryDeviceId || null
        };
        const dirKey = `${prevApp}::${ev.appName}`;
        entry.orderedCount.set(dirKey, (entry.orderedCount.get(dirKey) || 0) + 1);
        entry.count += 1;
        entry.days.add(getDateKey(ev.observedAt));
        entry.hours.push(ev.hourOfDay);
        if (ev.dayOfWeek >= 1 && ev.dayOfWeek <= 5) entry.weekdayCount += 1;
        entry.timestamps.push(new Date(ev.observedAt));
        pairStats.set(sortedPair, entry);
      }
    }

    recentApps.set(ev.appName, { ts, seq });
  }

  for (const [comboKey, info] of pairStats.entries()) {
    if (info.count < minSeq) continue;

    // Pick dominant directed order (primaryApp -> followApp)
    let bestDir = null;
    let bestDirCount = -1;
    for (const [dirKey, cnt] of info.orderedCount.entries()) {
      if (cnt > bestDirCount) {
        bestDirCount = cnt;
        bestDir = dirKey.split('::');
      }
    }
    const [primaryApp, followApp] = bestDir;
    const primaryStat = appStats.get(primaryApp);
    const coOccurrenceRatio = primaryStat?.count ? Math.min(1, info.count / primaryStat.count) : 0.75;
    const sequenceOrderRatio = info.count > 0 ? bestDirCount / info.count : 1;

    // Skip if automation already exists linking primaryApp -> followApp
    const alreadyAutomated = existingAutomations.some(
      (a) =>
        a.trigger?.type === 'application_opened' &&
        String(a.trigger?.configuration?.appName || '').toLowerCase() === primaryApp.toLowerCase() &&
        (a.actions || []).some((act) => String(act.target || '').toLowerCase().includes(followApp.toLowerCase()))
    );
    if (alreadyAutomated) continue;

    const hourFreq = new Map();
    for (const h of info.hours) hourFreq.set(h, (hourFreq.get(h) || 0) + 1);
    const peakHourCount = Math.max(1, ...hourFreq.values());
    const peakHourShare = peakHourCount / info.count;
    const weekdayShare = info.weekdayCount / info.count;

    const { confidence, estimatedMinutesSavedPerWeek, scoreBreakdown } = computeExplainableScore({
      occurrences: info.count,
      distinctDays: info.days.size,
      totalActiveDays,
      peakHourShare,
      weekdayShare,
      coOccurrenceRatio,
      sequenceOrderRatio,
      actionSteps: 2,
      patternType: 'sequence'
    });

    const isDev = DEV_APPS.has(primaryApp) || DEV_APPS.has(followApp);
    const title = isDev
      ? `Development Workspace (${primaryApp} → ${followApp})`
      : `Workflow Bundle (${primaryApp} → ${followApp})`;

    const explanationFactors = [
      `Opened together ${info.count} time(s) within ${config.observationWindowMinutes}m windows across ${info.days.size} day(s).`,
      `${followApp} followed ${primaryApp} in ${Math.round(sequenceOrderRatio * 100)}% of co-occurrences (co-occurrence strength ${Math.round(coOccurrenceRatio * 100)}%).`,
      `Estimated ~${estimatedMinutesSavedPerWeek} min/week saved.`
    ];

    candidates.push({
      signature: `sequence:${comboKey.toLowerCase()}`,
      patternType: 'sequence',
      title,
      description: `You frequently launch ${followApp} right after ${primaryApp}. Automate launching ${followApp} when ${primaryApp} opens.`,
      confidence,
      occurrences: info.count,
      scoreBreakdown,
      explanationFactors,
      estimatedMinutesSavedPerWeek,
      deviceId: info.deviceId,
      lastObservedAt: info.timestamps[info.timestamps.length - 1],
      sampleTimestamps: info.timestamps.slice(-5),
      proposedAutomation: {
        name: title,
        description: `Learned sequence (${info.count} sessions across ${info.days.size} day(s)).`,
        category: isDev ? 'Engineering' : 'Productivity',
        enabled: true,
        deviceId: info.deviceId,
        conditionLogic: 'AND',
        conditions: weekdayShare >= 0.85 && info.count >= 3
          ? [{ field: 'day.isWeekday', operator: 'equals', value: 'true' }]
          : [],
        trigger: { type: 'application_opened', configuration: { appName: primaryApp } },
        actions: [
          { type: 'check_app_running', target: followApp, label: `Check if ${followApp} is already open` },
          { type: 'open_app', target: followApp, label: `Launch ${followApp}` },
          { type: 'show_notification', target: `${title} workspace ready`, label: title }
        ]
      }
    });
  }

  // 2. Time-of-day & weekday habit detection
  const timeBuckets = new Map();
  for (const ev of appEvents) {
    const key = `${ev.appName}@${ev.hourOfDay}`;
    const bucket = timeBuckets.get(key) || {
      appName: ev.appName,
      hourOfDay: ev.hourOfDay,
      count: 0,
      days: new Set(),
      weekdayCount: 0,
      timestamps: [],
      deviceId: ev.deviceId || primaryDeviceId || null
    };
    bucket.count += 1;
    bucket.days.add(getDateKey(ev.observedAt));
    if (ev.dayOfWeek >= 1 && ev.dayOfWeek <= 5) bucket.weekdayCount += 1;
    bucket.timestamps.push(new Date(ev.observedAt));
    timeBuckets.set(key, bucket);
  }

  for (const [key, bucket] of timeBuckets.entries()) {
    if (bucket.count < minHabit) continue;
    const h12 = bucket.hourOfDay % 12 === 0 ? 12 : bucket.hourOfDay % 12;
    const meridiem = bucket.hourOfDay >= 12 ? 'PM' : 'AM';
    const weekdayShare = bucket.weekdayCount / bucket.count;
    const daySuffix = weekdayShare >= 0.8 ? '(Mon-Fri)' : '(Daily)';
    const timeLabel = `${String(h12).padStart(2, '0')}:00 ${meridiem} ${daySuffix}`;
    const sigCheck = `time_based:${JSON.stringify({ time: timeLabel })}`.toLowerCase();
    if (existingSignatures.has(sigCheck)) continue;

    const totalForApp = appStats.get(bucket.appName)?.count || bucket.count;
    const peakHourShare = bucket.count / totalForApp;
    const { confidence, estimatedMinutesSavedPerWeek, scoreBreakdown } = computeExplainableScore({
      occurrences: bucket.count,
      distinctDays: bucket.days.size,
      totalActiveDays,
      peakHourShare,
      weekdayShare,
      coOccurrenceRatio: 0,
      sequenceOrderRatio: 0,
      actionSteps: 2,
      patternType: 'time_habit'
    });

    const explanationFactors = [
      `Used ${bucket.appName} at ${String(h12).padStart(2, '0')}:00 ${meridiem} ${bucket.count} time(s) (${Math.round(peakHourShare * 100)}% of app sessions).`,
      `${Math.round(weekdayShare * 100)}% weekday consistency across ${bucket.days.size} distinct day(s).`
    ];

    candidates.push({
      signature: `time_habit:${key.toLowerCase()}`,
      patternType: 'time_habit',
      title: `Scheduled ${bucket.appName} (${timeLabel})`,
      description: `You regularly open ${bucket.appName} around ${String(h12).padStart(2, '0')}:00 ${meridiem} (${bucket.count} observations). Schedule automatic workspace prep?`,
      confidence,
      occurrences: bucket.count,
      scoreBreakdown,
      explanationFactors,
      estimatedMinutesSavedPerWeek,
      deviceId: bucket.deviceId,
      lastObservedAt: bucket.timestamps[bucket.timestamps.length - 1],
      sampleTimestamps: bucket.timestamps.slice(-5),
      proposedAutomation: {
        name: `Scheduled ${bucket.appName} Launch`,
        description: `Learned recurring schedule around ${timeLabel}.`,
        category: DEV_APPS.has(bucket.appName) ? 'Engineering' : 'Productivity',
        enabled: true,
        deviceId: bucket.deviceId,
        trigger: {
          type: 'time_based',
          configuration: {
            scheduleType: weekdayShare >= 0.8 ? 'weekdays' : 'daily',
            time: timeLabel
          }
        },
        actions: [
          { type: 'open_app', target: bucket.appName, label: `Launch ${bucket.appName}` },
          { type: 'show_notification', target: `Scheduled ${bucket.appName} workspace ready`, label: 'Daily Workspace' }
        ]
      }
    });
  }

  // 3. Frequent single app without an automation
  for (const [appName, stat] of appStats.entries()) {
    if (stat.count < minHabit) continue;
    const hasExisting = existingAutomations.some(
      (a) => a.trigger?.configuration?.appName?.toLowerCase() === appName.toLowerCase()
    );
    if (hasExisting) continue;

    const peakHourShare = Math.max(...stat.hours.values()) / stat.count;
    const weekdayShare = stat.weekdayCount / stat.count;
    const { confidence, estimatedMinutesSavedPerWeek, scoreBreakdown } = computeExplainableScore({
      occurrences: stat.count,
      distinctDays: stat.days.size,
      totalActiveDays,
      peakHourShare,
      weekdayShare,
      coOccurrenceRatio: 0,
      sequenceOrderRatio: 0,
      actionSteps: 1,
      patternType: 'frequent_app'
    });

    candidates.push({
      signature: `frequent_app:${appName.toLowerCase()}`,
      patternType: 'frequent_app',
      title: `Auto-prepare when ${appName} opens`,
      description: `${appName} was detected ${stat.count} times across ${stat.days.size} day(s) with no linked automation.`,
      confidence,
      occurrences: stat.count,
      scoreBreakdown,
      explanationFactors: [
        `Observed ${stat.count} session(s) across ${stat.days.size} day(s).`,
        'No existing TriggerX automation targets this application yet.'
      ],
      estimatedMinutesSavedPerWeek,
      deviceId: stat.deviceId,
      lastObservedAt: stat.timestamps[stat.timestamps.length - 1],
      sampleTimestamps: stat.timestamps.slice(-5),
      proposedAutomation: {
        name: `${appName} Context Workflow`,
        description: `Detected frequent usage of ${appName} (${stat.count} observations).`,
        category: DEV_APPS.has(appName) ? 'Engineering' : 'Productivity',
        enabled: true,
        deviceId: stat.deviceId,
        trigger: { type: 'application_opened', configuration: { appName } },
        actions: [
          { type: 'show_notification', target: `${appName} context active`, label: `${appName} Ready` }
        ]
      }
    });
  }

  // 4. Frequent manual execution habit (manual automation run repeatedly at regular hour -> suggest scheduling)
  const manualRuns = (executions || []).filter((ex) => ex.triggerSource === 'manual' && ex.status === 'success');
  const manualByAuto = new Map();
  for (const run of manualRuns) {
    const idStr = String(run.automationId);
    const list = manualByAuto.get(idStr) || [];
    list.push(run);
    manualByAuto.set(idStr, list);
  }
  for (const [autoId, runs] of manualByAuto.entries()) {
    if (runs.length < minHabit) continue;
    const sourceAuto = existingAutomations.find((a) => String(a._id) === autoId);
    if (!sourceAuto || sourceAuto.trigger?.type !== 'manual') continue;

    const hours = new Map();
    let weekdayCnt = 0;
    for (const r of runs) {
      const d = new Date(r.createdAt || r.startedAt);
      hours.set(d.getHours(), (hours.get(d.getHours()) || 0) + 1);
      if (d.getDay() >= 1 && d.getDay() <= 5) weekdayCnt += 1;
    }
    let bestHour = 9;
    let bestCount = -1;
    for (const [h, c] of hours.entries()) {
      if (c > bestCount) {
        bestCount = c;
        bestHour = h;
      }
    }
    const peakHourShare = bestCount / runs.length;
    if (peakHourShare < 0.5) continue;

    const h12 = bestHour % 12 === 0 ? 12 : bestHour % 12;
    const meridiem = bestHour >= 12 ? 'PM' : 'AM';
    const weekdayShare = weekdayCnt / runs.length;
    const timeLabel = `${String(h12).padStart(2, '0')}:00 ${meridiem} ${weekdayShare >= 0.8 ? '(Mon-Fri)' : '(Daily)'}`;
    const { confidence, estimatedMinutesSavedPerWeek, scoreBreakdown } = computeExplainableScore({
      occurrences: runs.length,
      distinctDays: new Set(runs.map((r) => getDateKey(r.createdAt || r.startedAt))).size,
      totalActiveDays,
      peakHourShare,
      weekdayShare,
      coOccurrenceRatio: 0,
      sequenceOrderRatio: 0,
      actionSteps: (sourceAuto.actions || []).length,
      patternType: 'manual_habit'
    });

    candidates.push({
      signature: `manual_habit:${autoId}`,
      patternType: 'manual_habit',
      title: `Schedule "${sourceAuto.name}" (${timeLabel})`,
      description: `You manually ran "${sourceAuto.name}" ${runs.length} times, mostly around ${String(h12).padStart(2, '0')}:00 ${meridiem}. Convert to a scheduled routine?`,
      confidence,
      occurrences: runs.length,
      scoreBreakdown,
      explanationFactors: [
        `Manual trigger ran ${runs.length} times (${Math.round(peakHourShare * 100)}% near ${String(h12).padStart(2, '0')}:00 ${meridiem}).`,
        'Automating manual runs eliminates repetitive clicks.'
      ],
      estimatedMinutesSavedPerWeek,
      deviceId: sourceAuto.deviceId || primaryDeviceId || null,
      lastObservedAt: new Date(runs[0].createdAt || Date.now()),
      sampleTimestamps: runs.slice(0, 5).map((r) => new Date(r.createdAt || Date.now())),
      proposedAutomation: {
        name: `Scheduled: ${sourceAuto.name}`,
        description: `Promoted from repeated manual runs around ${timeLabel}.`,
        category: sourceAuto.category || 'Productivity',
        enabled: true,
        deviceId: sourceAuto.deviceId || primaryDeviceId || null,
        trigger: { type: 'time_based', configuration: { scheduleType: weekdayShare >= 0.8 ? 'weekdays' : 'daily', time: timeLabel } },
        actions: (sourceAuto.actions || []).map((a) => ({
          type: a.type,
          target: a.target,
          label: a.label,
          requiresConsent: a.requiresConsent,
          consentGranted: a.consentGranted,
          configuration: a.configuration
        }))
      }
    });
  }

  return candidates;
}

export async function analyzeAndGetRecommendations(userId, overrides = {}) {
  const [settings, existingAutomations, devices] = await Promise.all([
    UserSettings.findOne({ userId }).select('activityTrackingEnabled learningConfig').lean(),
    Automation.find({ userId }).lean(),
    Device.find({ userId }).sort({ lastSeenAt: -1 }).lean()
  ]);

  const config = {
    ...DEFAULT_LEARNING_CONFIG,
    ...(settings?.learningConfig || {}),
    ...(overrides.windowMinutes ? { observationWindowMinutes: Number(overrides.windowMinutes) } : {}),
    ...(overrides.minOccurrences ? { minSequenceOccurrences: Number(overrides.minOccurrences) } : {})
  };

  const lookbackStart = new Date(Date.now() - Math.max(1, config.lookbackDays) * 86400_000);
  const [observations, recentExecutions] = await Promise.all([
    ActivityObservation.find({ userId, observedAt: { $gte: lookbackStart } }).sort({ observedAt: -1 }).limit(800).lean(),
    Execution.find({ userId, createdAt: { $gte: lookbackStart } }).sort({ createdAt: -1 }).limit(200).lean()
  ]);

  const primaryDevice = devices.find((d) => d.status === 'online') || devices[0] || null;
  const trackingEnabled = settings?.activityTrackingEnabled !== false;
  const candidates = trackingEnabled
    ? buildSuggestionCandidates(observations, existingAutomations, {
        config,
        primaryDeviceId: primaryDevice?.deviceId || null,
        executions: recentExecutions
      })
    : [];

  for (const candidate of candidates) {
    const alreadyExists = await PatternRecommendation.exists({ userId, signature: candidate.signature });
    const rec = await PatternRecommendation.findOneAndUpdate(
      { userId, signature: candidate.signature },
      {
        $setOnInsert: {
          userId,
          signature: candidate.signature,
          status: 'pending'
        },
        $set: {
          patternType: candidate.patternType,
          title: candidate.title,
          description: candidate.description,
          confidence: candidate.confidence,
          occurrences: candidate.occurrences,
          scoreBreakdown: candidate.scoreBreakdown,
          explanationFactors: candidate.explanationFactors,
          estimatedMinutesSavedPerWeek: candidate.estimatedMinutesSavedPerWeek,
          deviceId: candidate.deviceId,
          lastObservedAt: candidate.lastObservedAt,
          sampleTimestamps: candidate.sampleTimestamps,
          proposedAutomation: candidate.proposedAutomation
        }
      },
      { upsert: true, new: true }
    );
    if (!alreadyExists && rec) {
      await notifyUser({
        userId,
        category: 'recommendation',
        severity: 'info',
        title: `New AI suggestion: ${rec.title}`,
        message: `${rec.description} (${Math.round((rec.confidence || 0) * 100)}% confidence from ${rec.occurrences} observations)`,
        deviceId: rec.deviceId || null,
        actionUrl: '/insights',
        dedupeKey: `rec-new:${candidate.signature}`,
        dedupeWindowMs: 24 * 60 * 60 * 1000
      }).catch(() => {});
    }
  }

  const recommendations = await PatternRecommendation.find({
    userId,
    status: 'pending'
  }).sort({ confidence: -1, occurrences: -1 }).limit(12);

  return {
    trackingEnabled,
    learningConfig: config,
    observationCount: observations.length,
    methodology: 'Explainable weighted scoring over observation frequency, distinct-day consistency, time regularity, co-occurrence conditional probability, sequence order similarity, and weekly time saved.',
    recommendations
  };
}
