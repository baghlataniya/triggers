import fs from 'node:fs';
import { Automation, ALLOWED_CATEGORIES, normalizeActionType, normalizeTriggerType } from '../models/Automation.js';
import { Device } from '../models/Device.js';
import { Execution } from '../models/Execution.js';
import { UserSettings } from '../models/UserSettings.js';
import {
  flattenActionTree,
  normalizeActionTree,
  validateActionTreeTargets
} from '../utils/security.js';
import { resolveScheduleDefinition } from './scheduler.js';

const APP_ALIASES = [
  { match: /\b(intellij|idea|java\s+ide)\b/i, name: 'IntelliJ IDEA' },
  { match: /\b(vs\s*code|vscode|visual\s+studio\s+code)\b/i, name: 'VS Code' },
  { match: /\b(docker(\s+desktop)?)\b/i, name: 'Docker Desktop' },
  { match: /\b(postman)\b/i, name: 'Postman' },
  { match: /\b(chrome|google\s+chrome)\b/i, name: 'Chrome' },
  { match: /\b(edge|microsoft\s+edge)\b/i, name: 'Edge' },
  { match: /\b(slack)\b/i, name: 'Slack' },
  { match: /\b(zoom)\b/i, name: 'Zoom' },
  { match: /\b(teams|microsoft\s+teams)\b/i, name: 'Microsoft Teams' },
  { match: /\b(google\s+meet|meet)\b/i, name: 'Google Meet' },
  { match: /\b(notepad|notepad\+\+)\b/i, name: 'Notepad' },
  { match: /\b(windows\s+terminal|terminal|wt)\b/i, name: 'Windows Terminal' }
];

const FILE_EXT_PATTERN = /\.(pdf|docx?|xlsx?|pptx?|txt|md|json|yaml|yml|csv|log|bat|ps1|exe|java|py|ts|js)$/i;

export function getAiProviderStatus() {
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  return {
    externalLlmConfigured: hasOpenAi || hasGemini,
    activeMode: hasOpenAi ? 'openai' : hasGemini ? 'gemini' : 'deterministic-nlp',
    limitationNote: hasOpenAi || hasGemini
      ? null
      : 'No external LLM API key (OPENAI_API_KEY or GEMINI_API_KEY) is configured on the server; using TriggerX’s deterministic schema-validated compiler.'
  };
}

function normalizeCatalogToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\.exe$/i, '')
    .replace(/\b\d+(?:\.\d+){1,4}\b/g, ' ')
    .replace(/\b(?:x64|x86|64-?bit|32-?bit|en-?us)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAppCatalogFromContext(devices = [], mergedAppPaths = {}) {
  const byId = new Map();
  const byDisplayOrPath = new Map();

  const registerEntry = (entry) => {
    const dispKey = entry.displayName.toLowerCase();
    const pathKey = entry.executablePath ? entry.executablePath.toLowerCase() : '';
    const existing = byDisplayOrPath.get(dispKey) || (pathKey ? byDisplayOrPath.get(pathKey) : null) || byId.get(entry.id);
    if (existing) {
      for (const a of entry.aliases || []) {
        if (a && !existing.aliases.includes(a)) existing.aliases.push(a);
      }
      if (!existing.executablePath && entry.executablePath) existing.executablePath = entry.executablePath;
      if (!existing.executableName && entry.executableName) existing.executableName = entry.executableName;
      return;
    }
    byId.set(entry.id, entry);
    byDisplayOrPath.set(dispKey, entry);
    if (pathKey) byDisplayOrPath.set(pathKey, entry);
  };

  for (const dev of devices) {
    for (const item of dev?.discoveredAppsCatalog || []) {
      if (!item?.displayName) continue;
      const key = String(item.id || normalizeCatalogToken(item.executableName || item.displayName)).toLowerCase().replace(/\s+/g, '-');
      registerEntry({
        id: key,
        displayName: item.displayName,
        executableName: String(item.executableName || '').toLowerCase(),
        executablePath: String(item.executablePath || ''),
        aliases: Array.isArray(item.aliases) ? item.aliases.map((a) => String(a).toLowerCase()) : [],
        category: item.category || 'General',
        source: item.source || 'auto-discovered',
        isBrowser: Boolean(item.isBrowser),
        isRunning: Boolean(item.isRunning),
        pid: item.pid ?? null,
        windowTitle: String(item.windowTitle || ''),
        deviceId: dev.deviceId
      });
    }
  }

  // Merge user-configured or flat discovered appPaths without duplicating catalog items
  for (const [rawKey, rawVal] of Object.entries(mergedAppPaths || {})) {
    const cleanKey = String(rawKey || '').trim();
    const cleanVal = String(rawVal || '').trim();
    if (!cleanKey || !cleanVal || isValidHttpUrl(cleanVal)) continue;
    if (!/\.(exe|cmd|bat)$/i.test(cleanVal) && !cleanVal.includes('\\') && !cleanVal.includes('/')) continue;

    const exeBase = cleanVal.split(/[\\/]/).pop()?.replace(/\.exe$/i, '').toLowerCase() || normalizeCatalogToken(cleanKey);
    const key = (exeBase || normalizeCatalogToken(cleanKey)).replace(/\s+/g, '-');
    registerEntry({
      id: key,
      displayName: cleanKey,
      executableName: exeBase,
      executablePath: cleanVal,
      aliases: [...new Set([cleanKey.toLowerCase(), normalizeCatalogToken(cleanKey), exeBase].filter(Boolean))],
      category: 'General',
      source: 'user-configured',
      isBrowser: ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi'].includes(exeBase),
      isRunning: false,
      pid: null,
      windowTitle: '',
      deviceId: null
    });
  }

  return [...byId.values()];
}

async function loadUserAiContext(userId) {
  const [devices, settings, automations, recentExecutions] = await Promise.all([
    Device.find({ userId }).sort({ lastSeenAt: -1 }).lean(),
    UserSettings.findOne({ userId }).lean(),
    Automation.find({ userId }).sort({ updatedAt: -1 }).lean(),
    Execution.find({ userId }).sort({ createdAt: -1 }).limit(15).lean()
  ]);

  const primaryDevice = devices.find((d) => d.status === 'online') || devices[0] || null;
  const deviceAppPaths = primaryDevice?.appPaths instanceof Map
    ? Object.fromEntries(primaryDevice.appPaths)
    : (primaryDevice?.appPaths || {});
  const settingsAppPaths = settings?.appPaths instanceof Map
    ? Object.fromEntries(settings.appPaths)
    : (settings?.appPaths || {});
  const mergedAppPaths = { ...deviceAppPaths, ...settingsAppPaths };
  const appCatalog = buildAppCatalogFromContext(devices, mergedAppPaths);
  const recentFailures = recentExecutions.filter((ex) => ex.status === 'failed');

  return {
    devices,
    primaryDevice,
    mergedAppPaths,
    appCatalog,
    settings,
    automations,
    recentExecutions,
    recentFailures
  };
}

function resolveCatalogMatchesInText(text, appCatalog = [], { excludeNames = [] } = {}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { matches: [], ambiguous: false, candidates: [] };

  const excludedLower = new Set((excludeNames || []).map((n) => String(n).toLowerCase()));
  const matchedEntries = [];

  for (const entry of appCatalog || []) {
    if (!entry?.displayName) continue;
    if (excludedLower.has(entry.displayName.toLowerCase())) continue;

    // Require executablePath or running status for dynamic catalog matches so uninstalled entries never look installed
    const isAvailable = Boolean(entry.executablePath || entry.isRunning || entry.source === 'user-configured');
    if (!isAvailable) continue;

    const terms = [entry.displayName, entry.executableName, ...(entry.aliases || [])]
      .map((t) => String(t || '').trim())
      .filter((t) => t.length >= 2 && !['app', 'exe', 'tool', 'help', 'client', 'setup'].includes(t.toLowerCase()))
      .sort((a, b) => b.length - a.length);

    let bestScore = 0;
    for (const term of terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(cleanText)) {
        const isExactName = term.toLowerCase() === entry.displayName.toLowerCase() || term.toLowerCase() === entry.executableName;
        const score = (isExactName ? 1000 : 100) + term.length;
        if (score > bestScore) bestScore = score;
      }
    }

    if (bestScore > 0) {
      matchedEntries.push({ entry, score: bestScore });
    }
  }

  matchedEntries.sort((a, b) => b.score - a.score);
  const dedupedMatches = [];
  const seenNames = new Set();
  for (const m of matchedEntries) {
    const k = m.entry.displayName.toLowerCase();
    if (!seenNames.has(k)) {
      seenNames.add(k);
      dedupedMatches.push(m);
    }
  }

  // Deduplicate overlapping lower-scored aliases when a high-confidence exact match exists
  const exactMatches = dedupedMatches.filter((m) => m.score >= 1000);
  if (exactMatches.length > 0) {
    return {
      matches: exactMatches.map((m) => m.entry),
      ambiguous: false,
      candidates: []
    };
  }

  // Check for true ambiguity on partial aliases (e.g. "Adobe" matching multiple Adobe apps with no exact match)
  if (dedupedMatches.length > 1 && dedupedMatches[0].score === dedupedMatches[1].score) {
    const topScore = dedupedMatches[0].score;
    const tied = dedupedMatches.filter((m) => m.score === topScore).map((m) => m.entry);
    if (tied.length > 1) {
      return {
        matches: [],
        ambiguous: true,
        candidates: tied.map((e) => e.displayName)
      };
    }
  }

  return {
    matches: dedupedMatches.map((m) => m.entry),
    ambiguous: false,
    candidates: []
  };
}

function detectAppsInText(text, appCatalog = []) {
  if (Array.isArray(appCatalog) && appCatalog.length > 0) {
    const dyn = resolveCatalogMatchesInText(text, appCatalog);
    if (dyn.matches.length > 0) {
      return dyn.matches.map((m) => m.displayName);
    }
  }
  const found = [];
  for (const entry of APP_ALIASES) {
    if (entry.match.test(text) && !found.includes(entry.name)) {
      found.push(entry.name);
    }
  }
  return found;
}

function extractUrls(text) {
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  return matches.filter((u) => isValidHttpUrl(u));
}

function extractLocalPaths(text) {
  const results = [];
  const quoted = [...text.matchAll(/"([A-Za-z]:\\[^"]+|\/[^"]+)"|'([A-Za-z]:\\[^']+|\/[^']+)'/g)];
  for (const m of quoted) {
    results.push((m[1] || m[2]).trim());
  }
  const bareWin = text.match(/[A-Za-z]:\\[^\s,;]+/g) || [];
  for (const p of bareWin) {
    if (!results.includes(p)) results.push(p.replace(/[.)]+$/, ''));
  }
  return results;
}

function classifyLocalPath(targetPath) {
  try {
    if (fs.existsSync(targetPath)) {
      return fs.statSync(targetPath).isDirectory() ? 'open_folder' : 'open_file';
    }
  } catch {
    // Fall back to extension heuristic if host path cannot be stated directly
  }
  return FILE_EXT_PATTERN.test(targetPath) ? 'open_file' : 'open_folder';
}

function resolveConfiguredTarget(mergedAppPaths, settings, candidateKeys = []) {
  for (const [k, v] of Object.entries(mergedAppPaths || {})) {
    if (!v) continue;
    const kl = k.toLowerCase();
    if (candidateKeys.some((ck) => kl.includes(ck.toLowerCase()))) {
      return { key: k, value: String(v) };
    }
  }
  const events = settings?.calendarEvents || [];
  if (candidateKeys.some((k) => k.includes('note') || k.includes('meeting'))) {
    const evWithNotes = events.find((e) => e.notesUrl);
    if (evWithNotes?.notesUrl) return { key: 'calendar.notesUrl', value: evWithNotes.notesUrl };
  }
  if (candidateKeys.some((k) => k.includes('meeting'))) {
    const evWithMeeting = events.find((e) => e.meetingUrl);
    if (evWithMeeting?.meetingUrl) return { key: 'calendar.meetingUrl', value: evWithMeeting.meetingUrl };
  }
  return null;
}

function extractBatteryThreshold(text) {
  const match = text.match(/(\d{1,2})\s*%/);
  if (!match) return 20;
  return Math.min(95, Math.max(5, Number(match[1])));
}

function extractScheduleConfig(text) {
  const lower = text.toLowerCase();

  // Relative one-time: "in 5 minutes" or "in 2 hours"
  const relMatch = lower.match(/\bin\s+(\d+)\s+(minute|minutes|min|hour|hours|hr)\b/i);
  if (relMatch) {
    const qty = Number(relMatch[1]);
    const ms = relMatch[2].startsWith('h') ? qty * 3600_000 : qty * 60_000;
    return {
      scheduleType: 'once',
      runAt: new Date(Date.now() + ms).toISOString()
    };
  }

  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?)\b/);
  if (/\b(once|one-?time|on\s+\d{4}-\d{2}-\d{2})\b/i.test(lower) && isoMatch) {
    const d = new Date(isoMatch[1]);
    if (!Number.isNaN(d.getTime())) {
      return { scheduleType: 'once', runAt: d.toISOString() };
    }
  }

  const timeMatch = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  let formattedTime = '09:00 AM';
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = timeMatch[3]?.toUpperCase();
    if (meridiem === 'AM' || meridiem === 'PM') {
      formattedTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${meridiem}`;
    } else if (hour >= 0 && hour <= 23) {
      const m = hour >= 12 ? 'PM' : 'AM';
      const h12 = hour % 12 === 0 ? 12 : hour % 12;
      formattedTime = `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${m}`;
    }
  }

  if (/\btomorrow\b/i.test(lower)) {
    const d = new Date(Date.now() + 86400_000);
    const parsed24 = formattedTime.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (parsed24) {
      let hr = Number(parsed24[1]) % 12;
      if (parsed24[3].toUpperCase() === 'PM') hr += 12;
      d.setHours(hr, Number(parsed24[2]), 0, 0);
    }
    return { scheduleType: 'once', runAt: d.toISOString() };
  }

  let dayScope = '';
  if (/\b(weekday|weekdays|mon-fri|workday)\b/i.test(lower)) {
    dayScope = ' (Mon-Fri)';
  } else if (/\b(weekend|weekends)\b/i.test(lower)) {
    dayScope = ' (Sat-Sun)';
  } else if (/\b(daily|every\s+day)\b/i.test(lower)) {
    dayScope = ' (Daily)';
  } else if (/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(lower)) {
    const dayWord = lower.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i)[1];
    dayScope = ` (${dayWord.slice(0, 3)})`;
  }

  const time = `${formattedTime}${dayScope || ' (Mon-Fri)'}`;
  return { scheduleType: dayScope === ' (Daily)' ? 'daily' : 'weekdays', time };
}

function extractConditionsFromText(text) {
  const lower = text.toLowerCase();
  const conditions = [];
  let conditionLogic = /\b\bor\b\b/i.test(lower) && /\b(if|when|only)\b/i.test(lower) ? 'OR' : 'AND';

  if (/\b(only\s+on\s+weekdays|on\s+weekdays|weekday\s+only|weekdays\s+only)\b/i.test(lower)) {
    conditions.push({ field: 'day.isWeekday', operator: 'equals', value: 'true' });
  }
  if (/\b(only\s+on\s+weekends|on\s+weekends|weekend\s+only)\b/i.test(lower)) {
    conditions.push({ field: 'day.isWeekend', operator: 'equals', value: 'true' });
  }
  if (/\b(not\s+charging|on\s+battery|unplugged|discharging)\b/i.test(lower)) {
    conditions.push({ field: 'battery.charging', operator: 'equals', value: 'false' });
  } else if (/\b(while\s+charging|when\s+charging|plugged\s+in)\b/i.test(lower)) {
    conditions.push({ field: 'battery.charging', operator: 'equals', value: 'true' });
  }
  const batCond = lower.match(/\bif\s+battery\s+(?:is\s+)?(?:below|under|<)\s*(\d{1,2})\s*%?/i);
  if (batCond) {
    conditions.push({ field: 'battery.level', operator: 'less_than', value: String(batCond[1]) });
  }
  const wifiCond = text.match(/\b(?:connected\s+to|on)\s+(?:wi-?fi|ssid)\s+["']?([A-Za-z0-9._-]{2,40})["']?/i);
  if (wifiCond) {
    conditions.push({ field: 'network.wifiSsid', operator: 'equals', value: wifiCond[1] });
  }
  if (/\b(?:or)\b/i.test(lower) && conditions.length >= 2) {
    conditionLogic = 'OR';
  }
  return { conditions, conditionLogic };
}

async function validateAndAnnotateAutomation(userId, proposed, context = {}) {
  const normalizedTriggerType = normalizeTriggerType(proposed.trigger?.type || 'manual');
  const actions = normalizeActionTree(proposed.actions || [], {
    normalizeType: normalizeActionType,
    approveSensitiveActions: false,
    requireConsent: false,
    preserveExtraFields: false
  });

  const ownedDeviceIds = new Set(
    (context.devices || []).map((d) => d.deviceId).filter(Boolean)
  );
  const requestedDeviceId = proposed.deviceId ? String(proposed.deviceId).trim() : '';
  const resolvedDeviceId =
    requestedDeviceId && ownedDeviceIds.has(requestedDeviceId)
      ? requestedDeviceId
      : requestedDeviceId
        ? null
        : context.primaryDevice?.deviceId ?? null;

  const cleanAutomation = {
    name: String(proposed.name || 'New Automation').trim().slice(0, 140),
    description: String(proposed.description || '').trim().slice(0, 500),
    category: ALLOWED_CATEGORIES.includes(proposed.category) ? proposed.category : 'Productivity',
    enabled: proposed.enabled !== undefined ? Boolean(proposed.enabled) : true,
    paused: Boolean(proposed.paused),
    trigger: {
      type: normalizedTriggerType,
      configuration: proposed.trigger?.configuration || {}
    },
    conditionLogic: proposed.conditionLogic === 'OR' ? 'OR' : 'AND',
    conditions: Array.isArray(proposed.conditions) ? proposed.conditions : [],
    actions,
    cooldownSeconds: Math.max(0, Number(proposed.cooldownSeconds) || 0),
    priority: Math.min(10, Math.max(1, Number(proposed.priority) || 5)),
    allowConcurrent: Boolean(proposed.allowConcurrent),
    deviceId: resolvedDeviceId,
    deviceRoutingMode: resolvedDeviceId
      ? 'specific'
      : (['recent_online', 'all_online'].includes(proposed.deviceRoutingMode)
          ? proposed.deviceRoutingMode
          : 'recent_online')
  };

  const validationErrors = [];
  if (!cleanAutomation.name || cleanAutomation.name.length < 2) {
    validationErrors.push('Automation name is required.');
  }
  if (requestedDeviceId && !ownedDeviceIds.has(requestedDeviceId)) {
    validationErrors.push(`Target device "${requestedDeviceId}" is not registered to your account.`);
  }
  if (actions.length === 0) {
    validationErrors.push('At least one valid action is required.');
  }
  validationErrors.push(...validateActionTreeTargets(actions));
  if (normalizedTriggerType === 'time_based') {
    try {
      resolveScheduleDefinition(cleanAutomation.trigger.configuration, context.settings?.timezone);
    } catch (error) {
      validationErrors.push(error.message);
    }
  }

  // Validate directly against the Mongoose Automation schema
  if (validationErrors.length === 0) {
    try {
      const doc = new Automation({ ...cleanAutomation, userId });
      await doc.validate();
    } catch (err) {
      validationErrors.push(err.message);
    }
  }

  // Context warnings for missing discovered Windows executables, web-app triggers, or disabled settings permissions
  const contextWarnings = [];
  const discoveredApps = context.mergedAppPaths || {};
  const triggerApp = cleanAutomation.trigger.configuration?.appName;
  if (triggerApp) {
    const matchedSiteTrigger = KNOWN_SITES.find((s) => s.name.toLowerCase() === triggerApp.toLowerCase());
    const hasConfiguredPath = Object.entries(discoveredApps).some(
      ([k, v]) => k.toLowerCase() === triggerApp.toLowerCase() && Boolean(v)
    );
    if (matchedSiteTrigger && !hasConfiguredPath) {
      contextWarnings.push(
        `"${triggerApp}" was not found as a local desktop executable in Devices; TriggerX will match a running "${triggerApp}" window or browser tab title containing "${triggerApp}".`
      );
    } else if (Object.keys(discoveredApps).length > 0 && discoveredApps[triggerApp] === null) {
      contextWarnings.push(
        `"${triggerApp}" was not auto-discovered on your paired Windows device (${context.primaryDevice?.name || 'host'}); configure its path in Devices or ensure it is on PATH.`
      );
    }
  }
  const flatActions = flattenActionTree(actions);
  if (flatActions.some((a) => a.type === 'shell_command') && context.settings?.permissions?.shellExecution === false) {
    contextWarnings.push('Shell Execution permission is currently disabled in Settings; running shell commands will be blocked until enabled.');
  }
  if (flatActions.some((a) => a.type === 'send_email') && context.settings?.permissions?.emailSending !== true) {
    contextWarnings.push('Email Sending permission is currently disabled in Settings -> Permissions; authorize email sending before activating email workflows.');
  }

  const sensitiveActions = flatActions.filter((a) => a.requiresConsent);

  return {
    automation: cleanAutomation,
    validationErrors,
    contextWarnings,
    requiresApproval: sensitiveActions.length > 0,
    sensitiveActions: sensitiveActions.map((a) => ({ type: a.type, target: a.target }))
  };
}

function findBestMatchingAutomation(prompt, userAutomations, preferredTrigger = null) {
  const lower = prompt.toLowerCase();
  const stopWords = new Set(['the', 'this', 'that', 'only', 'run', 'automation', 'workflow', 'change', 'disable', 'enable', 'pause', 'resume', 'delete', 'remove', 'duplicate', 'explain', 'fix', 'why', 'did', 'fail', 'my', 'dont', 'anymore']);
  const tokens = lower.split(/\W+/).filter((t) => t.length > 2 && !stopWords.has(t));

  let best = null;
  let bestScore = -1;
  for (const aut of userAutomations) {
    let score = 0;
    if (preferredTrigger && aut.trigger?.type === preferredTrigger) score += 5;
    if (aut.name && lower.includes(aut.name.toLowerCase())) score += 15;
    const hay = `${aut.name} ${aut.description} ${aut.category} ${JSON.stringify(aut.trigger)} ${JSON.stringify(aut.actions)}`.toLowerCase();
    for (const token of tokens) {
      if (hay.includes(token)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = aut;
    }
  }
  return bestScore > 0 ? best : null;
}

function buildDiagnosticsResponse(prompt, context) {
  const { recentExecutions, recentFailures, automations, primaryDevice, settings } = context;
  const targetAuto = findBestMatchingAutomation(prompt, automations);

  const relevantFailure = targetAuto
    ? recentFailures.find((f) => String(f.automationId) === String(targetAuto._id))
    : recentFailures[0];

  if (!relevantFailure) {
    return {
      intent: 'diagnose',
      summary: recentExecutions.length === 0
        ? 'No automation executions have run on your account yet.'
        : `No failed executions were found${targetAuto ? ` for "${targetAuto.name}"` : ''} among your last ${recentExecutions.length} run(s). Latest run status: ${recentExecutions[0]?.status}.`,
      diagnosticReport: {
        hasFailure: false,
        inspectedCount: recentExecutions.length,
        deviceStatus: primaryDevice ? `${primaryDevice.name} (${primaryDevice.status})` : 'No paired device registered',
        globalPaused: Boolean(settings?.globalPaused),
        suggestedFixes: []
      }
    };
  }

  const failedStep = (relevantFailure.actionResults || []).find((r) => r.status === 'failed');
  const errText = failedStep?.error || relevantFailure.error || 'Unknown execution error.';
  const errLower = errText.toLowerCase();
  const suggestedFixes = [];

  if (errLower.includes('online triggerx desktop agent') || errLower.includes('desktop agent')) {
    suggestedFixes.push('Start your paired Windows Desktop Agent (`npm run agent:start`) and confirm it shows Online on the Devices page.');
  }
  if (errLower.includes('shell command execution is disabled') || errLower.includes('permission denied')) {
    suggestedFixes.push('Enable the required OS permission in Settings -> Permissions & Security Controls.');
  }
  if (errLower.includes('explicit user consent')) {
    suggestedFixes.push('Edit the automation and check the explicit user consent approval box on sensitive actions.');
  }
  if (errLower.includes('not found on this machine') || errLower.includes('path does not exist')) {
    suggestedFixes.push('Update the executable/file path in Devices -> Connected App Paths or edit the action target path.');
  }
  if (errLower.includes('timed out waiting for')) {
    suggestedFixes.push('Verify the local service/container is listening on that host:port or increase the step wait timeout.');
  }
  if (errLower.includes('interrupted by a server restart')) {
    suggestedFixes.push('The backend restarted while this run was active. Click Retry Failed on the Activity page to run it cleanly.');
  }
  if (suggestedFixes.length === 0) {
    suggestedFixes.push('Review the failed step output in Execution History and click Retry once prerequisites are ready.');
  }

  return {
    intent: 'diagnose',
    targetAutomationId: relevantFailure.automationId?.toString() || null,
    targetAutomationName: relevantFailure.automationName,
    summary: `Execution "${relevantFailure.automationName}" failed${failedStep ? ` at step ${failedStep.order + 1} (${failedStep.type})` : ''}: ${errText}`,
    diagnosticReport: {
      hasFailure: true,
      executionId: relevantFailure._id?.toString(),
      automationId: relevantFailure.automationId?.toString(),
      automationName: relevantFailure.automationName,
      failedAt: relevantFailure.completedAt || relevantFailure.createdAt,
      failedActionType: failedStep?.type || '',
      error: errText,
      deviceStatus: primaryDevice ? `${primaryDevice.name} (${primaryDevice.status})` : 'No paired device',
      suggestedFixes
    }
  };
}

function detectQueryOrManageIntent(prompt, context, lastReferencedId = null) {
  const lower = prompt.toLowerCase().trim();
  const { automations, recentFailures, primaryDevice, settings } = context;

  // 1. Diagnostics / troubleshooting
  if (/\b(why|diagnose|troubleshoot|debug|what happened|what went wrong|failed|failing|error)\b/i.test(lower) &&
      (/\b(fail|error|wrong|last|recent|execution|run|work|automation|workflow)\b/i.test(lower) || recentFailures.length > 0)) {
    return buildDiagnosticsResponse(prompt, context);
  }

  // 2. List existing automations
  if (/^(list|show|what)\b.*\b(automations?|workflows?|rules?|routines?)\b/i.test(lower) && !/\bwhen|whenever|every|if\b/i.test(lower)) {
    const active = automations.filter((a) => a.enabled && !a.paused).length;
    return {
      intent: 'list',
      summary: `You have ${automations.length} automation(s) (${active} active).${primaryDevice ? ` Paired device: ${primaryDevice.name} (${primaryDevice.status}).` : ''}${settings?.globalPaused ? ' Global pause is currently ON.' : ''}`,
      listedAutomations: automations.slice(0, 12).map((a) => ({
        id: a._id?.toString() || a.id,
        name: a.name,
        enabled: a.enabled,
        paused: Boolean(a.paused),
        triggerType: a.trigger?.type,
        actionsCount: (a.actions || []).length,
        lastError: a.errorState?.hasError ? a.errorState.lastError : ''
      }))
    };
  }

  // 3. Explain an automation
  if (/^(explain|describe|how does)\b/i.test(lower)) {
    const target = findBestMatchingAutomation(prompt, automations) ||
      (lastReferencedId ? automations.find((a) => a._id?.toString() === lastReferencedId) : null) ||
      automations[0];
    if (!target) {
      return { intent: 'error', error: 'No automation was found to explain.' };
    }
    const stepsText = (target.actions || []).map((a, i) => `${i + 1}. ${a.type} -> "${a.target}"`).join('; ');
    return {
      intent: 'explain',
      targetAutomationId: target._id?.toString(),
      targetAutomationName: target.name,
      summary: `"${target.name}" triggers on "${target.trigger?.type}" (${target.enabled && !target.paused ? 'active' : 'paused/disabled'}) and runs ${target.actions?.length || 0} step(s): ${stepsText}.`,
      explainedAutomation: {
        id: target._id?.toString(),
        name: target.name,
        trigger: target.trigger,
        conditionLogic: target.conditionLogic || 'AND',
        conditions: target.conditions || [],
        actions: target.actions || []
      }
    };
  }

  // 4. Run / Delete / Pause / Resume / Enable / Disable / Duplicate commands
  const pickTarget = (preferred = null) => {
    if (/\b(it|this|that)\b/i.test(lower) && lastReferencedId) {
      const byRef = automations.find((a) => a._id?.toString() === lastReferencedId);
      if (byRef) return byRef;
    }
    return findBestMatchingAutomation(prompt, automations, preferred) ||
      (lastReferencedId ? automations.find((a) => a._id?.toString() === lastReferencedId) : null);
  };

  if (/^(run|execute|trigger|start)\s+(it|this|that|my\b|the\b)/i.test(lower) || /\brun it now\b/i.test(lower)) {
    const target = pickTarget();
    if (!target) {
      return {
        intent: 'clarify',
        summary: 'Save or name an existing automation first before running it.',
        missingInputs: [{ key: 'targetAutomation', question: 'Which existing automation would you like to run?' }]
      };
    }
    return {
      intent: 'manage',
      manageAction: 'run',
      targetAutomationId: target._id?.toString(),
      targetAutomationName: target.name,
      requiresConfirmation: true,
      summary: `Ready to execute "${target.name}" (${target.actions?.length || 0} action step(s)). Confirm to start execution.`
    };
  }

  if (/^(delete|remove)\s+(the\s+|my\s+)?.*(automation|workflow|rule|it|this|that)/i.test(lower)) {
    const target = pickTarget();
    if (!target) return { intent: 'error', error: 'No matching automation was found to delete.' };
    return {
      intent: 'manage',
      manageAction: 'delete',
      targetAutomationId: target._id?.toString(),
      targetAutomationName: target.name,
      requiresConfirmation: true,
      summary: `Confirm deleting automation "${target.name}". This removes the rule permanently.`
    };
  }

  if (/^(duplicate|clone|copy)\b/i.test(lower)) {
    const target = pickTarget();
    if (!target) return { intent: 'error', error: 'No matching automation was found to duplicate.' };
    return {
      intent: 'manage',
      manageAction: 'duplicate',
      targetAutomationId: target._id?.toString(),
      targetAutomationName: target.name,
      requiresConfirmation: false,
      summary: `Duplicate automation "${target.name}" as a new copy?`
    };
  }

  if (/^(pause|resume|disable|enable)\b/i.test(lower) || /\b(pause|resume|disable|enable|turn off|turn on)\b.*\b(automation|workflow)\b/i.test(lower)) {
    const manageAction = /\bpause\b/i.test(lower)
      ? 'pause'
      : /\bresume\b/i.test(lower)
        ? 'resume'
        : /\b(disable|turn off)\b/i.test(lower)
          ? 'disable'
          : 'enable';
    const target = pickTarget();
    if (!target) return { intent: 'error', error: `No matching automation was found to ${manageAction}.` };
    return {
      intent: 'manage',
      manageAction,
      targetAutomationId: target._id?.toString(),
      targetAutomationName: target.name,
      requiresConfirmation: false,
      summary: `${manageAction.charAt(0).toUpperCase() + manageAction.slice(1)} automation "${target.name}"?`
    };
  }

  return null;
}

function extractPendingClarificationContext(activeProposal, conversationHistory = []) {
  const desc = String(activeProposal?.description || '');
  const descMatch = desc.match(/^Pending (YouTube Music|YouTube) clarification(?:\s+for artist:\s*([^.]+))?\./i);
  if (descMatch) {
    return {
      isPendingMedia: true,
      platformName: descMatch[1],
      artist: (descMatch[2] || '').trim()
    };
  }
  const lastBot = [...(Array.isArray(conversationHistory) ? conversationHistory : [])]
    .reverse()
    .find((m) => m && m.sender === 'assistant' && typeof m.text === 'string');
  if (lastBot && /\bwhich\b.*\b(song|artist|youtube)\b/i.test(lastBot.text)) {
    const artistFromBot = lastBot.text.match(/\bwhich\s+(.+?)\s+song\b/i)?.[1]?.trim() || '';
    const isYtMusic = /\byoutube\s+music\b/i.test(lastBot.text);
    return {
      isPendingMedia: true,
      platformName: isYtMusic ? 'YouTube Music' : 'YouTube',
      artist: /^specific$/i.test(artistFromBot) ? '' : artistFromBot
    };
  }
  return { isPendingMedia: false, platformName: 'YouTube', artist: '' };
}

function detectFollowUpDraftRefinement(prompt, activeProposal, context, conversationHistory = []) {
  const pendingMedia = extractPendingClarificationContext(activeProposal, conversationHistory);
  const cleanPromptTrimmed = String(prompt || '').trim().replace(/[.!?]+$/, '').trim();
  const lower = cleanPromptTrimmed.toLowerCase();

  // Multi-turn clarification follow-up for YouTube / music prompts (works even when only activeProposal or conversationHistory has the pending ask)
  if (
    pendingMedia.isPendingMedia &&
    (!activeProposal || !Array.isArray(activeProposal.actions) || activeProposal.actions.length === 0) &&
    cleanPromptTrimmed.length > 0 &&
    !/^(?:open|launch|start)\s+(?!search\b)/i.test(lower) &&
    !/\b(when|whenever|if|every|list|pause|disable|enable|delete|diagnose)\b/i.test(lower) &&
    !extractUrls(prompt).length
  ) {
    const targetSite =
      KNOWN_SITES.find((s) => s.name.toLowerCase() === pendingMedia.platformName.toLowerCase()) ||
      KNOWN_SITES.find((s) => s.key === 'youtube');

    const wantsArtistSearchOnly =
      Boolean(pendingMedia.artist) &&
      /\b(?:just\s+)?(?:search|open\s+search|results)\b/i.test(lower);

    let searchQuery = '';
    if (wantsArtistSearchOnly) {
      searchQuery = pendingMedia.artist;
    } else if (pendingMedia.artist) {
      const normalized = normalizeArtistSongQuery(cleanPromptTrimmed);
      searchQuery = normalized.toLowerCase().includes(pendingMedia.artist.toLowerCase())
        ? normalized
        : `${pendingMedia.artist} ${normalized}`.trim();
    } else {
      searchQuery = normalizeArtistSongQuery(cleanPromptTrimmed);
    }

    const searchUrl = buildSearchUrl(targetSite, searchQuery);
    const updated = activeProposal
      ? JSON.parse(JSON.stringify(activeProposal))
      : {
          name: `${targetSite.name}: ${searchQuery}`,
          category: 'Personal',
          enabled: true,
          trigger: { type: 'manual', configuration: { shortcut: 'Ctrl+Shift+X' } },
          conditionLogic: 'AND',
          conditions: [],
          deviceId: context?.primaryDevice?.deviceId || null
        };

    updated.name = `${targetSite.name}: ${searchQuery}`.slice(0, 120);
    updated.description = `Search ${targetSite.name} for "${searchQuery}"`;
    updated.trigger = updated.trigger || { type: 'manual', configuration: { shortcut: 'Ctrl+Shift+X' } };
    updated.actions = [{
      type: 'open_url',
      target: searchUrl,
      label: `Search ${targetSite.name} for ${searchQuery}`
    }];

    return {
      intent: (updated.trigger?.type || 'manual') === 'manual' ? 'execute_now' : 'create',
      summary: (updated.trigger?.type || 'manual') === 'manual'
        ? `Execute "${updated.name}": open ${targetSite.name} search results for "${searchQuery}" in your browser. Note: TriggerX opens ${targetSite.name} URLs via your system browser and cannot click play automatically.`
        : `Create "${updated.name}" (${updated.trigger.type} trigger) to open ${targetSite.name} search results for "${searchQuery}" in your browser. Note: TriggerX opens ${targetSite.name} URLs via your system browser and cannot click play automatically.`,
      changes: [`Set YouTube search target to "${searchQuery}"`],
      proposed: updated
    };
  }

  if (!activeProposal || typeof activeProposal !== 'object') return null;
  const updated = JSON.parse(JSON.stringify(activeProposal));
  const changes = [];

  // Direct reply filling in a URL or Windows path for a missing target
  const urls = extractUrls(prompt);
  const paths = extractLocalPaths(prompt);
  if ((urls.length > 0 || paths.length > 0) && lower.split(/\s+/).length <= 8 && !/\b(when|whenever|if|every)\b/i.test(lower)) {
    if (urls.length > 0) {
      updated.actions = [...(updated.actions || []), { type: 'open_url', target: urls[0], label: 'Open configured URL' }];
      if (/^Pending (?:YouTube Music|YouTube) clarification/i.test(String(updated.description || ''))) {
        updated.description = `Open ${urls[0]}`;
      }
      changes.push(`Added URL step: ${urls[0]}`);
    }
    for (const p of paths) {
      const actionType = classifyLocalPath(p);
      const placeholderIdx = (updated.actions || []).findIndex(
        (a) => !String(a.target || '').trim() && (a.type === 'open_folder' || a.type === 'open_file')
      );
      if (placeholderIdx >= 0) {
        const nextActions = [...(updated.actions || [])];
        nextActions[placeholderIdx] = { ...nextActions[placeholderIdx], type: actionType, target: p, label: `Open ${p}` };
        updated.actions = nextActions;
      } else {
        updated.actions = [...(updated.actions || []), { type: actionType, target: p, label: `Open ${p}` }];
      }
      changes.push(`Added ${actionType} step: ${p}`);
    }
    return {
      intent: 'create',
      summary: `Added configured target to "${updated.name}".`,
      changes,
      proposed: updated
    };
  }

  // Follow-up: "also open X" / "add Y"
  if (/^(also|and\s+also|add|plus)\b/i.test(lower)) {
    const apps = detectAppsInText(prompt);
    for (const app of apps) {
      updated.actions = [...(updated.actions || []), { type: 'open_app', target: app, label: `Launch ${app}` }];
      changes.push(`Added step: Open ${app}`);
    }
    for (const u of urls) {
      updated.actions = [...(updated.actions || []), { type: 'open_url', target: u, label: 'Open URL' }];
      changes.push(`Added step: Open ${u}`);
    }
    for (const p of paths) {
      const actionType = classifyLocalPath(p);
      updated.actions = [...(updated.actions || []), { type: actionType, target: p, label: `Open ${p}` }];
      changes.push(`Added step: ${actionType} ${p}`);
    }
    if (/\b(focus|dnd|do not disturb)\b/i.test(lower)) {
      updated.actions = [...(updated.actions || []), { type: 'focus_mode', target: 'dnd_enable', label: 'Enable Focus Mode' }];
      changes.push('Added step: Enable Focus Mode');
    }
    if (/\b(notify|notification|alert)\b/i.test(lower)) {
      updated.actions = [...(updated.actions || []), { type: 'show_notification', target: `${updated.name} executed`, label: updated.name }];
      changes.push('Added step: Show notification');
    }
    const { conditions: extraConditions, conditionLogic: extraLogic } = extractConditionsFromText(prompt);
    if (extraConditions.length > 0) {
      updated.conditions = [...(updated.conditions || []), ...extraConditions];
      updated.conditionLogic = extraLogic;
      changes.push(`Added condition(s) (${extraLogic})`);
    }
    if (changes.length > 0) {
      return {
        intent: 'create',
        summary: `Updated draft "${updated.name}": ${changes.join(', ')}.`,
        changes,
        proposed: updated
      };
    }
  }

  // Follow-up: "remove that action" / "remove Postman"
  if (/\b(remove|drop|delete)\b.*\b(action|step|last)\b/i.test(lower) || /^remove\s+/i.test(lower)) {
    const apps = detectAppsInText(prompt);
    const currentActions = updated.actions || [];
    if (apps.length > 0) {
      updated.actions = currentActions.filter((a) => !apps.some((app) => `${a.target} ${a.label || ''}`.toLowerCase().includes(app.toLowerCase())));
      changes.push(`Removed action(s) matching ${apps.join(', ')}`);
    } else if (currentActions.length > 1) {
      const popped = currentActions[currentActions.length - 1];
      updated.actions = currentActions.slice(0, -1);
      changes.push(`Removed last step (${popped.type}: ${popped.target})`);
    }
    if (changes.length > 0 && updated.actions.length > 0) {
      return {
        intent: 'create',
        summary: `Removed step from draft "${updated.name}".`,
        changes,
        proposed: updated
      };
    }
  }

  // Follow-up: "change the time to ..."
  if (/\b(change|set|move|update)\b.*\b(time|schedule|at\s+\d)\b/i.test(lower)) {
    const sched = extractScheduleConfig(prompt);
    updated.trigger = { type: 'time_based', configuration: sched };
    changes.push(`Updated schedule to ${sched.time || sched.runAt}`);
    return {
      intent: 'create',
      summary: `Updated draft schedule on "${updated.name}".`,
      changes,
      proposed: updated
    };
  }

  // Follow-up: add conditions to draft ("only on weekdays", etc.)
  const { conditions, conditionLogic } = extractConditionsFromText(prompt);
  if (conditions.length > 0 && lower.length < 120) {
    updated.conditions = [...(updated.conditions || []), ...conditions];
    updated.conditionLogic = conditionLogic;
    changes.push(`Added condition(s) (${conditionLogic})`);
    return {
      intent: 'create',
      summary: `Added trigger condition(s) to "${updated.name}".`,
      changes,
      proposed: updated
    };
  }

  void context;
  return null;
}

function detectEditIntent(prompt, userAutomations) {
  const lower = prompt.toLowerCase();

  const isChangeBattery = /\b(change|set|update)\b.*\bbattery\b.*\b(\d{1,2})\s*%?/i.test(lower);
  const isChangeTime = /\b(change|set|update)\b.*\b(time|schedule)\b/i.test(lower) && /\d{1,2}(:\d{2})?\s*(am|pm)?/i.test(lower);
  const isRemoveAction = /\b(don'?t|do not|stop|remove)\b.*\b(open|launch|run|start)\b/i.test(lower);
  const isAddAction = /\badd\b.*\bto\b.*\b(automation|workflow|routine)\b/i.test(lower);
  const isDisable = /\b(disable|pause|turn off|stop)\b.*\bautomation\b/i.test(lower) || /^(disable|pause)\s+/i.test(lower);
  const isEnable = /\b(enable|activate|turn on|resume)\b.*\bautomation\b/i.test(lower) || /^(enable|resume)\s+/i.test(lower);
  const isWeekdaysOnly = /\b(only run|weekdays only|on weekdays)\b/i.test(lower);

  if (!isChangeBattery && !isChangeTime && !isRemoveAction && !isAddAction && !isDisable && !isEnable && !isWeekdaysOnly) {
    return null;
  }

  if (isChangeBattery) {
    const newLevel = extractBatteryThreshold(prompt);
    const target = findBestMatchingAutomation(prompt, userAutomations, 'battery_threshold') ||
      userAutomations.find((a) => a.trigger?.type === 'battery_threshold');
    if (!target) return { error: 'No battery threshold automation was found to update.' };
    const updated = JSON.parse(JSON.stringify(target));
    updated.trigger = {
      type: 'battery_threshold',
      configuration: { ...(updated.trigger?.configuration || {}), batteryLevel: newLevel }
    };
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `Update battery threshold on "${target.name}" to ${newLevel}%.`,
      changes: [`Battery threshold: ${target.trigger?.configuration?.batteryLevel ?? '?'}% -> ${newLevel}%`],
      proposed: updated
    };
  }

  if (isChangeTime) {
    const target = findBestMatchingAutomation(prompt, userAutomations, 'time_based') ||
      userAutomations.find((a) => a.trigger?.type === 'time_based');
    if (!target) return { error: 'No scheduled automation was found to update.' };
    const updated = JSON.parse(JSON.stringify(target));
    const sched = extractScheduleConfig(prompt);
    updated.trigger = {
      type: 'time_based',
      configuration: { ...(updated.trigger?.configuration || {}), ...sched }
    };
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `Update schedule on "${target.name}" to ${sched.time || sched.runAt}.`,
      changes: [`Schedule updated -> ${sched.time || sched.runAt}`],
      proposed: updated
    };
  }

  if (isDisable || isEnable) {
    const nextEnabled = isEnable && !isDisable;
    const target = findBestMatchingAutomation(prompt, userAutomations);
    if (!target) return { error: 'No matching automation was found to toggle.' };
    const updated = JSON.parse(JSON.stringify(target));
    updated.enabled = nextEnabled;
    if (nextEnabled) updated.paused = false;
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `${nextEnabled ? 'Enable' : 'Disable'} "${target.name}".`,
      changes: [`Status: ${target.enabled ? 'Enabled' : 'Disabled'} -> ${nextEnabled ? 'Enabled' : 'Disabled'}`],
      proposed: updated
    };
  }

  if (isAddAction) {
    const target = findBestMatchingAutomation(prompt, userAutomations);
    if (!target) return { error: 'No matching automation was found to add an action to.' };
    const apps = detectAppsInText(prompt);
    const urls = extractUrls(prompt);
    const paths = extractLocalPaths(prompt);
    if (!apps.length && !urls.length && !paths.length) {
      return { error: 'Specify the application, URL, or file/folder path to add.' };
    }
    const updated = JSON.parse(JSON.stringify(target));
    const extra = [
      ...apps.map((app) => ({ type: 'open_app', target: app, label: `Launch ${app}` })),
      ...urls.map((u) => ({ type: 'open_url', target: u, label: 'Open URL' })),
      ...paths.map((p) => ({ type: classifyLocalPath(p), target: p, label: `Open ${p}` }))
    ];
    updated.actions = [...(updated.actions || []), ...extra].map((a, idx) => ({ ...a, order: idx }));
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `Add ${extra.map((e) => e.target).join(', ')} to "${target.name}".`,
      changes: extra.map((e) => `Added ${e.type}: ${e.target}`),
      proposed: updated
    };
  }

  if (isRemoveAction) {
    const appsToRemove = detectAppsInText(prompt);
    const target = findBestMatchingAutomation(prompt, userAutomations);
    if (!target) return { error: 'No matching automation was found.' };
    const updated = JSON.parse(JSON.stringify(target));
    const remaining = (updated.actions || []).filter((act) => {
      const hay = `${act.target} ${act.label || ''}`.toLowerCase();
      if (appsToRemove.length > 0) {
        return !appsToRemove.some((app) => hay.includes(app.toLowerCase()));
      }
      return true;
    });
    if (remaining.length === (updated.actions || []).length) {
      return { error: `Could not find "${appsToRemove.join(', ') || 'that step'}" inside "${target.name}".` };
    }
    if (remaining.length === 0) {
      return { error: `Cannot remove all actions from "${target.name}". An automation needs at least one step.` };
    }
    updated.actions = remaining.map((a, idx) => ({ ...a, order: idx }));
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `Remove ${appsToRemove.join(', ')} from "${target.name}".`,
      changes: [`Removed action(s) matching: ${appsToRemove.join(', ')}`],
      proposed: updated
    };
  }

  if (isWeekdaysOnly) {
    const target = findBestMatchingAutomation(prompt, userAutomations, 'time_based') || findBestMatchingAutomation(prompt, userAutomations);
    if (!target) return { error: 'No matching automation was found.' };
    const updated = JSON.parse(JSON.stringify(target));
    const changes = [];
    if (updated.trigger?.type === 'time_based') {
      const currentTime = String(updated.trigger.configuration?.time || '09:00 AM').replace(/\s*\([^)]*\)/, '');
      updated.trigger.configuration = { ...(updated.trigger.configuration || {}), time: `${currentTime} (Mon-Fri)` };
      changes.push(`Schedule updated to "${updated.trigger.configuration.time}"`);
    } else {
      updated.conditions = [
        ...(updated.conditions || []).filter((c) => c.field !== 'day.isWeekday'),
        { field: 'day.isWeekday', operator: 'equals', value: 'true' }
      ];
      changes.push('Added condition: day.isWeekday equals true');
    }
    return {
      intent: 'edit',
      targetAutomationId: target._id?.toString() || target.id,
      targetAutomationName: target.name,
      summary: `Restrict "${target.name}" to weekdays only.`,
      changes,
      proposed: updated
    };
  }

  return null;
}

const KNOWN_SITES = [
  { key: 'youtube_music', match: /\byoutube\s+music\b|\byt\s*music\b/i, name: 'YouTube Music', url: 'https://music.youtube.com/', searchBase: 'https://music.youtube.com/search', searchParam: 'q' },
  { key: 'youtube', match: /\byoutube\b|\byt\b/i, name: 'YouTube', url: 'https://www.youtube.com/', searchBase: 'https://www.youtube.com/results', searchParam: 'search_query' },
  { key: 'google', match: /\bgoogle\b(?!\s+(?:chrome|meet|docs?|sheets?|slides?|drive))/i, name: 'Google', url: 'https://www.google.com/', searchBase: 'https://www.google.com/search', searchParam: 'q' },
  { key: 'chatgpt', match: /\bchat\s*gpt\b/i, name: 'ChatGPT', url: 'https://chatgpt.com/', searchBase: null, searchParam: null },
  { key: 'leetcode', match: /\bleetcode\b/i, name: 'LeetCode', url: 'https://leetcode.com/', searchBase: null, searchParam: null },
  { key: 'github', match: /\bgithub\b/i, name: 'GitHub', url: 'https://github.com/', searchBase: 'https://github.com/search', searchParam: 'q' },
  { key: 'gmail', match: /\bgmail\b/i, name: 'Gmail', url: 'https://mail.google.com/', searchBase: null, searchParam: null }
];

function splitTriggerAndActionClauses(prompt) {
  const trimmed = String(prompt || '').trim();
  const hasTriggerIntro = /^(?:when|whenever|after|once\s+i|every(?:\s+time|\s+weekday|\s+day)?|weekdays?|daily|tomorrow|at\s+\d|as\s+soon\s+as|if|before)\b/i.test(trimmed);
  if (!hasTriggerIntro) {
    return { triggerClause: '', actionClause: trimmed };
  }

  const commaIdx = trimmed.indexOf(',');
  if (commaIdx > 0 && commaIdx < trimmed.length - 1) {
    return {
      triggerClause: trimmed.slice(0, commaIdx).trim(),
      actionClause: trimmed.slice(commaIdx + 1).trim()
    };
  }

  const inlineSplit = trimmed.match(/^((?:when|whenever|after|once\s+i|every\s+time|as\s+soon\s+as|if)\b.+?)\s+(?:then\s+)?\b(open|launch|start|notify|send|search|play|check|enable|close|run|mute)\b\s+(.+)$/i);
  if (inlineSplit) {
    return {
      triggerClause: inlineSplit[1].trim(),
      actionClause: `${inlineSplit[2].trim()} ${inlineSplit[3].trim()}`
    };
  }

  return { triggerClause: trimmed, actionClause: trimmed };
}

function resolveTriggerAppFromClause(triggerClause, mergedAppPaths = {}, appCatalog = []) {
  const clause = String(triggerClause || '').trim();
  const lowerClause = clause.toLowerCase();

  if (/\bjava\s+project\b/i.test(lowerClause) || (/\bjava\b/i.test(lowerClause) && !/\bvs\s*code\b/i.test(lowerClause))) {
    return { resolved: true, appName: 'IntelliJ IDEA', isJavaProject: true, source: 'alias' };
  }

  // 1. Dynamic application catalog discovered from user's real machine & configured paths
  if (Array.isArray(appCatalog) && appCatalog.length > 0) {
    const dyn = resolveCatalogMatchesInText(clause, appCatalog);
    if (dyn.ambiguous) {
      return {
        resolved: false,
        ambiguous: true,
        candidates: dyn.candidates,
        rawSubject: clause
      };
    }
    if (dyn.matches.length > 0) {
      const top = dyn.matches[0];
      return {
        resolved: true,
        appName: top.displayName,
        executableName: top.executableName,
        executablePath: top.executablePath,
        catalogEntry: top,
        isJavaProject: false,
        source: top.source || 'dynamic_catalog'
      };
    }
  }

  // 2. Configured Device / Settings appPaths keys
  for (const key of Object.keys(mergedAppPaths || {})) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (key.length >= 2 && new RegExp(`\\b${escaped}\\b`, 'i').test(clause)) {
      return { resolved: true, appName: key, isJavaProject: false, source: 'device_registry' };
    }
  }

  // 3. Fallback static aliases only when no live device catalog is synced yet (e.g. headless API tests)
  if (!Array.isArray(appCatalog) || appCatalog.length === 0) {
    const aliasApps = detectAppsInText(clause);
    if (aliasApps.length > 0) {
      return { resolved: true, appName: aliasApps[0], isJavaProject: false, source: 'app_alias' };
    }
  }

  // 4. Known web apps/websites (explicitly separated from local desktop apps)
  const clauseSites = detectKnownSites(clause);
  if (clauseSites.length > 0) {
    return { resolved: true, appName: clauseSites[0].name, isJavaProject: false, source: 'known_site', site: clauseSites[0] };
  }

  const rawSubject = clause
    .replace(/^(?:when|whenever|after|once|every\s+time|as\s+soon\s+as|if)\b\s*(?:i\s+)?(?:open|launch|start|close|exit|quit)?\s*/i, '')
    .replace(/\s+(?:opens?|is\s+opened|launches?|is\s+launched|starts?|closes?|exits?|quits?)$/i, '')
    .replace(/^(?:my|the|a|an)\s+/i, '')
    .trim();

  return { resolved: false, rawSubject };
}

function buildSearchUrl(site, query) {
  const cleanQuery = String(query || '').trim().replace(/[.!?]+$/, '').trim();
  if (!cleanQuery || !site?.searchBase || !site?.searchParam) {
    return site?.url || 'https://www.youtube.com/';
  }
  const params = new URLSearchParams({ [site.searchParam]: cleanQuery });
  return `${site.searchBase}?${params.toString()}`;
}

function detectKnownSites(text) {
  const sites = [];
  for (const site of KNOWN_SITES) {
    if (site.match.test(text) && !sites.some((s) => s.key === site.key)) {
      sites.push(site);
    }
  }
  return sites;
}

function normalizeArtistSongQuery(rawTail) {
  let clean = String(rawTail || '').trim().replace(/[.!?]+$/, '').trim();
  const byMatch = clean.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch) {
    return `${byMatch[2].trim()} ${byMatch[1].trim()}`;
  }
  return clean
    .replace(/\s+[-–—]\s+/g, ' ')
    .replace(/'s\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseWebAndMediaIntents(actionClauseInput, explicitUrls = []) {
  if (explicitUrls.length > 0) {
    return { handled: false };
  }

  const actionClause = String(actionClauseInput || '').trim().replace(/[.!?]+$/, '').trim();
  const sites = detectKnownSites(actionClause);
  const ytSite = sites.find((s) => s.key === 'youtube_music' || s.key === 'youtube') ||
    KNOWN_SITES.find((s) => s.key === 'youtube');

  // Explicit search request: "Search YouTube for AP Dhillon", "Open Google and search for Java tutorials"
  const searchMatch =
    actionClause.match(/^(?:open\s+(?:the\s+)?(?:youtube\s+music|youtube|google|github)\s+(?:and|then)\s+)?search(?:\s+(?:on\s+)?)?(?:\s*(youtube\s+music|youtube|google|github))?\s+(?:for\s+)?(.+)$/i) ||
    actionClause.match(/\bsearch\s+(?:on\s+)?(youtube\s+music|youtube|google|github)\s+(?:for\s+)?(.+)$/i);

  if (searchMatch) {
    const namedSiteText = (searchMatch[1] || '').toLowerCase();
    const rawQuery = (searchMatch[2] || '').trim().replace(/^(?:for|about)\s+/i, '').trim();
    const targetSite =
      KNOWN_SITES.find((s) => namedSiteText && s.match.test(namedSiteText) && s.searchBase) ||
      sites.find((s) => s.searchBase) ||
      KNOWN_SITES.find((s) => s.key === 'google');

    if (!rawQuery) {
      return {
        handled: true,
        clarify: {
          siteName: targetSite.name,
          artist: '',
          missingInputs: [{ key: 'searchQuery', question: `What would you like to search for on ${targetSite.name}?` }],
          summary: `What would you like to search for on ${targetSite.name}?`
        }
      };
    }

    const searchUrl = buildSearchUrl(targetSite, rawQuery);
    return {
      handled: true,
      kind: 'search',
      name: `Search ${targetSite.name}: ${rawQuery}`,
      category: 'Personal',
      actions: [{
        type: 'open_url',
        target: searchUrl,
        label: `Search ${targetSite.name} for ${rawQuery}`
      }],
      summarySuffix: targetSite.key.startsWith('youtube')
        ? `Opens ${targetSite.name} search results for "${rawQuery}" in your browser. Note: TriggerX opens YouTube URLs in the browser and cannot start playback automatically.`
        : `Opens ${targetSite.name} search results for "${rawQuery}" in your browser.`
    };
  }

  // Play / media request: clarify ambiguous/generic prompts; compile specific track queries into YouTube search URLs
  const playMatch = actionClause.match(/^(?:open\s+(?:the\s+)?(?:youtube\s+music|youtube)\s+(?:and|then)\s+)?play\s+(.+)$/i);
  if (playMatch) {
    const rawTail = playMatch[1]
      .replace(/\s+(?:on|in)\s+(?:youtube\s+music|youtube|yt)\s*$/i, '')
      .trim();

    if (/^(?:music|some\s+music|songs?|a\s+song|tracks?|something|anything|audio|videos?)$/i.test(rawTail)) {
      const msg = `Which song, artist, or ${ytSite.name} link would you like to open? Note: TriggerX opens ${ytSite.name} URLs or search results in your browser and cannot start playback automatically.`;
      return {
        handled: true,
        clarify: {
          siteName: ytSite.name,
          artist: '',
          missingInputs: [{ key: 'mediaQuery', question: msg }],
          summary: msg
        }
      };
    }

    const favMatch = rawTail.match(/^(?:my\s+)?favou?rite\s+(?:(.+?)\s+)?(?:song|track|music|video)s?$/i);
    const possessiveSongMatch = rawTail.match(/^(.+?)'s\s+(?:song|track|music|video)s?$/i);
    const indefMatch = rawTail.match(/^(?:an?|some|any)\s+(.+?)\s+(?:song|track|music|video)s?$/i);
    const songByMatch = rawTail.match(/^(?:a\s+|an\s+|some\s+|any\s+)?(?:song|track|music|video)s?\s+by\s+(.+)$/i);
    const pluralArtistMatch = rawTail.match(/^(.+?)\s+songs$/i);

    if (favMatch || possessiveSongMatch || indefMatch || songByMatch || pluralArtistMatch) {
      const artist = String(
        favMatch?.[1] || possessiveSongMatch?.[1] || indefMatch?.[1] || songByMatch?.[1] || pluralArtistMatch?.[1] || ''
      ).trim();
      const msg = artist
        ? `Which ${artist} song would you like to open on ${ytSite.name} (reply with a song title like "Insane", or say "search ${artist}")? Note: TriggerX opens ${ytSite.name} search results in your browser and cannot start playback automatically.`
        : `Which specific song title should I search for on ${ytSite.name}? Note: TriggerX opens ${ytSite.name} search results in your browser and cannot start playback automatically.`;
      return {
        handled: true,
        clarify: {
          siteName: ytSite.name,
          artist,
          missingInputs: [{ key: 'songTitle', question: msg }],
          summary: msg
        }
      };
    }

    const normalizedQuery = normalizeArtistSongQuery(rawTail);
    const ytUrl = buildSearchUrl(ytSite, normalizedQuery);
    return {
      handled: true,
      kind: 'media_search',
      name: `${ytSite.name}: ${normalizedQuery}`,
      category: 'Personal',
      actions: [{
        type: 'open_url',
        target: ytUrl,
        label: `Search ${ytSite.name} for ${normalizedQuery}`
      }],
      summarySuffix: `Opens ${ytSite.name} search results for "${normalizedQuery}" in your browser. Note: TriggerX opens URLs in your system browser and cannot start or control media playback automatically.`
    };
  }

  if (sites.length > 0) {
    return {
      handled: true,
      kind: 'open_site',
      sites,
      name: sites.length === 1 ? `Open ${sites[0].name}` : `Open ${sites.map((s) => s.name).join(' & ')}`,
      category: sites.some((s) => s.key === 'leetcode' || s.key === 'github') ? 'Engineering' : 'Productivity',
      actions: sites.map((s) => ({
        type: 'open_url',
        target: s.url,
        label: `Open ${s.name}`
      })),
      summarySuffix: `Opens ${sites.map((s) => s.url).join(', ')} in your default browser.`
    };
  }

  return { handled: false };
}

function deterministicInterpretCreate(prompt, context) {
  const lower = prompt.toLowerCase();
  const { triggerClause, actionClause } = splitTriggerAndActionClauses(prompt);
  const actionTargetText = actionClause || prompt;
  const actionLower = actionTargetText.toLowerCase();
  const { mergedAppPaths, appCatalog = [], settings, primaryDevice } = context;
  const actionMatchInfo = resolveCatalogMatchesInText(actionTargetText, appCatalog);
  const mentionedApps = actionMatchInfo.matches.length > 0
    ? actionMatchInfo.matches.map((m) => m.displayName)
    : (appCatalog.length === 0 ? detectAppsInText(actionTargetText) : detectAppsInText(actionTargetText, appCatalog));
  const explicitUrls = extractUrls(actionTargetText);
  const localPaths = extractLocalPaths(actionTargetText);
  const { conditions, conditionLogic } = extractConditionsFromText(prompt);

  const hasEventTriggerCue = /\b(when|whenever|after|once\s+i\s+(?:open|launch|start|close|exit|quit)|every\s+time|as\s+soon\s+as|if\s+i\s+open|on\s+open(?:ing)?|java\s+project|i(?:'m|\s+am)\s+starting\s+a\s+java)\b/i.test(lower);
  const isExplicitAutomationRequest = /\b(?:create|build|make|save|schedule|set\s+up)\b.*\b(?:automation|workflow|routine|rule)\b|\bautomation\s+(?:to|that|for)\b/i.test(lower);
  const webMedia = parseWebAndMediaIntents(actionTargetText, explicitUrls);

  let trigger = { type: 'manual', configuration: { shortcut: 'Ctrl+Shift+X' } };
  let category = webMedia.handled && webMedia.category ? webMedia.category : 'Productivity';
  let name = webMedia.handled && webMedia.name ? webMedia.name : 'Custom AI Workflow';
  const actions = [];
  const missingInputs = [];

  // 1. Identify trigger (extract trigger app strictly from triggerClause; never substitute VS Code when unresolvable)
  if (/\bbattery\b/.test(lower) && !/\bif\s+battery\b/.test(lower)) {
    const batteryLevel = extractBatteryThreshold(prompt);
    trigger = { type: 'battery_threshold', configuration: { batteryLevel } };
    category = 'System';
    name = `Low Battery Guard (${batteryLevel}%)`;
  } else if (/\b(wi-?fi|ssid)\b/.test(lower) && !/\bif\b.*\bwi-?fi\b/i.test(lower)) {
    const ssidMatch = prompt.match(/(?:wi-?fi|ssid|network)\s+(?:named\s+|called\s+|to\s+)?["']?([A-Za-z0-9._-]{2,40})["']?/i);
    const wifiSsid = ssidMatch ? ssidMatch[1].trim() : '';
    if (!wifiSsid) {
      missingInputs.push({ key: 'wifiSsid', question: 'Which Wi-Fi SSID should trigger this automation?' });
    }
    trigger = { type: 'wifi_connected', configuration: { wifiSsid: wifiSsid || '*' } };
    category = 'System';
    name = wifiSsid ? `Network Rule: ${wifiSsid}` : 'Wi-Fi Connected Rule';
  } else if (/\b(offline|internet disconnect|network disconnect)\b/.test(lower)) {
    trigger = { type: 'network_disconnected', configuration: { networkState: 'offline' } };
    category = 'System';
    name = 'Network Offline Handler';
  } else if (/\b(network|online)\b/.test(lower) && /\bwhen|whenever\b/i.test(lower)) {
    trigger = { type: 'network_changed', configuration: { networkState: /\bonline\b/i.test(lower) ? 'online' : 'any' } };
    category = 'System';
    name = 'Network Change Routine';
  } else if (/\b(idle|away|inactive)\b/.test(lower)) {
    const minMatch = lower.match(/(\d+)\s*(min|minute|minutes|sec|second|seconds)/);
    const idleSeconds = minMatch
      ? (minMatch[2].startsWith('min') ? Number(minMatch[1]) * 60 : Number(minMatch[1]))
      : 300;
    trigger = { type: 'user_idle', configuration: { idleSeconds } };
    category = 'System';
    name = `Idle Action (${Math.round(idleSeconds / 60)}m)`;
  } else if (/\b(startup|boot|log ?in)\b/.test(lower)) {
    trigger = { type: 'system_startup', configuration: {} };
    category = 'System';
    name = 'System Startup Routine';
  } else if (/\b(before|calendar|interview)\b/.test(lower) && !/\bevery\b|\bat\b\s+\d/.test(lower)) {
    trigger = { type: 'calendar_approaching', configuration: { minutesBefore: 5, tag: /interview/i.test(lower) ? 'interview' : '' } };
    category = /interview/i.test(lower) ? 'Focus' : 'Meetings';
    name = /interview/i.test(lower) ? 'Interview Preparation & Focus' : 'Upcoming Meeting Prep';
  } else if (/\b(every|weekday|daily|tomorrow|at\s+\d|\d{1,2}\s*(am|pm)|\bin\s+\d+\s*(min|hour))\b/i.test(lower) || (/\bonce\b/i.test(lower) && !hasEventTriggerCue)) {
    const sched = extractScheduleConfig(prompt);
    trigger = { type: 'time_based', configuration: sched };
    category = 'Productivity';
    name = `Scheduled Routine (${sched.time || 'One-Time'})`;
  } else if ((/\b(join|meeting)\b/i.test(triggerClause || lower) || hasEventTriggerCue) && /\b(join|meeting|google\s+meet|zoom|teams)\b/i.test(triggerClause || lower)) {
    const triggerApps = detectAppsInText(triggerClause || prompt);
    const meetingApp = triggerApps.find((a) => ['Google Meet', 'Zoom', 'Microsoft Teams'].includes(a)) || 'Google Meet';
    trigger = { type: 'application_focused', configuration: { appName: meetingApp } };
    category = 'Meetings';
    name = `${meetingApp} Focus Routine`;
  } else if (hasEventTriggerCue && /\b(close|exit|quit)\b/i.test(triggerClause || lower)) {
    const resolvedTrigger = resolveTriggerAppFromClause(triggerClause || prompt, mergedAppPaths, appCatalog);
    if (!resolvedTrigger.resolved) {
      return {
        intent: 'clarify',
        summary: resolvedTrigger.ambiguous
          ? `Multiple installed applications matched (${resolvedTrigger.candidates.join(', ')}). Which specific application should trigger this close workflow?`
          : resolvedTrigger.rawSubject
            ? `TriggerX could not match "${resolvedTrigger.rawSubject}" to an installed desktop application or supported website on your device. Reply with its executable name, path, or window title.`
            : 'Which application name should trigger this workflow when closed?',
        missingInputs: [{
          key: 'triggerApp',
          question: 'Specify the exact application name to monitor for closing.'
        }],
        proposed: null
      };
    }
    trigger = { type: 'application_closed', configuration: { appName: resolvedTrigger.appName } };
    category = 'Productivity';
    name = `${resolvedTrigger.appName} Close Workflow`;
  } else if (hasEventTriggerCue && /\b(open|launch|start|java\s+project|ide)\b/i.test(triggerClause || lower)) {
    const resolvedTrigger = resolveTriggerAppFromClause(triggerClause || prompt, mergedAppPaths, appCatalog);
    if (!resolvedTrigger.resolved) {
      return {
        intent: 'clarify',
        summary: resolvedTrigger.ambiguous
          ? `Multiple installed applications matched (${resolvedTrigger.candidates.join(', ')}). Which exact application should trigger this automation?`
          : resolvedTrigger.rawSubject
            ? `TriggerX could not find "${resolvedTrigger.rawSubject}" among installed applications on your device (${primaryDevice?.name || 'host'}). Reply to specify its executable name/window title or configure it in Devices.`
            : 'Which application or website should trigger this automation?',
        missingInputs: [{
          key: 'triggerApp',
          question: 'Specify the installed application name, executable, or website to monitor when opened.'
        }],
        proposed: null
      };
    }
    const primaryApp = resolvedTrigger.appName;
    trigger = { type: 'application_opened', configuration: { appName: primaryApp } };
    category = resolvedTrigger.catalogEntry?.category || (primaryApp === 'IntelliJ IDEA' || primaryApp === 'VS Code' || resolvedTrigger.site?.key === 'leetcode' || resolvedTrigger.site?.key === 'github'
      ? 'Engineering'
      : 'Productivity');
    name = resolvedTrigger.isJavaProject ? 'Java Development Workspace' : `${primaryApp} Launch Workspace`;
  } else if (trigger.type === 'manual' && mentionedApps.length > 0 && !webMedia.handled) {
    name = mentionedApps.length === 1 ? `Open ${mentionedApps[0]}` : `Launch ${mentionedApps.join(' & ')}`;
    category = actionMatchInfo.matches[0]?.category || (mentionedApps.some((a) => ['VS Code', 'IntelliJ IDEA', 'Docker Desktop', 'Postman', 'Windows Terminal'].includes(a))
      ? 'Engineering'
      : 'Productivity');
  }

  // Return clarify early if a media/search intent needs missing user preference or song title
  if (webMedia.handled && webMedia.clarify) {
    const clarifyArtist = webMedia.clarify.artist || '';
    const clarifySite = webMedia.clarify.siteName || 'YouTube';
    return {
      intent: 'clarify',
      summary: webMedia.clarify.summary,
      missingInputs: webMedia.clarify.missingInputs,
      proposed: {
        name: clarifyArtist ? `${clarifySite} Song Lookup: ${clarifyArtist}` : `${clarifySite} Playback Clarification`,
        description: clarifyArtist
          ? `Pending ${clarifySite} clarification for artist: ${clarifyArtist}. Original prompt: ${prompt.trim().slice(0, 320)}`
          : `Pending ${clarifySite} clarification. Original prompt: ${prompt.trim().slice(0, 320)}`,
        category: 'Personal',
        enabled: true,
        trigger,
        conditionLogic,
        conditions,
        actions: [],
        deviceId: primaryDevice?.deviceId || null
      }
    };
  }

  if (webMedia.handled && Array.isArray(webMedia.actions)) {
    actions.push(...webMedia.actions);
  }

  // 2. Identify actions strictly from actionTargetText
  if (/\bcheck\s+(?:if|whether)\s+([A-Za-z0-9 ._-]+?)\s+is\s+running\b/i.test(actionTargetText)) {
    const m = actionTargetText.match(/\bcheck\s+(?:if|whether)\s+([A-Za-z0-9 ._-]+?)\s+is\s+running\b/i);
    const appCheck = detectAppsInText(m[1])[0] || m[1].trim();
    actions.push({
      type: 'check_app_running',
      target: appCheck,
      label: `Check if ${appCheck} is running`
    });
  }

  if (/\bdocker\b/i.test(actionLower)) {
    actions.push({
      type: 'docker_control',
      target: 'Docker Desktop',
      label: 'Ensure Docker Desktop is running',
      configuration: { operation: 'ensure_running' },
      requiresConsent: true,
      consentGranted: false
    });
  }

  if (
    /\b(mysql|postgres|postgresql|mongo|mongodb|redis|database)\b/i.test(actionLower) &&
    !/\b(?:mongodb\s+compass|mysql\s+(?:shell|workbench|command\s+line)|pgadmin)\b/i.test(actionLower)
  ) {
    const dbMatch = (actionLower.match(/\b(mysql|postgres|postgresql|mongo|mongodb|redis)\b/i)?.[1] || 'mysql');
    actions.push({
      type: 'docker_control',
      target: dbMatch,
      label: `Start ${dbMatch} container`,
      configuration: { operation: 'start_container', containerName: dbMatch },
      requiresConsent: true,
      consentGranted: false
    });
    const portMap = { mysql: 3306, postgres: 5432, postgresql: 5432, mongo: 27017, mongodb: 27017, redis: 6379 };
    actions.push({
      type: 'wait_for_port',
      target: `127.0.0.1:${portMap[dbMatch] || 3306}`,
      label: `Wait for ${dbMatch} readiness`
    });
  }

  const isDirectClose = !hasEventTriggerCue && /\b(close|exit|quit)\b/i.test(actionLower) && mentionedApps.length > 0;
  if (isDirectClose) {
    actions.push({
      type: 'close_app',
      target: mentionedApps[0],
      label: `Close ${mentionedApps[0]}`,
      requiresConsent: true,
      consentGranted: false
    });
    if (trigger.type === 'manual' && name === 'Custom AI Workflow') {
      name = `Close ${mentionedApps[0]}`;
    }
  }

  const shellMatch = !hasEventTriggerCue ? actionTargetText.trim().match(/^(?:run|execute)\s+(?:shell\s+command|command)\s+(.+)$/i) : null;
  if (shellMatch && shellMatch[1]?.trim()) {
    const cmdTarget = shellMatch[1].trim().replace(/[.!?]+$/, '').trim();
    actions.push({
      type: 'shell_command',
      target: cmdTarget,
      label: `Run shell command: ${cmdTarget}`,
      requiresConsent: true,
      consentGranted: false
    });
    if (trigger.type === 'manual' && name === 'Custom AI Workflow') {
      name = 'Run Shell Command';
    }
  }

  if (actionMatchInfo.ambiguous && actionMatchInfo.candidates.length > 1 && actions.length === 0) {
    return {
      intent: 'clarify',
      summary: `Multiple installed applications matched your request (${actionMatchInfo.candidates.join(', ')}). Which one would you like to open?`,
      missingInputs: [{
        key: 'actionApp',
        question: `Choose one of: ${actionMatchInfo.candidates.join(', ')}`
      }],
      proposed: null
    };
  }

  for (const app of mentionedApps) {
    if (app === trigger.configuration?.appName) continue;
    if (app === 'Docker Desktop') continue;
    if (isDirectClose && app === mentionedApps[0]) continue;
    if (/\b(mysql|postgres|postgresql|mongo|mongodb|redis)\b/i.test(actionLower) && /\b(mysql|postgres|mongo|redis)\b/i.test(app)) continue;
    actions.push({
      type: 'open_app',
      target: app,
      label: `Launch ${app}`
    });
  }

  for (const p of localPaths) {
    const actionType = classifyLocalPath(p);
    actions.push({ type: actionType, target: p, label: `Open ${p}` });
  }

  for (const url of explicitUrls) {
    actions.push({ type: 'open_url', target: url, label: 'Open URL' });
  }

  // Known personal folders ("Open my Downloads folder", "Open Documents folder", "Open Desktop folder")
  const knownFolderMatch = prompt.match(/\bopen\s+(?:my\s+|the\s+)?(?:(downloads|documents|desktop)(?:\s+folder)?|(pictures|music|videos)\s+folder)\b/i);
  if (knownFolderMatch && explicitUrls.length === 0 && localPaths.length === 0) {
    const rawFolder = (knownFolderMatch[1] || knownFolderMatch[2] || '').toLowerCase();
    const folderTitle = rawFolder.charAt(0).toUpperCase() + rawFolder.slice(1);
    const cfg = resolveConfiguredTarget(mergedAppPaths, settings, [rawFolder, `${rawFolder} folder`]);
    const folderTarget = cfg ? cfg.value : folderTitle;
    actions.push({
      type: 'open_folder',
      target: folderTarget,
      label: `Open ${folderTitle} folder`
    });
    if (trigger.type === 'manual' && name === 'Custom AI Workflow') {
      name = `Open ${folderTitle} Folder`;
    }
  }

  // Project folder ("Whenever I open VS Code, open my project folder.")
  if (/\bproject\s+folder\b/i.test(lower) && localPaths.length === 0) {
    const cfg = resolveConfiguredTarget(mergedAppPaths, settings, ['project folder', 'project', 'workspace', 'repo']);
    if (cfg) {
      actions.push({
        type: isValidHttpUrl(cfg.value) ? 'open_url' : classifyLocalPath(cfg.value),
        target: cfg.value,
        label: `Open ${cfg.key}`
      });
    } else if (trigger.type !== 'manual' && actions.length === 0) {
      missingInputs.push({
        key: 'projectFolder',
        question: 'What local Windows folder path should TriggerX open for your project folder? Reply with the folder path or edit it via Customize in Builder.'
      });
      actions.push({
        type: 'open_folder',
        target: '',
        label: 'Open project folder (set path in Builder or reply in chat)'
      });
    } else {
      missingInputs.push({
        key: 'projectFolder',
        question: 'What local Windows folder path should TriggerX open for your project folder?'
      });
    }
  }

  // Real configured lookups when user says "project documentation", "meeting notes", "resume", "study dashboard"
  if (explicitUrls.length === 0 && localPaths.length === 0) {
    if (/\b(doc|documentation|docs)\b/i.test(lower)) {
      const cfg = resolveConfiguredTarget(mergedAppPaths, settings, ['doc', 'documentation', 'java']);
      if (cfg) {
        const type = isValidHttpUrl(cfg.value) ? 'open_url' : classifyLocalPath(cfg.value);
        actions.push({ type, target: cfg.value, label: `Open ${cfg.key}` });
      } else {
        missingInputs.push({
          key: 'projectDocumentation',
          question: 'What URL or local file/folder path should TriggerX open for your project documentation?'
        });
      }
    }
    if (/\b(notes|meeting\s+notes|resume)\b/i.test(lower)) {
      const isResume = /\bresume\b/i.test(lower);
      const cfg = resolveConfiguredTarget(
        mergedAppPaths,
        settings,
        isResume ? ['resume'] : ['meeting notes', 'notes', 'meeting']
      );
      if (cfg) {
        const type = isValidHttpUrl(cfg.value) ? 'open_url' : classifyLocalPath(cfg.value);
        actions.push({ type, target: cfg.value, label: `Open ${cfg.key}` });
      } else {
        missingInputs.push({
          key: isResume ? 'resumePath' : 'meetingNotes',
          question: isResume
            ? 'What is the Windows path or URL to your resume?'
            : 'What URL or local file/folder path should TriggerX open for your meeting notes?'
        });
      }
    }
    if (/\b(study\s+dashboard|dashboard)\b/i.test(lower)) {
      const cfg = resolveConfiguredTarget(mergedAppPaths, settings, ['study', 'dashboard']);
      if (cfg) {
        const type = isValidHttpUrl(cfg.value) ? 'open_url' : classifyLocalPath(cfg.value);
        actions.push({ type, target: cfg.value, label: `Open ${cfg.key}` });
      } else {
        missingInputs.push({
          key: 'dashboardUrl',
          question: 'What URL should TriggerX open for your study dashboard?'
        });
      }
    }
    if (/\bjava\s+project\b/i.test(lower) && /\bopen\s+(?:my\s+)?java\s+project\b/i.test(lower)) {
      const cfg = resolveConfiguredTarget(mergedAppPaths, settings, ['java project', 'java', 'project']);
      if (cfg) {
        const type = isValidHttpUrl(cfg.value) ? 'open_url' : classifyLocalPath(cfg.value);
        actions.push({ type, target: cfg.value, label: `Open ${cfg.key}` });
      }
    }
  }

  if (/\b(focus|mute|silence|dnd|do not disturb|battery-?saving|power\s*sav)/i.test(actionLower)) {
    actions.push({
      type: 'focus_mode',
      target: /\bbattery|power\b/i.test(lower) ? 'eco_power_saver' : 'dnd_enable',
      label: /\bbattery|power\b/i.test(lower) ? 'Enable battery-saving mode' : 'Enable Focus Mode'
    });
  }

  if (actions.length === 0 && missingInputs.length === 0 && !/\b(notify|notification|alert|suggest)\b/i.test(actionLower)) {
    const requestedOpenMatch = actionTargetText.match(/(?:open|launch|start)\s+(?:the\s+|my\s+)?([A-Za-z0-9 ._+-]{2,60})/i);
    if (requestedOpenMatch) {
      const requestedTarget = requestedOpenMatch[1].trim().replace(/[.!?]+$/, '').trim();
      if (requestedTarget) {
        missingInputs.push({
          key: 'actionApp',
          question: `"${requestedTarget}" was not found among installed applications or supported websites on your device (${primaryDevice?.name || 'host'}), and TriggerX will not invent a path. Reply with its Windows executable path, a website URL (e.g., https://...), or configure it in Devices.`
        });
      }
    }
  }

  if (/\b(notify|notification|alert|suggest)\b/i.test(actionLower) || (actions.length === 0 && missingInputs.length === 0)) {
    actions.push({
      type: 'show_notification',
      target: trigger.type === 'battery_threshold'
        ? `Battery dropped below ${trigger.configuration.batteryLevel}%. Consider enabling Power Saver mode.`
        : `TriggerX executed "${name}".`,
      label: name
    });
  }

  // Ensure automation name agrees accurately with both trigger app and resolved action
  if (
    trigger.type === 'application_opened' &&
    trigger.configuration?.appName &&
    name !== 'Java Development Workspace' &&
    actions.length === 1 &&
    actions[0]?.label
  ) {
    name = `${trigger.configuration.appName} -> ${actions[0].label}`;
  }

  if (actions.length === 0 && missingInputs.length > 0) {
    return {
      intent: 'clarify',
      summary: missingInputs.map((m) => m.question).join(' '),
      missingInputs,
      proposed: {
        name,
        description: prompt.trim().slice(0, 480),
        category,
        enabled: true,
        trigger,
        conditionLogic,
        conditions,
        actions: [],
        deviceId: primaryDevice?.deviceId || null
      }
    };
  }

  const missingNote = missingInputs.length > 0
    ? ` Needed detail: ${missingInputs.map((m) => m.question).join(' ')}`
    : '';
  const extraDetail = webMedia.handled && webMedia.summarySuffix ? ` ${webMedia.summarySuffix}` : '';
  const triggerSubject = trigger.configuration?.appName ? ` (${trigger.configuration.appName})` : '';

  const isDirectCommand =
    trigger.type === 'manual' &&
    !isExplicitAutomationRequest &&
    conditions.length === 0 &&
    missingInputs.length === 0 &&
    actions.length > 0;

  if (isDirectCommand) {
    return {
      intent: 'execute_now',
      summary: `${name}.${extraDetail}`.trim(),
      changes: [],
      missingInputs: [],
      proposed: {
        name,
        description: prompt.trim().slice(0, 480),
        category,
        enabled: true,
        trigger,
        conditionLogic,
        conditions,
        actions,
        deviceId: primaryDevice?.deviceId || null
      }
    };
  }

  return {
    intent: 'create',
    summary: `Create "${name}" triggered by ${trigger.type}${triggerSubject} with ${actions.length} step(s).${extraDetail}${missingNote}`,
    changes: [],
    missingInputs,
    proposed: {
      name,
      description: prompt.trim().slice(0, 480),
      category,
      enabled: true,
      trigger,
      conditionLogic,
      conditions,
      actions,
      deviceId: primaryDevice?.deviceId || null
    }
  };
}

async function tryOptionalLlmInterpret(prompt, context, conversationHistory = [], activeProposal = null) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openAiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openAiKey) return null;

  const existingSummary = context.automations.map((a) => ({
    id: a._id?.toString() || a.id,
    name: a.name,
    enabled: a.enabled,
    paused: Boolean(a.paused),
    trigger: a.trigger,
    actions: (a.actions || []).map((act) => ({ type: act.type, target: act.target, label: act.label }))
  }));

  const contextSnapshot = {
    device: context.primaryDevice ? {
      deviceId: context.primaryDevice.deviceId,
      name: context.primaryDevice.name,
      platform: context.primaryDevice.platform,
      status: context.primaryDevice.status,
      telemetry: context.primaryDevice.telemetry
    } : null,
    configuredPathsAndUrls: context.mergedAppPaths,
    permissions: context.settings?.permissions || {},
    recentFailures: context.recentFailures.slice(0, 5).map((f) => ({
      executionId: f._id?.toString(),
      automationName: f.automationName,
      error: f.error
    })),
    existingAutomations: existingSummary,
    activeDraftProposal: activeProposal || null
  };

  const systemInstruction = `You are TriggerX's context-aware automation architect.
NEVER invent or hardcode placeholder URLs (never output notion.so or guessed docs URLs).
Rules for triggers and web/media commands:
- Extract application_opened / application_closed trigger appName STRICTLY from the trigger clause (e.g., "When I open ChatGPT, open LeetCode" -> appName: "ChatGPT", action: open_url "https://leetcode.com/"; "When I open ChatGPT, launch VS Code" -> appName: "ChatGPT", action: open_app "VS Code"). NEVER default unknown trigger apps to "VS Code"; if a trigger app cannot be resolved in the user's device registry or supported apps/sites, return intent="clarify".
- Imperative commands without an event/schedule trigger ("Open YouTube", "Open VS Code", "Open LeetCode", "Search YouTube for ...", "Play AP Dhillon - Insane") MUST use trigger.type = "manual" with the app/URL in actions (never application_opened).
- For YouTube/Google searches or specific song/video playback ("Play <Artist> - <Song>"), generate a properly URL-encoded open_url search action (e.g. https://www.youtube.com/results?search_query=...) and explicitly note in summary that TriggerX opens browser URLs and cannot automatically start playback.
- If a media/play request is ambiguous (generic "play music", unknown "my favourite song", or an artist without a song like "play an AP Dhillon song"), set intent="clarify" and ask the user which song or query they want instead of guessing.
Return ONLY valid JSON:
{
  "intent": "create" | "edit" | "clarify",
  "targetAutomationId": string | null,
  "summary": string,
  "changes": string[],
  "missingInputs": [{ "key": string, "question": string }],
  "proposed": {
    "name": string,
    "description": string,
    "category": "Productivity"|"Engineering"|"Focus"|"System"|"Meetings"|"Personal"|"General",
    "enabled": boolean,
    "trigger": { "type": string, "configuration": object },
    "conditionLogic": "AND"|"OR",
    "conditions": [{ "field": string, "operator": string, "value": string }],
    "actions": [{ "type": string, "target": string, "label": string, "configuration": object }]
  }
}
Never emit arbitrary shell commands. User Context: ${JSON.stringify(contextSnapshot)}`;

  const historyMessages = (Array.isArray(conversationHistory) ? conversationHistory : [])
    .slice(-8)
    .filter((m) => m && typeof m.text === 'string')
    .map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.text.slice(0, 400) }));

  try {
    if (openAiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openAiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            ...historyMessages,
            { role: 'user', content: prompt }
          ],
          temperature: 0.1
        }),
        signal: AbortSignal.timeout(12000)
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const raw = data?.choices?.[0]?.message?.content;
      return raw ? JSON.parse(raw) : null;
    }

    if (geminiKey) {
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const historyText = historyMessages.map((h) => `${h.role}: ${h.content}`).join('\n');
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\n${historyText}\nuser: ${prompt}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
          }),
          signal: AbortSignal.timeout(12000)
        }
      );
      if (!resp.ok) return null;
      const data = await resp.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return raw ? JSON.parse(raw) : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function interpretAutomationPrompt({
  userId,
  prompt,
  conversationHistory = [],
  activeProposal = null,
  lastReferencedId = null
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt || cleanPrompt.length > 1000) {
    throw new Error('Prompt must be between 1 and 1000 characters.');
  }

  const providerStatus = getAiProviderStatus();
  const context = await loadUserAiContext(userId);

  // Check diagnostics, list, explain, and lifecycle manage commands first
  const directCommand = detectQueryOrManageIntent(cleanPrompt, context, lastReferencedId);
  if (directCommand) {
    return {
      provider: providerStatus.activeMode,
      providerStatus,
      ...directCommand
    };
  }

  let interpreted = await tryOptionalLlmInterpret(cleanPrompt, context, conversationHistory, activeProposal);
  let provider = interpreted ? providerStatus.activeMode : 'deterministic-nlp';

  if (!interpreted) {
    const followUp = detectFollowUpDraftRefinement(cleanPrompt, activeProposal, context, conversationHistory);
    if (followUp) {
      interpreted = followUp;
    } else {
      const editResult = detectEditIntent(cleanPrompt, context.automations);
      if (editResult?.error) {
        return {
          provider,
          providerStatus,
          intent: 'error',
          error: editResult.error
        };
      }
      interpreted = editResult || deterministicInterpretCreate(cleanPrompt, context);
    }
    provider = 'deterministic-nlp';
  }

  if (interpreted.intent === 'clarify') {
    return {
      provider,
      providerStatus,
      intent: 'clarify',
      summary: interpreted.summary,
      missingInputs: interpreted.missingInputs || [],
      proposedAutomation: interpreted.proposed || activeProposal || null,
      validationErrors: [],
      contextWarnings: [],
      requiresApproval: false,
      sensitiveActions: []
    };
  }

  const validated = await validateAndAnnotateAutomation(userId, interpreted.proposed, context);
  if (interpreted.intent === 'execute_now') {
    if (validated.validationErrors.length > 0) {
      return {
        provider,
        providerStatus,
        intent: 'error',
        error: validated.validationErrors.join(' ')
      };
    }
    return {
      provider,
      providerStatus,
      intent: 'execute_now',
      executionMode: validated.requiresApproval ? 'confirm_required' : 'auto',
      commandName: validated.automation.name,
      targetAutomationId: null,
      targetAutomationName: null,
      summary: interpreted.summary || `Execute "${validated.automation.name}".`,
      changes: [],
      missingInputs: [],
      actions: validated.automation.actions,
      proposedAutomation: null,
      validationErrors: [],
      contextWarnings: validated.contextWarnings,
      requiresApproval: validated.requiresApproval,
      sensitiveActions: validated.sensitiveActions
    };
  }

  return {
    provider,
    providerStatus,
    intent: interpreted.intent || 'create',
    targetAutomationId: interpreted.targetAutomationId || null,
    targetAutomationName: interpreted.targetAutomationName || null,
    summary: interpreted.summary || `Generated workflow "${validated.automation.name}".`,
    changes: Array.isArray(interpreted.changes) ? interpreted.changes : [],
    missingInputs: interpreted.missingInputs || [],
    proposedAutomation: validated.automation,
    validationErrors: validated.validationErrors,
    contextWarnings: validated.contextWarnings,
    requiresApproval: validated.requiresApproval,
    sensitiveActions: validated.sensitiveActions
  };
}
