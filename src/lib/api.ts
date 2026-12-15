import {
  Automation,
  AutomationCategory,
  AutomationCondition,
  ConditionGroup,
  DeviceRoutingMode,
  ActivityEvent,
  CreateAutomationFormData,
  TriggerCategory,
  ActionType,
  ActionItem,
  ExecutionRecord,
  ExecutionStats,
  InAppNotification,
  DeviceInfo,
  AnalyticsResponse,
  PatternRecommendationItem,
  AiDirectExecutionResult,
  AiInterpretResult,
  AuditLogEntry,
  CalendarEventItem
} from '../types';

const API_URL_STORAGE_KEY = 'triggerx_api_url';
const API_URL_EXPLICIT_KEY = 'triggerx_api_url_explicit';
let inMemoryRuntimeApiUrl: string | null = null;

function isLoopbackApiUrl(rawUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(rawUrl || '').trim());
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Backend server URL must start with http:// or https://.');
  }
  const clean = parsed.toString().replace(/\/+$/, '');
  return clean.endsWith('/api') ? clean : `${clean}/api`;
}

export function getApiBaseUrl(): string {
  if (inMemoryRuntimeApiUrl) {
    return inMemoryRuntimeApiUrl;
  }

  const bakedEnvUrl = import.meta.env.VITE_API_URL
    ? String(import.meta.env.VITE_API_URL).trim().replace(/\/$/, '')
    : '';
  const hasCloudBakedUrl = Boolean(bakedEnvUrl && !isLoopbackApiUrl(bakedEnvUrl));

  if (typeof window !== 'undefined') {
    const desktopOverride = window.localStorage.getItem(API_URL_STORAGE_KEY);
    const isExplicit = window.localStorage.getItem(API_URL_EXPLICIT_KEY) === '1';
    if (desktopOverride && /^https?:\/\//i.test(desktopOverride.trim())) {
      const normalizedStored = desktopOverride.trim().replace(/\/$/, '');
      if (hasCloudBakedUrl && isLoopbackApiUrl(normalizedStored) && !isExplicit) {
        try {
          window.localStorage.removeItem(API_URL_STORAGE_KEY);
        } catch {
          // ignore
        }
      } else {
        return normalizedStored;
      }
    }
  }
  if (bakedEnvUrl) {
    return bakedEnvUrl;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isDesktopOrDevLoopback =
      window.triggerxDesktop?.isDesktopApp ||
      host === 'localhost' ||
      host === '127.0.0.1';
    if (!isDesktopOrDevLoopback && /^https?:$/i.test(window.location.protocol)) {
      return `${window.location.origin}/api`;
    }
  }
  return 'http://127.0.0.1:5001/api';
}

export async function hydrateRuntimeServerUrl(): Promise<string> {
  if (typeof window !== 'undefined' && window.triggerxDesktop?.getServerUrl) {
    try {
      const res = await window.triggerxDesktop.getServerUrl();
      if (res?.apiUrl && /^https?:\/\//i.test(res.apiUrl.trim())) {
        const clean = res.apiUrl.trim().replace(/\/$/, '');
        inMemoryRuntimeApiUrl = clean;
        try {
          window.localStorage.setItem(API_URL_STORAGE_KEY, clean);
          window.localStorage.setItem(API_URL_EXPLICIT_KEY, '1');
        } catch {
          // ignore
        }
        return clean;
      }
    } catch {
      // ignore Electron IPC lookup error
    }
  }
  return getApiBaseUrl();
}

export async function setRuntimeApiUrl(rawUrl: string): Promise<string> {
  const clean = normalizeApiBaseUrl(rawUrl);
  inMemoryRuntimeApiUrl = clean;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(API_URL_STORAGE_KEY, clean);
      window.localStorage.setItem(API_URL_EXPLICIT_KEY, '1');
    } catch {
      // ignore
    }
    if (window.triggerxDesktop?.setServerUrl) {
      await window.triggerxDesktop.setServerUrl(clean).catch(() => {});
    }
  }
  return clean;
}

export async function clearRuntimeApiUrl(): Promise<string> {
  inMemoryRuntimeApiUrl = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(API_URL_STORAGE_KEY);
      window.localStorage.removeItem(API_URL_EXPLICIT_KEY);
    } catch {
      // ignore
    }
    if (window.triggerxDesktop?.setServerUrl) {
      await window.triggerxDesktop.setServerUrl('').catch(() => {});
    }
  }
  return getApiBaseUrl();
}

export async function probeServerHealth(rawUrl?: string): Promise<{
  ok: boolean;
  apiUrl: string;
  latencyMs: number;
  database: string;
  status: string;
  error?: string;
}> {
  const apiUrl = rawUrl ? normalizeApiBaseUrl(rawUrl) : getApiBaseUrl();
  const startedAt = performance.now();
  try {
    const resp = await fetch(`${apiUrl}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(7000)
    });
    const latencyMs = Math.round(performance.now() - startedAt);
    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.success) {
      return {
        ok: false,
        apiUrl,
        latencyMs,
        database: json?.data?.database || 'unknown',
        status: json?.data?.status || `http_${resp.status}`,
        error: json?.error?.message || `Server returned HTTP ${resp.status}.`
      };
    }
    return {
      ok: true,
      apiUrl,
      latencyMs,
      database: json?.data?.database || 'connected',
      status: json?.data?.status || 'ok'
    };
  } catch (err: any) {
    return {
      ok: false,
      apiUrl,
      latencyMs: Math.round(performance.now() - startedAt),
      database: 'unknown',
      status: 'unreachable',
      error: err?.name === 'TimeoutError'
        ? `Timed out connecting to ${apiUrl}. Check the URL or wait for cloud backend wake-up.`
        : `Cannot reach ${apiUrl}. Verify the backend address and HTTPS availability.`
    };
  }
}

export const API_BASE_URL = getApiBaseUrl();

const AUTH_TOKEN_STORAGE_KEY = 'triggerx_session_token';
let inMemoryAuthToken: string | null = null;

export function getStoredAuthToken(): string | null {
  if (inMemoryAuthToken) return inMemoryAuthToken;
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (token && token.trim()) {
      inMemoryAuthToken = token.trim();
      return inMemoryAuthToken;
    }
  } catch {
    // ignore storage restriction
  }
  return null;
}

export async function hydrateStoredAuthToken(): Promise<string | null> {
  const existing = getStoredAuthToken();
  if (existing) return existing;
  if (typeof window !== 'undefined' && window.triggerxDesktop?.getSessionToken) {
    try {
      const token = await window.triggerxDesktop.getSessionToken();
      if (token && token.trim()) {
        inMemoryAuthToken = token.trim();
        try {
          window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, inMemoryAuthToken);
        } catch {
          // ignore
        }
        return inMemoryAuthToken;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export async function setStoredAuthToken(token: string | null | undefined): Promise<void> {
  if (!token || typeof token !== 'string' || !token.trim()) {
    await clearStoredAuthToken();
    return;
  }
  const clean = token.trim();
  inMemoryAuthToken = clean;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, clean);
    } catch {
      // ignore storage restriction
    }
    if (window.triggerxDesktop?.setSessionToken) {
      try {
        await window.triggerxDesktop.setSessionToken(clean);
      } catch {
        // ignore
      }
    }
  }
}

export async function clearStoredAuthToken(): Promise<void> {
  inMemoryAuthToken = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage restriction
    }
    if (window.triggerxDesktop?.clearSessionToken) {
      try {
        await window.triggerxDesktop.clearSessionToken();
      } catch {
        // ignore
      }
    }
  }
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
}

export interface BackendAutomation {
  id: string;
  _id?: string;
  name: string;
  description: string;
  category: AutomationCategory;
  enabled: boolean;
  paused?: boolean;
  status?: 'active' | 'paused';
  trigger: {
    type: string;
    configuration?: Record<string, any>;
  };
  conditionLogic?: 'AND' | 'OR';
  conditions?: AutomationCondition[];
  conditionGroups?: ConditionGroup[];
  actions: Array<{
    id?: string;
    _id?: string;
    type: string;
    target: string;
    label?: string;
    order?: number;
    delayMs?: number;
    onError?: 'stop' | 'continue';
    retryCount?: number;
    retryDelayMs?: number;
    requiresConsent?: boolean;
    consentGranted?: boolean;
    condition?: AutomationCondition | null;
    configuration?: Record<string, unknown>;
  }>;
  priority?: number;
  cooldownSeconds?: number;
  allowConcurrent?: boolean;
  executionLimit?: {
    maxTotal?: number | null;
    maxPerHour?: number | null;
    maxPerDay?: number | null;
  };
  estimatedMinutesSaved?: number;
  deviceId?: string | null;
  deviceRoutingMode?: DeviceRoutingMode;
  syncVersion?: number;
  errorState?: {
    hasError: boolean;
    lastError: string;
    lastErrorAt?: string | null;
  };
  runCount: number;
  lastRunAt: string | null;
  successRate?: number;
  createdAt: string;
  updatedAt: string;
}

export interface BackendActivity {
  id: string;
  _id?: string;
  automationId?: string | null;
  automationName: string;
  status: 'success' | 'failed' | 'skipped' | 'warning';
  message: string;
  durationMs: number;
  triggerSource?: string;
  createdAt: string;
  metadata?: {
    isDemo?: boolean;
    executionStatus?: BackendExecution['status'];
    actionsDispatched?: number;
    actionResults?: NonNullable<ActivityEvent['actionResults']>;
    stepLogs?: Array<{ time: string; message: string; level: 'info' | 'warn' | 'error' }>;
    [key: string]: any;
  };
}

export interface BackendExecution {
  _id: string;
  id?: string;
  automationId: string;
  automationName?: string;
  deviceId?: string;
  status: ExecutionRecord['status'];
  triggerType: string;
  triggerSource?: string;
  triggeredAt?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  retryCount?: number;
  retriedFromExecutionId?: string | null;
  actionResults: Array<{
    actionId: string;
    type: string;
    order: number;
    status: ExecutionRecord['actionResults'][number]['status'];
    attempts?: number;
    startedAt?: string | null;
    completedAt?: string | null;
    durationMs?: number;
    result?: string;
    error?: string;
    metadata?: Record<string, any>;
  }>;
  logs: Array<{ at: string; level: 'info' | 'warn' | 'error'; message: string }>;
  triggerContext?: Record<string, any>;
  error?: string;
}

export interface BackendNotification {
  _id: string;
  id?: string;
  title: string;
  message: string;
  category?: InAppNotification['category'];
  severity?: InAppNotification['severity'];
  deviceId?: string | null;
  actionUrl?: string;
  readAt?: string | null;
  createdAt: string;
}

export interface BackendUserSettings {
  id?: string;
  workspaceName: string;
  userName: string;
  userEmail: string;
  timezone: string;
  globalPaused?: boolean;
  emergencyStoppedAt?: string | null;
  activityTrackingEnabled?: boolean;
  startupEnabled?: boolean;
  notificationsEnabled: boolean;
  successNotifications: boolean;
  failureNotifications: boolean;
  deviceNotifications?: boolean;
  recommendationNotifications?: boolean;
  soundEffects: boolean;
  desktopBanners: boolean;
  uiMode?: 'simple' | 'advanced';
  permissions?: {
    accessibility: boolean;
    fileSystem: boolean;
    network: boolean;
    processControl?: boolean;
    docker?: boolean;
    calendar?: boolean;
    shellExecution?: boolean;
    emailSending?: boolean;
  };
  appPaths?: Record<string, string>;
  calendarIcsUrl?: string;
  calendarEvents?: CalendarEventItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface BrowserPushSubscriptionPayload {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface BackendPushConfiguration {
  configured: boolean;
  publicKey: string | null;
}

export interface DeviceTriggerEvent {
  triggerType: string;
  eventId: string;
  deviceId?: string;
  event: Record<string, any>;
}

export interface DeviceTriggerEventResult {
  matched: number;
  queued: number;
  duplicates: number;
  skipped: number;
  paused?: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  unreadCount?: number;
  message?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

export function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return 'Never';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return 'Never';

  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDays = Math.floor(diffHour / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function mapBackendTriggerToCategory(type: string): TriggerCategory {
  switch (type) {
    case 'time_based': return 'Time-based';
    case 'application_opened': return 'Application opened';
    case 'application_closed': return 'Application closed';
    case 'application_focused': return 'Application focused';
    case 'application_unfocused': return 'Application unfocused';
    case 'battery_threshold': return 'Battery threshold';
    case 'battery_changed': return 'Battery changed';
    case 'battery_low': return 'Battery low';
    case 'battery_charging': return 'Battery charging';
    case 'battery_discharging': return 'Battery discharging';
    case 'network_changed': return 'Network changed';
    case 'network_connected': return 'Network connected';
    case 'network_disconnected': return 'Network disconnected';
    case 'wifi_connected': return 'Wi-Fi connected';
    case 'calendar_approaching': return 'Calendar approaching';
    case 'system_startup': return 'System startup';
    case 'user_idle': return 'User idle';
    case 'system_lock': return 'System lock';
    case 'webhook': return 'Webhook';
    case 'custom_event': return 'Custom event';
    case 'workflow_failed': return 'Workflow failed';
    case 'manual':
    default:
      return 'Manual trigger';
  }
}

export function mapCategoryToBackendTrigger(category: TriggerCategory): string {
  switch (category) {
    case 'Time-based': return 'time_based';
    case 'Application opened': return 'application_opened';
    case 'Application closed': return 'application_closed';
    case 'Application focused': return 'application_focused';
    case 'Application unfocused': return 'application_unfocused';
    case 'Battery threshold': return 'battery_threshold';
    case 'Battery changed': return 'battery_changed';
    case 'Battery low': return 'battery_low';
    case 'Battery charging': return 'battery_charging';
    case 'Battery discharging': return 'battery_discharging';
    case 'Network changed': return 'network_changed';
    case 'Network connected': return 'network_connected';
    case 'Network disconnected': return 'network_disconnected';
    case 'Wi-Fi connected': return 'wifi_connected';
    case 'Calendar approaching': return 'calendar_approaching';
    case 'System startup': return 'system_startup';
    case 'User idle': return 'user_idle';
    case 'System lock': return 'system_lock';
    case 'Webhook': return 'webhook';
    case 'Custom event': return 'custom_event';
    case 'Workflow failed': return 'workflow_failed';
    case 'Manual trigger':
    default:
      return 'manual';
  }
}

export function mapBackendActionType(type: string): ActionType {
  switch (type) {
    case 'open_url': return 'Open a URL';
    case 'open_app': return 'Open an application';
    case 'close_app': return 'Close an application';
    case 'open_folder': return 'Open a folder';
    case 'open_file': return 'Open a file';
    case 'check_app_running': return 'Check if app is running';
    case 'show_notification': return 'Show a notification';
    case 'focus_mode': return 'Enable Focus Mode';
    case 'send_email': return 'Send an email';
    case 'http_request': return 'Make an HTTP request';
    case 'docker_control': return 'Docker control';
    case 'wait_for_port': return 'Wait for port';
    case 'delay': return 'Delay';
    case 'shell_command': return 'Run shell command';
    case 'if_condition': return 'Conditional branch';
    default:
      return 'Show a notification';
  }
}

export function mapFrontendActionType(type: ActionType): string {
  switch (type) {
    case 'Open a URL': return 'open_url';
    case 'Open an application': return 'open_app';
    case 'Close an application': return 'close_app';
    case 'Open a folder': return 'open_folder';
    case 'Open a file': return 'open_file';
    case 'Check if app is running': return 'check_app_running';
    case 'Show a notification': return 'show_notification';
    case 'Enable Focus Mode': return 'focus_mode';
    case 'Send an email': return 'send_email';
    case 'Make an HTTP request': return 'http_request';
    case 'Docker control': return 'docker_control';
    case 'Wait for port': return 'wait_for_port';
    case 'Delay': return 'delay';
    case 'Run shell command': return 'shell_command';
    case 'Conditional branch': return 'if_condition';
    default:
      return 'show_notification';
  }
}

export function computeTriggerDetail(type: string, config?: Record<string, any>): string {
  if (!config) return mapBackendTriggerToCategory(type);

  if (type === 'time_based' || type === 'Time-based') {
    return config.time ? `At ${config.time}` : 'Scheduled daily';
  }
  if (type === 'application_opened' || type === 'Application opened') {
    return config.appName ? `${config.appName} opened` : 'TriggerX / app opened';
  }
  if (type === 'application_closed' || type === 'Application closed') {
    return config.appName ? `${config.appName} closed` : 'Application closed';
  }
  if (type === 'application_focused' || type === 'Application focused') {
    return config.appName ? `${config.appName} active` : 'Foreground window changed';
  }
  if (type === 'battery_threshold' || type === 'Battery threshold') {
    return config.batteryLevel ? `Battery falls below ${config.batteryLevel}%` : 'Battery threshold';
  }
  if (type === 'battery_charging' || type === 'Battery charging') {
    return config.chargingState === 'charging'
      ? 'Charger connected'
      : config.chargingState === 'discharging'
        ? 'Charger disconnected'
        : 'Charging state changed';
  }
  if (type === 'network_changed' || type === 'Network changed') {
    if (config.networkState === 'online') return 'Connection becomes online';
    if (config.networkState === 'offline') return 'Connection becomes offline';
    if (config.networkState === 'any') return 'Any network state change';
    return 'Network connection changed';
  }
  if (type === 'network_disconnected' || type === 'Network disconnected') {
    return 'Network disconnected';
  }
  if (type === 'wifi_connected' || type === 'Wi-Fi connected') {
    return config.wifiSsid ? `Wi-Fi SSID: ${config.wifiSsid}` : 'Any Wi-Fi connected';
  }
  if (type === 'calendar_approaching' || type === 'Calendar approaching') {
    const mins = config.minutesBefore || 5;
    return config.tag ? `${mins}m before #${config.tag}` : `${mins}m before calendar event`;
  }
  if (type === 'system_startup' || type === 'System startup') {
    return 'On system / agent startup';
  }
  if (type === 'user_idle' || type === 'User idle') {
    const mins = Math.round((config.idleSeconds || 300) / 60);
    return `Idle for ${mins} min(s)`;
  }
  if (type === 'system_lock' || type === 'System lock') {
    return config.lockState ? `Session ${config.lockState}` : 'Lock / unlock event';
  }
  if (type === 'manual' || type === 'Manual trigger') {
    return config.shortcut ? `Shortcut: ${config.shortcut}` : 'Manual dispatch (Dashboard)';
  }
  if (type === 'webhook' || type === 'Webhook') {
    return 'Authenticated webhook event';
  }
  if (type === 'custom_event' || type === 'Custom event') {
    return config.eventName ? `Event: ${config.eventName}` : 'Custom app event';
  }
  if (type === 'workflow_failed' || type === 'Workflow failed') {
    return config.automationName ? `When "${config.automationName}" fails` : 'When any workflow fails';
  }

  return 'Configured trigger';
}

export function toFrontendAutomation(raw: BackendAutomation): Automation {
  const triggerType = mapBackendTriggerToCategory(raw.trigger?.type || 'manual');
  const triggerDetail = computeTriggerDetail(raw.trigger?.type, raw.trigger?.configuration);

  const mapNestedActionsToFrontend = (list?: any[]): ActionItem[] | undefined =>
    Array.isArray(list)
      ? list.map((sub, i) => ({
          id: sub.id || sub._id || `nested-${i}`,
          type: mapBackendActionType(sub.type),
          target: sub.target || '',
          label: sub.label || '',
          delayMs: sub.delayMs || 0,
          onError: sub.onError || 'stop',
          retryCount: sub.retryCount || 0,
          retryDelayMs: sub.retryDelayMs || 1000,
          requiresConsent: Boolean(sub.requiresConsent),
          consentGranted: Boolean(sub.consentGranted),
          configuration: (sub.configuration as ActionItem['configuration']) || {}
        }))
      : undefined;

  const actions: ActionItem[] = (raw.actions || []).map((act, index) => {
    const rawCfg = (act.configuration || {}) as Record<string, any>;
    const cfg: ActionItem['configuration'] = {
      ...rawCfg,
      ...(rawCfg.thenActions ? { thenActions: mapNestedActionsToFrontend(rawCfg.thenActions) } : {}),
      ...(rawCfg.elseActions ? { elseActions: mapNestedActionsToFrontend(rawCfg.elseActions) } : {})
    };
    return {
      id: act.id || act._id || `act-${index}`,
      type: mapBackendActionType(act.type),
      target: act.target || '',
      label: act.label || '',
      delayMs: act.delayMs || 0,
      onError: act.onError || 'stop',
      retryCount: act.retryCount || 0,
      retryDelayMs: act.retryDelayMs || 1000,
      requiresConsent: Boolean(act.requiresConsent),
      consentGranted: Boolean(act.consentGranted),
      condition: act.condition || null,
      configuration: cfg
    };
  });

  return {
    id: raw.id || raw._id || '',
    name: raw.name,
    description: raw.description || '',
    category: raw.category || 'Productivity',
    status: raw.enabled && !raw.paused ? 'active' : 'paused',
    enabled: Boolean(raw.enabled),
    paused: Boolean(raw.paused),
    triggerType,
    triggerConfig: raw.trigger?.configuration || {},
    triggerDetail,
    conditionLogic: raw.conditionLogic || 'AND',
    conditions: raw.conditions || [],
    conditionGroups: raw.conditionGroups || [],
    actions,
    priority: raw.priority ?? 5,
    cooldownSeconds: raw.cooldownSeconds ?? 0,
    allowConcurrent: Boolean(raw.allowConcurrent),
    executionLimit: raw.executionLimit,
    estimatedMinutesSaved: raw.estimatedMinutesSaved ?? 5,
    deviceId: raw.deviceId ?? null,
    deviceRoutingMode: raw.deviceId ? 'specific' : (raw.deviceRoutingMode || 'recent_online'),
    syncVersion: raw.syncVersion ?? 1,
    errorState: raw.errorState,
    lastRun: formatRelativeTime(raw.lastRunAt),
    runsCount: raw.runCount || 0,
    successRate: typeof raw.successRate === 'number' ? raw.successRate : 100
  };
}

export function toFrontendActivity(raw: BackendActivity): ActivityEvent {
  const statusMap: Record<string, ActivityEvent['status']> = {
    success: 'success',
    failed: 'error',
    skipped: 'warning',
    warning: 'warning'
  };

  return {
    id: raw.id || raw._id || `act-${Date.now()}`,
    executionId: raw.metadata?.executionId ? String(raw.metadata.executionId) : undefined,
    deviceId: raw.metadata?.deviceId ? String(raw.metadata.deviceId) : undefined,
    automationId: raw.automationId ? String(raw.automationId) : '',
    automationName: raw.automationName || 'Automated Routine',
    status: statusMap[raw.status] || 'queued',
    timestamp: formatRelativeTime(raw.createdAt),
    createdAt: raw.createdAt || undefined,
    duration: `${raw.durationMs || 0}ms`,
    details: raw.metadata?.isDemo ? `Legacy simulated demo: ${raw.message}` : raw.message,
    triggerSource: raw.triggerSource || 'System',
    isLegacyDemo: Boolean(raw.metadata?.isDemo),
    actionsCount: raw.metadata?.actionsDispatched || 1,
    executionStatus: raw.metadata?.executionStatus,
    actionResults: raw.metadata?.actionResults || [],
    logs: raw.metadata?.stepLogs || [
      { time: '00:00.001', message: raw.message, level: 'info' }
    ]
  };
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(options.headers || {})
  });
  const token = getStoredAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      cache: options.cache ?? 'no-store'
    });
  } catch (err: any) {
    const errorMsg =
      err.message === 'Failed to fetch'
        ? `Cannot connect to TriggerX API at ${baseUrl}. Ensure the backend server is reachable.`
        : err.message || 'Network request failed';
    throw new Error(errorMsg);
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Server returned HTTP ${response.status} with non-JSON response.`);
  }

  if (!response.ok || (data && data.success === false)) {
    if (response.status === 401) {
      void clearStoredAuthToken();
      if (!endpoint.startsWith('/auth/')) {
        window.dispatchEvent(new Event('triggerx:session-expired'));
      }
    }
    const errorMessage =
      data?.error?.message ||
      data?.message ||
      `Request failed with HTTP status ${response.status}`;
    const error = new Error(errorMessage);
    (error as any).code = data?.error?.code || 'API_ERROR';
    (error as any).status = response.status;
    (error as any).details = data?.error?.details;
    throw error;
  }

  return data as T;
}

function serializeBackendAction(act: ActionItem, idx: number): Record<string, any> {
  const type = mapFrontendActionType(act.type);
  let target = (act.target || '').trim();
  if (type === 'open_url' && target && !target.startsWith('http://') && !target.startsWith('https://')) {
    target = `https://${target}`;
  }
  const rawConfig = (act.configuration || {}) as Record<string, any>;
  const configuration: Record<string, any> = { ...rawConfig };
  if (Array.isArray(rawConfig.thenActions)) {
    configuration.thenActions = rawConfig.thenActions
      .filter((sub: ActionItem) => sub && sub.target?.trim())
      .map((sub: ActionItem, subIdx: number) => serializeBackendAction(sub, subIdx));
  }
  if (Array.isArray(rawConfig.elseActions)) {
    configuration.elseActions = rawConfig.elseActions
      .filter((sub: ActionItem) => sub && sub.target?.trim())
      .map((sub: ActionItem, subIdx: number) => serializeBackendAction(sub, subIdx));
  }

  return {
    type,
    target,
    label: act.type === 'Send an email' ? act.label?.trim() || '' : act.label || act.target,
    order: idx,
    delayMs: act.delayMs || 0,
    onError: act.onError || 'stop',
    retryCount: act.retryCount || 0,
    retryDelayMs: act.retryDelayMs || 1000,
    consentGranted: Boolean(act.consentGranted),
    condition: act.condition?.field ? act.condition : null,
    configuration
  };
}

function toBackendAutomationPayload(input: CreateAutomationFormData) {
  const formattedActions = input.actions.map((act, idx) => serializeBackendAction(act, idx));

  return {
    name: input.name.trim(),
    description: input.description?.trim() || '',
    category: input.category || 'Productivity',
    enabled: input.enabled ?? true,
    trigger: {
      type: mapCategoryToBackendTrigger(input.triggerType),
      configuration: input.triggerConfig || {}
    },
    conditionLogic: input.conditionLogic || 'AND',
    conditions: (input.conditions || []).filter((c) => c.field?.trim()),
    conditionGroups: (input.conditionGroups || [])
      .map((g) => ({
        logic: g.logic || 'AND',
        conditions: (g.conditions || []).filter((c) => c.field?.trim())
      }))
      .filter((g) => g.conditions.length > 0),
    priority: input.priority ?? 5,
    cooldownSeconds: input.cooldownSeconds ?? 0,
    allowConcurrent: Boolean(input.allowConcurrent),
    ...(input.executionLimit ? { executionLimit: input.executionLimit } : {}),
    estimatedMinutesSaved: input.estimatedMinutesSaved ?? 5,
    deviceId: input.deviceId || null,
    deviceRoutingMode: input.deviceId
      ? 'specific'
      : (input.deviceRoutingMode || 'recent_online'),
    ...(typeof input.baseSyncVersion === 'number' ? { baseSyncVersion: input.baseSyncVersion } : {}),
    actions: formattedActions.length > 0 ? formattedActions : [
      { type: 'show_notification', target: 'Workflow execution triggered' }
    ],
    ...(input.webhookSecret?.trim() ? { webhookSecret: input.webhookSecret.trim() } : {})
  };
}

function toFrontendExecution(raw: BackendExecution): ExecutionRecord {
  const startedAtMs = raw.startedAt ? new Date(raw.startedAt).getTime() : null;
  return {
    id: raw.id || raw._id,
    automationId: String(raw.automationId),
    automationName: raw.automationName,
    deviceId: raw.deviceId,
    status: raw.status,
    triggerType: raw.triggerType,
    triggerSource: raw.triggerSource,
    triggeredAt: raw.triggeredAt,
    startedAt: raw.startedAt,
    endedAt: raw.completedAt,
    durationMs: raw.durationMs,
    retryCount: raw.retryCount ?? 0,
    retriedFromExecutionId: raw.retriedFromExecutionId ?? null,
    actionResults: (raw.actionResults || []).map((action) => ({
      actionIndex: action.order,
      actionType: action.type,
      status: action.status,
      attempts: action.attempts,
      startedAt: action.startedAt,
      completedAt: action.completedAt,
      durationMs: action.durationMs,
      result: action.result,
      error: action.error,
      metadata: action.metadata
    })),
    logs: (raw.logs || []).map((log) => ({
      time: `${startedAtMs === null ? 0 : Math.max(0, new Date(log.at).getTime() - startedAtMs)}ms`,
      message: log.message,
      level: log.level
    })),
    triggerContext: raw.triggerContext || {},
    error: raw.error
  };
}

function toFrontendNotification(raw: BackendNotification): InAppNotification {
  return {
    id: raw.id || raw._id,
    title: raw.title,
    message: raw.message,
    category: raw.category || 'system',
    severity: raw.severity || 'info',
    deviceId: raw.deviceId ?? null,
    actionUrl: raw.actionUrl || '',
    readAt: raw.readAt,
    createdAt: raw.createdAt
  };
}

export const api = {
  async signup(input: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }): Promise<AuthUser> {
    await clearStoredAuthToken();
    const res = await request<ApiResponse<{ user: AuthUser; token?: string }>>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input)
    });
    if (res.data.token) {
      await setStoredAuthToken(res.data.token);
    }
    return res.data.user;
  },

  async login(input: { email: string; password: string }): Promise<AuthUser> {
    await clearStoredAuthToken();
    const res = await request<ApiResponse<{ user: AuthUser; token?: string }>>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input)
    });
    if (res.data.token) {
      await setStoredAuthToken(res.data.token);
    }
    return res.data.user;
  },

  async getCurrentUser(): Promise<AuthUser> {
    const res = await request<ApiResponse<{ user: AuthUser }>>('/auth/me');
    return res.data.user;
  },

  async logout(): Promise<void> {
    try {
      await request<ApiResponse<null>>('/auth/logout', { method: 'POST' });
    } finally {
      await clearStoredAuthToken();
    }
  },

  async logoutAll(): Promise<void> {
    try {
      await request<ApiResponse<null>>('/auth/logout-all', { method: 'POST' });
    } finally {
      await clearStoredAuthToken();
    }
  },

  async getHealth(): Promise<{ status: string; database: string; timestamp: string }> {
    const res = await request<ApiResponse<{ status: string; database: string; timestamp: string }>>('/health');
    return res.data;
  },

  async getAutomations(params?: {
    search?: string;
    enabled?: boolean;
    triggerType?: string;
    category?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: Automation[]; raw: BackendAutomation[]; pagination?: any }> {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.enabled !== undefined) query.append('enabled', String(params.enabled));
    if (params?.triggerType) query.append('triggerType', params.triggerType);
    if (params?.category && params.category !== 'All') query.append('category', params.category);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));

    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await request<ApiResponse<BackendAutomation[]>>(`/automations${qs}`);

    return {
      items: res.data.map(toFrontendAutomation),
      raw: res.data,
      pagination: res.pagination
    };
  },

  async getAutomation(id: string): Promise<Automation> {
    const res = await request<ApiResponse<BackendAutomation>>(`/automations/${id}`);
    return toFrontendAutomation(res.data);
  },

  async createAutomation(input: CreateAutomationFormData): Promise<Automation> {
    const payload = toBackendAutomationPayload(input);
    const res = await request<ApiResponse<BackendAutomation>>('/automations', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return toFrontendAutomation(res.data);
  },

  async updateAutomation(
    id: string,
    updates: Partial<BackendAutomation> | CreateAutomationFormData
  ): Promise<Automation> {
    const payload = 'triggerType' in updates ? toBackendAutomationPayload(updates) : updates;
    const res = await request<ApiResponse<BackendAutomation>>(`/automations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    return toFrontendAutomation(res.data);
  },

  async toggleAutomationEnabled(id: string, enabled: boolean): Promise<Automation> {
    return this.updateAutomation(id, { enabled });
  },

  async deleteAutomation(id: string): Promise<{ id: string }> {
    const res = await request<ApiResponse<{ id: string }>>(`/automations/${id}`, {
      method: 'DELETE'
    });
    return res.data;
  },

  async duplicateAutomation(id: string): Promise<Automation> {
    const res = await request<ApiResponse<BackendAutomation>>(`/automations/${id}/duplicate`, {
      method: 'POST'
    });
    return toFrontendAutomation(res.data);
  },

  async pauseAutomation(id: string): Promise<Automation> {
    const res = await request<ApiResponse<BackendAutomation>>(`/automations/${id}/pause`, {
      method: 'POST'
    });
    return toFrontendAutomation(res.data);
  },

  async resumeAutomation(id: string): Promise<Automation> {
    const res = await request<ApiResponse<BackendAutomation>>(`/automations/${id}/resume`, {
      method: 'POST'
    });
    return toFrontendAutomation(res.data);
  },

  async runAutomation(id: string, deviceId?: string): Promise<ExecutionRecord> {
    const res = await request<ApiResponse<{ execution: BackendExecution; duplicate: boolean }>>(
      `/automations/${id}/run`,
      {
        method: 'POST',
        ...(deviceId ? { body: JSON.stringify({ deviceId }) } : {})
      }
    );
    return toFrontendExecution(res.data.execution);
  },

  async getExecutions(params?: {
    automationId?: string;
    status?: string;
    deviceId?: string;
    limit?: number;
  }): Promise<ExecutionRecord[]> {
    const query = new URLSearchParams();
    if (params?.automationId) query.append('automationId', params.automationId);
    if (params?.status) query.append('status', params.status);
    if (params?.deviceId) query.append('deviceId', params.deviceId);
    if (params?.limit) query.append('limit', String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await request<ApiResponse<BackendExecution[]>>(`/executions${qs}`);
    return res.data.map(toFrontendExecution);
  },

  async getExecution(id: string): Promise<ExecutionRecord> {
    const res = await request<ApiResponse<BackendExecution>>(`/executions/${id}`);
    return toFrontendExecution(res.data);
  },

  async cancelExecution(id: string): Promise<ExecutionRecord> {
    const res = await request<ApiResponse<BackendExecution>>(`/executions/${id}/cancel`, {
      method: 'POST'
    });
    return toFrontendExecution(res.data);
  },

  async retryExecution(id: string): Promise<ExecutionRecord> {
    const res = await request<ApiResponse<{ execution: BackendExecution; duplicate: boolean }>>(
      `/executions/${id}/retry`,
      { method: 'POST' }
    );
    return toFrontendExecution(res.data.execution);
  },

  async getExecutionStats(): Promise<ExecutionStats> {
    const res = await request<ApiResponse<ExecutionStats>>('/executions/stats');
    return res.data;
  },

  async getNotifications(limit = 50): Promise<{
    notifications: InAppNotification[];
    unreadCount: number;
  }> {
    const query = new URLSearchParams({ limit: String(limit) });
    const res = await request<ApiResponse<BackendNotification[]>>(`/notifications?${query}`);
    const notifications = res.data.map(toFrontendNotification);
    return {
      notifications,
      unreadCount: res.unreadCount ?? notifications.filter((notification) => !notification.readAt).length
    };
  },

  async markNotificationRead(id: string): Promise<void> {
    await request<ApiResponse<BackendNotification>>(`/notifications/${id}/read`, { method: 'PATCH' });
  },

  async markAllNotificationsRead(): Promise<void> {
    await request<ApiResponse<{ modifiedCount: number }>>('/notifications/read-all', { method: 'PATCH' });
  },

  async deleteNotification(id: string): Promise<void> {
    await request<ApiResponse<{ id: string }>>(`/notifications/${id}`, { method: 'DELETE' });
  },

  async clearNotifications(): Promise<void> {
    await request<ApiResponse<{ deletedCount: number }>>('/notifications', { method: 'DELETE' });
  },

  async getActivities(params?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: ActivityEvent[]; pagination?: any }> {
    const query = new URLSearchParams();
    if (params?.status && params.status !== 'all') {
      const backendStatus = params.status === 'error' ? 'failed' : params.status;
      query.append('status', backendStatus);
    }
    if (params?.search) query.append('search', params.search);
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));

    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await request<ApiResponse<BackendActivity[]>>(`/activity${qs}`);

    return {
      items: res.data.map(toFrontendActivity),
      pagination: res.pagination
    };
  },

  async getActivity(id: string): Promise<ActivityEvent> {
    const res = await request<ApiResponse<BackendActivity>>(`/activity/${id}`);
    return toFrontendActivity(res.data);
  },

  async getSettings(): Promise<BackendUserSettings> {
    const res = await request<ApiResponse<BackendUserSettings>>('/settings');
    return res.data;
  },

  async updateSettings(updates: Partial<BackendUserSettings>): Promise<BackendUserSettings> {
    const res = await request<ApiResponse<BackendUserSettings>>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(updates)
    });
    return res.data;
  },

  async getPushConfiguration(): Promise<BackendPushConfiguration> {
    const res = await request<ApiResponse<BackendPushConfiguration>>('/push/config');
    return res.data;
  },

  async savePushSubscription(subscription: BrowserPushSubscriptionPayload): Promise<void> {
    await request<ApiResponse<{ subscribed: boolean }>>('/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscription)
    });
  },

  async deletePushSubscription(endpoint: string): Promise<void> {
    await request<ApiResponse<{ subscribed: boolean }>>('/push/subscriptions', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint })
    });
  },

  async reportDeviceTriggerEvent(event: DeviceTriggerEvent): Promise<DeviceTriggerEventResult> {
    const res = await request<ApiResponse<DeviceTriggerEventResult>>('/triggers/events', {
      method: 'POST',
      body: JSON.stringify(event)
    });
    return res.data;
  },

  // --- AI Natural Language Assistant ---
  async getAiStatus(): Promise<{ externalLlmConfigured: boolean; activeMode: string; limitationNote: string | null }> {
    const res = await request<ApiResponse<{ externalLlmConfigured: boolean; activeMode: string; limitationNote: string | null }>>('/ai/status');
    return res.data;
  },

  async interpretAiPrompt(
    input: string | {
      prompt: string;
      conversationHistory?: Array<{ sender: 'user' | 'assistant'; text: string }>;
      activeProposal?: AiInterpretResult['proposedAutomation'];
      lastReferencedId?: string | null;
    }
  ): Promise<AiInterpretResult> {
    const payload = typeof input === 'string' ? { prompt: input } : input;
    const res = await request<ApiResponse<AiInterpretResult>>('/ai/interpret', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async executeAiCommand(payload: {
    actions: NonNullable<AiInterpretResult['actions']>;
    commandName?: string;
    deviceId?: string;
    approveSensitiveActions?: boolean;
  }): Promise<AiDirectExecutionResult> {
    const res = await request<ApiResponse<AiDirectExecutionResult>>('/ai/execute', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async applyAiProposal(payload: {
    intent: 'create' | 'edit' | 'manage';
    manageAction?: string;
    targetAutomationId: string | null;
    proposedAutomation?: AiInterpretResult['proposedAutomation'];
    approveSensitiveActions: boolean;
  }): Promise<any> {
    const res = await request<ApiResponse<any>>('/ai/apply', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (payload.intent === 'manage') {
      return res.data;
    }
    return toFrontendAutomation(res.data as BackendAutomation);
  },

  // --- Analytics ---
  async getAnalytics(
    range: '7d' | '30d' | '90d' | 'custom' = '7d',
    custom?: { from?: string; to?: string }
  ): Promise<AnalyticsResponse> {
    const query = new URLSearchParams({ range });
    if (custom?.from) query.append('from', custom.from);
    if (custom?.to) query.append('to', custom.to);
    const res = await request<ApiResponse<AnalyticsResponse>>(`/analytics?${query.toString()}`);
    return res.data;
  },

  // --- Pattern Detection & Recommendations ---
  async getPatternRecommendations(): Promise<{
    trackingEnabled: boolean;
    observationCount: number;
    methodology: string;
    recommendations: PatternRecommendationItem[];
  }> {
    const res = await request<ApiResponse<{
      trackingEnabled: boolean;
      observationCount: number;
      methodology: string;
      recommendations: PatternRecommendationItem[];
    }>>('/patterns/recommendations');
    return res.data;
  },

  async acceptRecommendation(id: string): Promise<{ recommendation: PatternRecommendationItem; automation: BackendAutomation }> {
    const res = await request<ApiResponse<{ recommendation: PatternRecommendationItem; automation: BackendAutomation }>>(
      `/patterns/recommendations/${id}/accept`,
      { method: 'POST' }
    );
    return res.data;
  },

  async dismissRecommendation(id: string): Promise<void> {
    await request<ApiResponse<any>>(`/patterns/recommendations/${id}/dismiss`, { method: 'POST' });
  },

  async clearPatternHistory(): Promise<{ deletedObservations: number; deletedRecommendations: number }> {
    const res = await request<ApiResponse<{ deletedObservations: number; deletedRecommendations: number }>>(
      '/patterns/history',
      { method: 'DELETE' }
    );
    return res.data;
  },

  // --- Devices & Cross-Device Sync ---
  async getDevices(): Promise<DeviceInfo[]> {
    const res = await request<ApiResponse<DeviceInfo[]>>('/devices');
    return res.data;
  },

  async createPairingCode(label?: string): Promise<{ code: string; expiresAt: string; ttlSeconds: number }> {
    const res = await request<ApiResponse<{ code: string; expiresAt: string; ttlSeconds: number }>>(
      '/devices/pairing-code',
      {
        method: 'POST',
        body: JSON.stringify(label ? { label } : {})
      }
    );
    return res.data;
  },

  async registerDevice(payload: {
    deviceId: string;
    name: string;
    platform?: string;
    appPaths?: Record<string, string>;
  }): Promise<{ device: DeviceInfo; agentToken: string }> {
    const res = await request<ApiResponse<{ device: DeviceInfo; agentToken: string }>>('/devices/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async updateDevice(deviceId: string, payload: { name?: string; appPaths?: Record<string, string> }): Promise<DeviceInfo> {
    const res = await request<ApiResponse<DeviceInfo>>(`/devices/${encodeURIComponent(deviceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async deleteDevice(deviceId: string): Promise<void> {
    await request<ApiResponse<any>>(`/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
  },

  async revokeDevice(deviceId: string): Promise<DeviceInfo> {
    const res = await request<ApiResponse<DeviceInfo>>(`/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST'
    });
    return res.data;
  },

  async rotateDeviceToken(deviceId: string): Promise<{ device: DeviceInfo; agentToken: string }> {
    const res = await request<ApiResponse<{ device: DeviceInfo; agentToken: string }>>(
      `/devices/${encodeURIComponent(deviceId)}/rotate-token`,
      {
        method: 'POST'
      }
    );
    return res.data;
  },

  // --- System Controls, Security Audit, & Calendar ---
  async emergencyStop(): Promise<{ globalPaused: boolean; abortedActiveCount: number; agentsNotified: number }> {
    const res = await request<ApiResponse<{ globalPaused: boolean; abortedActiveCount: number; agentsNotified: number }>>(
      '/system/emergency-stop',
      { method: 'POST' }
    );
    return res.data;
  },

  async setGlobalPause(paused: boolean): Promise<{ globalPaused: boolean }> {
    const res = await request<ApiResponse<{ globalPaused: boolean }>>('/system/pause', {
      method: 'POST',
      body: JSON.stringify({ paused })
    });
    return res.data;
  },

  async getAuditLogs(limit = 30): Promise<AuditLogEntry[]> {
    const res = await request<ApiResponse<AuditLogEntry[]>>(`/system/audit-logs?limit=${limit}`);
    return res.data;
  },

  async getCalendar(): Promise<{ calendarIcsUrl: string; events: CalendarEventItem[] }> {
    const res = await request<ApiResponse<{ calendarIcsUrl: string; events: CalendarEventItem[] }>>('/system/calendar');
    return res.data;
  },

  async addCalendarEvent(event: {
    title: string;
    startTime: string;
    endTime?: string;
    meetingUrl?: string;
    notesUrl?: string;
    tags?: string[];
  }): Promise<CalendarEventItem> {
    const res = await request<ApiResponse<CalendarEventItem>>('/system/calendar/events', {
      method: 'POST',
      body: JSON.stringify(event)
    });
    return res.data;
  },

  async deleteCalendarEvent(eventId: string): Promise<void> {
    await request<ApiResponse<any>>(`/system/calendar/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE'
    });
  },

  async importIcsCalendar(payload: { icsText?: string; calendarIcsUrl?: string }): Promise<{ importedCount: number; events: CalendarEventItem[] }> {
    const res = await request<ApiResponse<{ importedCount: number; events: CalendarEventItem[] }>>('/system/calendar/sync-ics', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  },

  async getIntegrationStatus(): Promise<{
    email: {
      provider: string;
      requestedProvider?: string;
      configured: boolean;
      hasApiKey: boolean;
      hasFrom: boolean;
      fromValid: boolean;
      fromMasked?: string;
      supportedProviders?: string[];
      reason: string | null;
    };
    push: { configured: boolean };
    ai: {
      externalLlmConfigured: boolean;
      activeMode: string;
      limitationNote: string | null;
    };
  }> {
    const res = await request<ApiResponse<any>>('/system/integrations');
    return res.data;
  },

  async sendTestEmail(payload: {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<{
    provider: string;
    messageId: string;
    status: string;
    attempts: number;
    acceptedAt: string;
    recipientCounts: { to: number; cc: number; bcc: number };
  }> {
    const res = await request<ApiResponse<any>>('/system/email/test', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data;
  }
};
