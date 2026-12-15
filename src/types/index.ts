export type AutomationStatus = 'active' | 'paused';

export type AutomationCategory = 'Productivity' | 'Engineering' | 'Focus' | 'System' | 'Meetings' | 'Personal' | 'General';

export type TriggerCategory =
  | 'Time-based'
  | 'Application opened'
  | 'Application closed'
  | 'Application focused'
  | 'Application unfocused'
  | 'Battery threshold'
  | 'Battery changed'
  | 'Battery low'
  | 'Battery charging'
  | 'Battery discharging'
  | 'Network changed'
  | 'Network connected'
  | 'Network disconnected'
  | 'Wi-Fi connected'
  | 'Calendar approaching'
  | 'System startup'
  | 'User idle'
  | 'System lock'
  | 'Manual trigger'
  | 'Webhook'
  | 'Custom event'
  | 'Workflow failed';

export type ActionType =
  | 'Open a URL'
  | 'Open an application'
  | 'Close an application'
  | 'Open a folder'
  | 'Open a file'
  | 'Check if app is running'
  | 'Show a notification'
  | 'Enable Focus Mode'
  | 'Send an email'
  | 'Make an HTTP request'
  | 'Docker control'
  | 'Wait for port'
  | 'Delay'
  | 'Run shell command'
  | 'Conditional branch';

export type ConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'greater_than'
  | 'less_than'
  | 'is_present'
  | 'regex';

export interface ConditionGroup {
  logic: 'AND' | 'OR';
  conditions: AutomationCondition[];
}

export type DeviceRoutingMode = 'specific' | 'recent_online' | 'all_online';

export interface DiscoveredAppCatalogEntry {
  id: string;
  displayName: string;
  executableName?: string;
  executablePath?: string;
  category?: string;
  isRunning?: boolean;
  isBrowser?: boolean;
}

export interface AutomationCondition {
  field: string;
  operator: ConditionOperator;
  value: string;
}

export type ActionConfiguration = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: string;
  html?: string;
  subject?: string;
  cc?: string;
  bcc?: string;
  operation?: 'ensure_running' | 'start_container' | 'stop_container';
  containerName?: string;
  projectPath?: string;
  timeoutMs?: number;
  condition?: AutomationCondition;
  thenActions?: ActionItem[];
  elseActions?: ActionItem[];
};

export interface ActionItem {
  id: string;
  type: ActionType;
  target: string;
  label?: string;
  delayMs?: number;
  onError?: 'stop' | 'continue';
  retryCount?: number;
  retryDelayMs?: number;
  requiresConsent?: boolean;
  consentGranted?: boolean;
  condition?: AutomationCondition | null;
  configuration?: ActionConfiguration;
}

export interface Automation {
  id: string;
  name: string;
  description: string;
  category: AutomationCategory;
  status: AutomationStatus;
  enabled: boolean;
  paused?: boolean;
  triggerType: TriggerCategory;
  triggerConfig?: CreateAutomationFormData['triggerConfig'];
  triggerDetail: string;
  triggerIcon?: string;
  conditionLogic?: 'AND' | 'OR';
  conditions?: AutomationCondition[];
  conditionGroups?: ConditionGroup[];
  actions: ActionItem[];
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
  lastRun: string;
  runsCount: number;
  successRate?: number;
  conditionText?: string;
}

export interface ActivityLogEntry {
  time: string;
  message: string;
  level: 'info' | 'warn' | 'error';
}

export interface ActivityEvent {
  id: string;
  executionId?: string;
  deviceId?: string;
  automationId: string;
  automationName: string;
  status: 'success' | 'warning' | 'error' | 'queued';
  timestamp: string;
  createdAt?: string;
  duration: string;
  details: string;
  triggerSource?: string;
  isLegacyDemo?: boolean;
  actionsCount?: number;
  logs?: ActivityLogEntry[];
  executionStatus?: ExecutionRecord['status'];
  actionResults?: Array<{
    type: string;
    order: number;
    status: string;
    attempts?: number;
    durationMs?: number;
    result?: string;
    error?: string;
  }>;
}

export interface CreateAutomationFormData {
  name: string;
  description: string;
  category: AutomationCategory;
  triggerType: TriggerCategory;
  triggerConfig: {
    time?: string;
    scheduleType?: 'cron' | 'once' | 'daily' | 'weekdays' | 'weekly';
    runAt?: string;
    timezone?: string;
    startDate?: string;
    endDate?: string;
    scheduleEnabled?: boolean;
    weekdays?: string[];
    appName?: string;
    executable?: string;
    matchMode?: 'contains' | 'exact' | 'executable';
    batteryLevel?: number;
    chargingState?: 'any' | 'charging' | 'discharging';
    networkName?: string;
    wifiSsid?: string;
    networkState?: 'any' | 'online' | 'offline';
    minutesBefore?: number;
    tag?: string;
    idleSeconds?: number;
    lockState?: 'any' | 'locked' | 'unlocked';
    eventName?: string;
    automationName?: string;
    shortcut?: string;
  };
  conditionLogic?: 'AND' | 'OR';
  conditions?: AutomationCondition[];
  conditionGroups?: ConditionGroup[];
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
  baseSyncVersion?: number;
  webhookSecret?: string;
  actions: ActionItem[];
  enabled: boolean;
}

export interface ExecutionActionResult {
  actionIndex: number;
  actionType: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped' | 'cancelled';
  attempts?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  durationMs?: number;
  message?: string;
  result?: string;
  error?: string;
  metadata?: Record<string, any>;
}

export interface ExecutionRecord {
  id: string;
  automationId: string;
  automationName?: string;
  deviceId?: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'cancelled';
  triggerType: string;
  triggerSource?: string;
  triggeredAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  retryCount?: number;
  retriedFromExecutionId?: string | null;
  triggerContext?: Record<string, any>;
  actionResults: ExecutionActionResult[];
  logs: ActivityLogEntry[];
  error?: string;
}

export interface ExecutionStats {
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  cancelledRuns: number;
  pendingRuns: number;
  runningRuns: number;
  avgDurationMs?: number;
  successRate: number;
}

export interface InAppNotification {
  id: string;
  title: string;
  message: string;
  category?: 'execution_success' | 'execution_failure' | 'recommendation' | 'device' | 'system';
  severity?: 'info' | 'success' | 'warning' | 'error';
  deviceId?: string | null;
  actionUrl?: string;
  readAt?: string | null;
  createdAt: string;
}

export interface DeviceInfo {
  id: string;
  deviceId: string;
  name: string;
  platform: 'win32' | 'darwin' | 'linux' | 'browser' | 'unknown';
  arch?: string;
  hostname?: string;
  agentVersion?: string;
  status: 'online' | 'offline';
  revoked?: boolean;
  revokedAt?: string | null;
  lastSeenAt: string;
  lastSyncAt?: string | null;
  capabilities?: Record<string, boolean>;
  telemetry?: {
    pid?: number | null;
    uptimeSec?: number;
    memoryRssMb?: number;
    latencyMs?: number;
    batteryPercent?: number | null;
    isCharging?: boolean | null;
    networkOnline?: boolean;
    wifiSsid?: string;
    activeApp?: string;
    idleSeconds?: number;
    dockerRunning?: boolean;
  };
  appPaths?: Record<string, string>;
  discoveredAppsCatalog?: DiscoveredAppCatalogEntry[];
}

export interface AnalyticsInsightItem {
  id: string;
  type: 'failing_workflow' | 'underused_automation' | 'time_savings' | 'behavioral_recommendation' | 'device_health';
  severity: 'error' | 'warning' | 'success' | 'info';
  title: string;
  explanation: string;
  suggestion: string;
  actionLabel: string;
  actionPath: string;
}

export interface AnalyticsResponse {
  range: '7d' | '30d' | '90d' | 'custom';
  dateRange?: {
    from: string;
    to: string;
    days: number;
  };
  summary: {
    totalRuns: number;
    successfulRuns: number;
    failedRuns: number;
    successRate: number;
    averageLatencyMs: number;
    minLatencyMs?: number;
    maxLatencyMs?: number;
    estimatedMinutesSaved: number;
    estimatedHoursSaved: number;
    timeSavedFormula: string;
  };
  series: Array<{
    day: string;
    date: string;
    runs: number;
    success: number;
    failed: number;
    avgDurationMs: number;
  }>;
  leaderboard: Array<{
    id: string;
    name: string;
    category: string;
    trigger: { type: string; configuration?: Record<string, any> };
    runCount: number;
    successRate: number;
    estimatedMinutesSaved?: number;
  }>;
  failureBreakdown?: {
    byReason: Array<{ reason: string; count: number; sampleError?: string }>;
    byAutomation: Array<{
      automationId: string;
      name: string;
      totalRuns: number;
      failedRuns: number;
      failureRate: number;
      lastError?: string;
    }>;
  };
  insights?: AnalyticsInsightItem[];
}

export interface PatternScoreBreakdown {
  frequencyScore: number;
  consistencyScore: number;
  timeRegularityScore: number;
  coOccurrenceScore: number;
  sequenceSimilarityScore: number;
  usefulnessScore: number;
}

export interface PatternRecommendationItem {
  id: string;
  signature: string;
  patternType: 'sequence' | 'time_habit' | 'frequent_app' | 'manual_habit';
  title: string;
  description: string;
  confidence: number;
  occurrences: number;
  scoreBreakdown?: PatternScoreBreakdown;
  explanationFactors?: string[];
  estimatedMinutesSavedPerWeek?: number;
  deviceId?: string | null;
  lastObservedAt?: string | null;
  status: 'pending' | 'accepted' | 'dismissed';
  proposedAutomation: {
    name: string;
    description: string;
    category: AutomationCategory;
    enabled: boolean;
    deviceId?: string | null;
    conditionLogic?: 'AND' | 'OR';
    conditions?: AutomationCondition[];
    trigger: { type: string; configuration?: Record<string, any> };
    actions: Array<{ type: string; target: string; label?: string; requiresConsent?: boolean; consentGranted?: boolean }>;
  };
}

export interface AiDirectActionResult {
  type: string;
  target: string;
  label?: string;
  status: 'pending' | 'running' | 'success' | 'failed';
  durationMs?: number;
  result?: string;
  error?: string;
}

export interface AiDirectExecutionResult {
  status: 'success' | 'failed';
  commandName: string;
  deviceId: string | null;
  agentConnected?: boolean;
  durationMs: number;
  error: string | null;
  actionResults: AiDirectActionResult[];
}

export interface AiInterpretResult {
  provider: 'openai' | 'gemini' | 'llm' | 'deterministic-nlp';
  providerStatus?: {
    externalLlmConfigured: boolean;
    activeMode: string;
    limitationNote: string | null;
  };
  intent: 'execute_now' | 'create' | 'edit' | 'clarify' | 'manage' | 'list' | 'explain' | 'diagnose';
  executionMode?: 'auto' | 'confirm_required';
  commandName?: string | null;
  manageAction?: 'run' | 'pause' | 'resume' | 'enable' | 'disable' | 'delete' | 'duplicate';
  requiresConfirmation?: boolean;
  targetAutomationId: string | null;
  targetAutomationName: string | null;
  summary: string;
  changes?: string[];
  missingInputs?: Array<{ key: string; question: string }>;
  contextWarnings?: string[];
  actions?: Array<{
    type: string;
    target: string;
    label?: string;
    requiresConsent?: boolean;
    consentGranted?: boolean;
    configuration?: Record<string, any>;
  }>;
  listedAutomations?: Array<{
    id: string;
    name: string;
    enabled: boolean;
    paused: boolean;
    triggerType: string;
    actionsCount: number;
    lastError?: string;
  }>;
  explainedAutomation?: {
    id: string;
    name: string;
    trigger: { type: string; configuration?: Record<string, any> };
    conditionLogic?: 'AND' | 'OR';
    conditions?: AutomationCondition[];
    actions: Array<{ type: string; target: string; label?: string }>;
  };
  diagnosticReport?: {
    hasFailure: boolean;
    executionId?: string;
    automationId?: string;
    automationName?: string;
    failedAt?: string;
    failedActionType?: string;
    error?: string;
    inspectedCount?: number;
    deviceStatus: string;
    globalPaused?: boolean;
    suggestedFixes: string[];
  };
  proposedAutomation?: {
    name: string;
    description: string;
    category: AutomationCategory;
    enabled: boolean;
    deviceId?: string | null;
    trigger: { type: string; configuration?: Record<string, any> };
    conditionLogic?: 'AND' | 'OR';
    conditions?: AutomationCondition[];
    actions: Array<{
      type: string;
      target: string;
      label?: string;
      requiresConsent?: boolean;
      consentGranted?: boolean;
      configuration?: Record<string, any>;
    }>;
  } | null;
  validationErrors?: string[];
  requiresApproval?: boolean;
  sensitiveActions?: Array<{ type: string; target: string }>;
}

export interface AuditLogEntry {
  id: string;
  deviceId?: string;
  action: string;
  category: string;
  outcome: 'allowed' | 'blocked' | 'info' | 'error';
  summary: string;
  createdAt: string;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  startTime: string;
  endTime?: string | null;
  meetingUrl?: string;
  notesUrl?: string;
  tags?: string[];
}

export interface MetricCardData {
  label: string;
  value: string | number;
  trend: string;
  trendPositive: boolean;
  subtext?: string;
}

export interface LocalAgentStatus {
  deviceId: string;
  deviceName: string;
  platform: string;
  agentVersion?: string;
  paired: boolean;
  apiUrl: string;
  stateDir?: string;
  logsDir?: string;
  connectedToBackend: boolean;
  globalPaused: boolean;
  monitorPaused: boolean;
  activityTrackingEnabled?: boolean;
  notificationsEnabled?: boolean;
  focusModeActive?: boolean;
  discoveredApps?: Record<string, string>;
  offlineQueueLength?: number;
}

export interface TriggerXDesktopBridge {
  isDesktopApp: boolean;
  getAgentStatus: () => Promise<{ success: boolean; data?: LocalAgentStatus; error?: string }>;
  pairAgent: (payload: { deviceId: string; deviceName?: string; agentToken: string; apiUrl: string }) => Promise<{ success: boolean; error?: string }>;
  pairAgentWithCode?: (payload: { code: string; apiUrl?: string; deviceName?: string }) => Promise<{ success: boolean; data?: { paired: boolean; deviceId: string; deviceName: string; apiUrl: string }; error?: string }>;
  unpairAgent: () => Promise<{ success: boolean; error?: string }>;
  togglePause: (paused?: boolean) => Promise<{ success: boolean; data?: { monitorPaused: boolean }; error?: string }>;
  getAutoLaunch: () => Promise<{ openAtLogin: boolean }>;
  setAutoLaunch: (enable: boolean) => Promise<{ openAtLogin: boolean }>;
  openLogsFolder: () => Promise<string>;
  getSessionToken?: () => Promise<string | null>;
  setSessionToken?: (token: string) => Promise<{ saved: boolean }>;
  clearSessionToken?: () => Promise<{ cleared: boolean }>;
  getServerUrl?: () => Promise<{ apiUrl: string }>;
  setServerUrl?: (apiUrl: string) => Promise<{ success: boolean; apiUrl?: string; error?: string }>;
}

declare global {
  interface Window {
    triggerxDesktop?: TriggerXDesktopBridge;
  }
}
