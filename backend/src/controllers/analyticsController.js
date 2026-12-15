import { Execution } from '../models/Execution.js';
import { Automation } from '../models/Automation.js';
import { Device } from '../models/Device.js';
import { PatternRecommendation } from '../models/PatternRecommendation.js';

function getDayKey(date) {
  return date.toISOString().slice(0, 10);
}

function classifyFailureReason(errorText = '') {
  const msg = String(errorText || '').toLowerCase();
  if (!msg) return 'Unspecified Error';
  if (msg.includes('offline') || msg.includes('not connected') || msg.includes('targets paired device')) {
    return 'Target Device Offline';
  }
  if (msg.includes('consent')) {
    return 'Sensitive Action Consent Required';
  }
  if (msg.includes('not found') || msg.includes('enoent') || msg.includes('path') || msg.includes('executable')) {
    return 'Application / Path Not Found';
  }
  if (msg.includes('allowlist') || msg.includes('blocked') || msg.includes('denied') || msg.includes('permission')) {
    return 'Security / Permission Blocked';
  }
  if (msg.includes('timeout') || msg.includes('timed out')) {
    return 'Execution Timeout';
  }
  return 'Runtime / Action Error';
}

function resolveDateWindow(req) {
  const rangeParam = String(req.query.range || '7d');
  const fromRaw = req.query.from ? new Date(String(req.query.from)) : null;
  const toRaw = req.query.to ? new Date(String(req.query.to)) : null;

  if (fromRaw && !Number.isNaN(fromRaw.getTime()) && toRaw && !Number.isNaN(toRaw.getTime())) {
    const start = new Date(fromRaw);
    start.setHours(0, 0, 0, 0);
    const end = new Date(toRaw);
    end.setHours(23, 59, 59, 999);
    const orderedStart = start <= end ? start : end;
    const orderedEnd = start <= end ? end : start;
    const rawDays = Math.max(1, Math.min(180, Math.round((orderedEnd.getTime() - orderedStart.getTime()) / 86_400_000) + 1));
    return {
      rangeParam: 'custom',
      days: rawDays,
      since: orderedStart,
      until: orderedEnd
    };
  }

  const days = rangeParam === '90d' ? 90 : rangeParam === '30d' ? 30 : 7;
  const until = new Date();
  until.setHours(23, 59, 59, 999);
  const since = new Date(until.getTime() - (days - 1) * 86_400_000);
  since.setHours(0, 0, 0, 0);
  return { rangeParam, days, since, until };
}

export async function getAnalytics(req, res, next) {
  try {
    const { rangeParam, days, since, until } = resolveDateWindow(req);

    const [executions, automations, devices, pendingRecs] = await Promise.all([
      Execution.find({
        userId: req.user._id,
        createdAt: { $gte: since, $lte: until }
      })
        .select('automationId automationName status durationMs error createdAt')
        .lean(),
      Automation.find({ userId: req.user._id })
        .select('name category enabled paused trigger runCount successRate estimatedMinutesSaved lastRunAt createdAt')
        .sort({ runCount: -1 })
        .lean({ virtuals: true }),
      Device.find({ userId: req.user._id })
        .select('deviceId name status revoked lastSeenAt agentVersion')
        .lean(),
      PatternRecommendation.find({ userId: req.user._id, status: 'pending' })
        .select('title confidence occurrences')
        .sort({ confidence: -1 })
        .limit(5)
        .lean()
    ]);

    const minutesMap = new Map(
      automations.map((a) => [a._id.toString(), typeof a.estimatedMinutesSaved === 'number' ? a.estimatedMinutesSaved : 5])
    );

    const buckets = new Map();
    for (let i = 0; i < days; i += 1) {
      const d = new Date(since.getTime() + i * 24 * 60 * 60 * 1000);
      const key = getDayKey(d);
      const label = days <= 7
        ? d.toLocaleDateString('en-US', { weekday: 'short' })
        : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.set(key, { date: key, day: label, runs: 0, success: 0, failed: 0, cancelled: 0, totalDurationMs: 0 });
    }

    let totalDurationMs = 0;
    let completedCount = 0;
    let minDurationMs = null;
    let maxDurationMs = null;
    let estimatedMinutesSaved = 0;

    const failureReasonCounts = new Map();
    const perAutoStats = new Map();

    for (const exec of executions) {
      const key = getDayKey(new Date(exec.createdAt));
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.runs += 1;
        if (exec.status === 'success') bucket.success += 1;
        else if (exec.status === 'failed') bucket.failed += 1;
        else if (exec.status === 'cancelled') bucket.cancelled += 1;
        if (typeof exec.durationMs === 'number' && exec.durationMs >= 0) {
          bucket.totalDurationMs += exec.durationMs;
        }
      }

      if (typeof exec.durationMs === 'number' && !['pending', 'running'].includes(exec.status)) {
        totalDurationMs += exec.durationMs;
        completedCount += 1;
        minDurationMs = minDurationMs === null ? exec.durationMs : Math.min(minDurationMs, exec.durationMs);
        maxDurationMs = maxDurationMs === null ? exec.durationMs : Math.max(maxDurationMs, exec.durationMs);
      }

      const autKey = exec.automationId?.toString();
      if (autKey) {
        const entry = perAutoStats.get(autKey) || {
          automationId: autKey,
          name: exec.automationName || automations.find((a) => a._id.toString() === autKey)?.name || 'Workflow',
          totalRuns: 0,
          failedRuns: 0,
          successfulRuns: 0,
          lastError: ''
        };
        entry.totalRuns += 1;
        if (exec.status === 'failed') {
          entry.failedRuns += 1;
          if (!entry.lastError && exec.error) entry.lastError = exec.error;
        } else if (exec.status === 'success') {
          entry.successfulRuns += 1;
        }
        perAutoStats.set(autKey, entry);
      }

      if (exec.status === 'failed') {
        const reason = classifyFailureReason(exec.error);
        const existingReason = failureReasonCounts.get(reason) || { reason, count: 0, sampleError: exec.error || '' };
        existingReason.count += 1;
        if (!existingReason.sampleError && exec.error) existingReason.sampleError = exec.error;
        failureReasonCounts.set(reason, existingReason);
      }

      if (exec.status === 'success') {
        estimatedMinutesSaved += minutesMap.get(exec.automationId?.toString()) ?? 5;
      }
    }

    // Group longer windows (> 45 days) into weekly buckets so charts remain readable
    let series = Array.from(buckets.values()).map((b) => ({
      day: b.day,
      date: b.date,
      runs: b.runs,
      success: b.success,
      failed: b.failed,
      avgDurationMs: b.runs > 0 ? Math.round(b.totalDurationMs / b.runs) : 0
    }));

    if (days > 45) {
      const weekly = [];
      for (let i = 0; i < series.length; i += 7) {
        const chunk = series.slice(i, i + 7);
        const runs = chunk.reduce((s, c) => s + c.runs, 0);
        const success = chunk.reduce((s, c) => s + c.success, 0);
        const failed = chunk.reduce((s, c) => s + c.failed, 0);
        weekly.push({
          day: chunk[0]?.day || `W${Math.floor(i / 7) + 1}`,
          date: chunk[0]?.date || '',
          runs,
          success,
          failed,
          avgDurationMs: runs > 0 ? Math.round(chunk.reduce((s, c) => s + c.avgDurationMs * c.runs, 0) / runs) : 0
        });
      }
      series = weekly;
    }

    const totalRunsInRange = executions.length;
    const successfulInRange = executions.filter((e) => e.status === 'success').length;
    const failedInRange = executions.filter((e) => e.status === 'failed').length;
    const averageLatencyMs = completedCount > 0 ? Math.round(totalDurationMs / completedCount) : 0;

    const failingWorkflows = Array.from(perAutoStats.values())
      .filter((item) => item.failedRuns > 0)
      .map((item) => ({
        ...item,
        failureRate: Math.round((item.failedRuns / item.totalRuns) * 100)
      }))
      .sort((a, b) => b.failedRuns - a.failedRuns || b.failureRate - a.failureRate)
      .slice(0, 6);

    const failureReasons = Array.from(failureReasonCounts.values()).sort((a, b) => b.count - a.count);

    // Deterministic, database-grounded AI Ecosystem Insights
    const insights = [];

    for (const fw of failingWorkflows.slice(0, 2)) {
      if (fw.failedRuns >= 2 || fw.failureRate >= 30) {
        const category = classifyFailureReason(fw.lastError);
        const suggestion =
          category === 'Target Device Offline'
            ? 'Ensure the paired Desktop Agent is running or target another online device in Automations.'
            : category === 'Application / Path Not Found'
              ? 'Verify the local executable path under Devices -> Configure App Paths.'
              : category === 'Sensitive Action Consent Required'
                ? 'Open this workflow and approve sensitive action consent before running.'
                : 'Open Execution Activity or ask the AI Assistant to inspect the failing step.';
        insights.push({
          id: `failing-${fw.automationId}`,
          type: 'failing_workflow',
          severity: 'error',
          title: `Frequent failures in "${fw.name}"`,
          explanation: `${fw.failedRuns} of ${fw.totalRuns} execution(s) (${fw.failureRate}%) failed in this period${
            fw.lastError ? `: "${fw.lastError.slice(0, 120)}"` : '.'
          }`,
          suggestion,
          actionLabel: 'Inspect Failures',
          actionPath: '/activity'
        });
      }
    }

    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    const underused = automations.filter((a) => {
      if (!a.enabled || a.paused) return false;
      const createdTime = a.createdAt ? new Date(a.createdAt).getTime() : Date.now();
      return (a.runCount || 0) === 0 && createdTime <= sevenDaysAgo;
    });
    if (underused.length > 0) {
      const sampleNames = underused.slice(0, 2).map((a) => `"${a.name}"`).join(', ');
      insights.push({
        id: 'underused-automations',
        type: 'underused_automation',
        severity: 'warning',
        title: `${underused.length} active automation${underused.length > 1 ? 's' : ''} with zero recorded runs`,
        explanation: `${sampleNames}${underused.length > 2 ? ` and ${underused.length - 2} more` : ''} have been enabled for over 7 days with 0 executions in the database.`,
        suggestion: 'Test triggers manually, verify condition filters, or pause unused rules to keep your workspace focused.',
        actionLabel: 'Review Automations',
        actionPath: '/automations'
      });
    }

    if (successfulInRange > 0 && estimatedMinutesSaved > 0) {
      const topSaved = automations
        .filter((a) => (perAutoStats.get(a._id.toString())?.successfulRuns || 0) > 0)
        .map((a) => {
          const runs = perAutoStats.get(a._id.toString())?.successfulRuns || 0;
          const minsPerRun = typeof a.estimatedMinutesSaved === 'number' ? a.estimatedMinutesSaved : 5;
          return { name: a.name, minsSaved: runs * minsPerRun, runs };
        })
        .sort((a, b) => b.minsSaved - a.minsSaved)[0];

      if (topSaved) {
        insights.push({
          id: 'top-time-saver',
          type: 'time_savings',
          severity: 'success',
          title: `Top verified time saver: "${topSaved.name}"`,
          explanation: `${topSaved.runs} successful execution(s) contributed ~${topSaved.minsSaved} minutes saved (${successfulInRange} total successful runs across the workspace).`,
          suggestion: 'Keep high-value workflows running smoothly by monitoring latency and step success rates.',
          actionLabel: 'Open Assistant',
          actionPath: '/assistant'
        });
      }
    }

    const offlineOrRevoked = devices.filter((d) => d.status !== 'online' || d.revoked);
    if (devices.length > 0 && offlineOrRevoked.length === devices.length) {
      insights.push({
        id: 'all-devices-offline',
        type: 'device_health',
        severity: 'warning',
        title: 'All paired desktop agents are offline',
        explanation: `${devices.length} registered device(s) are currently disconnected, so OS-level triggers and desktop actions cannot execute.`,
        suggestion: 'Start the Windows Desktop Agent (`npm run agent:start`) or rotate credentials on the Devices page.',
        actionLabel: 'Check Devices',
        actionPath: '/devices'
      });
    }

    if (pendingRecs.length > 0) {
      insights.push({
        id: 'pending-recommendations',
        type: 'behavioral_recommendation',
        severity: 'info',
        title: `${pendingRecs.length} learned workflow recommendation${pendingRecs.length > 1 ? 's' : ''} ready`,
        explanation: `Top pattern "${pendingRecs[0].title}" reached ${Math.round((pendingRecs[0].confidence || 0) * 100)}% confidence across ${pendingRecs[0].occurrences} observation(s).`,
        suggestion: 'Review the score breakdown below and approve or customize patterns that fit your daily routine.',
        actionLabel: 'Review Patterns',
        actionPath: '/insights'
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        range: rangeParam,
        dateRange: {
          from: since.toISOString().slice(0, 10),
          to: until.toISOString().slice(0, 10),
          days
        },
        summary: {
          totalRuns: totalRunsInRange,
          successfulRuns: successfulInRange,
          failedRuns: failedInRange,
          successRate: totalRunsInRange > 0 ? Math.round((successfulInRange / totalRunsInRange) * 1000) / 10 : 0,
          averageLatencyMs,
          minLatencyMs: minDurationMs ?? 0,
          maxLatencyMs: maxDurationMs ?? 0,
          estimatedMinutesSaved,
          estimatedHoursSaved: Math.round((estimatedMinutesSaved / 60) * 10) / 10,
          timeSavedFormula: 'Sum of per-automation estimatedMinutesSaved (default 5 min) across successful executions'
        },
        series,
        leaderboard: automations.slice(0, 10),
        failureBreakdown: {
          byReason: failureReasons,
          byAutomation: failingWorkflows
        },
        insights
      }
    });
  } catch (error) {
    return next(error);
  }
}
