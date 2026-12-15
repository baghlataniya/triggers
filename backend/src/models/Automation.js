import mongoose from 'mongoose';
import { ALL_ACTION_TYPES, isValidHttpUrl, SENSITIVE_ACTION_TYPES, validateShellCommandTarget } from '../utils/security.js';
import { validateTemplateOrEmailList } from '../services/emailService.js';

export const ALLOWED_TRIGGER_TYPES = [
  'time_based',
  'application_opened',
  'application_closed',
  'application_focused',
  'application_unfocused',
  'battery_threshold',
  'battery_changed',
  'battery_low',
  'battery_charging',
  'battery_discharging',
  'network_changed',
  'network_connected',
  'network_disconnected',
  'wifi_connected',
  'calendar_approaching',
  'system_startup',
  'user_idle',
  'system_lock',
  'manual',
  'webhook',
  'custom_event',
  'workflow_failed'
];

export const ALLOWED_ACTION_TYPES = ALL_ACTION_TYPES;

export const ALLOWED_CATEGORIES = [
  'Productivity',
  'Engineering',
  'Focus',
  'System',
  'Meetings',
  'Personal',
  'General'
];

const TRIGGER_TYPE_MAPPINGS = {
  'time_based': 'time_based',
  'time-based': 'time_based',
  'time based': 'time_based',
  'scheduled_time': 'time_based',
  'scheduled time': 'time_based',
  'application_opened': 'application_opened',
  'application-opened': 'application_opened',
  'application opened': 'application_opened',
  'application_closed': 'application_closed',
  'application-closed': 'application_closed',
  'application closed': 'application_closed',
  'application_focused': 'application_focused',
  'application-focused': 'application_focused',
  'application focused': 'application_focused',
  'application becomes active': 'application_focused',
  'application_unfocused': 'application_unfocused',
  'application-unfocused': 'application_unfocused',
  'application unfocused': 'application_unfocused',
  'battery_threshold': 'battery_threshold',
  'battery-threshold': 'battery_threshold',
  'battery threshold': 'battery_threshold',
  'battery_changed': 'battery_changed',
  'battery-changed': 'battery_changed',
  'battery changed': 'battery_changed',
  'battery_low': 'battery_low',
  'battery-low': 'battery_low',
  'battery low': 'battery_low',
  'battery_charging': 'battery_charging',
  'battery-charging': 'battery_charging',
  'battery charging state': 'battery_charging',
  'battery_discharging': 'battery_discharging',
  'battery-discharging': 'battery_discharging',
  'battery discharging': 'battery_discharging',
  'network_changed': 'network_changed',
  'network-changed': 'network_changed',
  'network changed': 'network_changed',
  'network_connected': 'network_connected',
  'network-connected': 'network_connected',
  'network connected': 'network_connected',
  'network_disconnected': 'network_disconnected',
  'network-disconnected': 'network_disconnected',
  'network disconnected': 'network_disconnected',
  'wifi_connected': 'wifi_connected',
  'wifi-connected': 'wifi_connected',
  'wifi connected': 'wifi_connected',
  'calendar_approaching': 'calendar_approaching',
  'calendar-approaching': 'calendar_approaching',
  'calendar event approaching': 'calendar_approaching',
  'calendar_event': 'calendar_approaching',
  'calendar event': 'calendar_approaching',
  'system_startup': 'system_startup',
  'system-startup': 'system_startup',
  'system startup': 'system_startup',
  'user_idle': 'user_idle',
  'user-idle': 'user_idle',
  'user idle': 'user_idle',
  'system_lock': 'system_lock',
  'system-lock': 'system_lock',
  'lock/unlock': 'system_lock',
  'manual': 'manual',
  'manual_trigger': 'manual',
  'manual-trigger': 'manual',
  'manual trigger': 'manual',
  'webhook': 'webhook',
  'webhook_trigger': 'webhook',
  'webhook-trigger': 'webhook',
  'webhook trigger': 'webhook',
  'custom_event': 'custom_event',
  'custom-event': 'custom_event',
  'custom event': 'custom_event',
  'workflow_failed': 'workflow_failed',
  'workflow-failed': 'workflow_failed',
  'workflow failed': 'workflow_failed',
  'execution_failed': 'workflow_failed'
};

const ACTION_TYPE_MAPPINGS = {
  'open_url': 'open_url',
  'open-url': 'open_url',
  'open a url': 'open_url',
  'open_a_url': 'open_url',
  'open_app': 'open_app',
  'open-app': 'open_app',
  'open an application': 'open_app',
  'open_an_application': 'open_app',
  'open application': 'open_app',
  'close_app': 'close_app',
  'close-app': 'close_app',
  'close an application': 'close_app',
  'close application': 'close_app',
  'open_folder': 'open_folder',
  'open-folder': 'open_folder',
  'open folder': 'open_folder',
  'open_file': 'open_file',
  'open-file': 'open_file',
  'open file': 'open_file',
  'show_notification': 'show_notification',
  'show-notification': 'show_notification',
  'show a notification': 'show_notification',
  'show_a_notification': 'show_notification',
  'focus_mode': 'focus_mode',
  'focus-mode': 'focus_mode',
  'enable focus mode': 'focus_mode',
  'enable_focus_mode': 'focus_mode',
  'send_email': 'send_email',
  'send-email': 'send_email',
  'send email': 'send_email',
  'http_request': 'http_request',
  'http-request': 'http_request',
  'http request': 'http_request',
  'make an http request': 'http_request',
  'docker_control': 'docker_control',
  'docker-control': 'docker_control',
  'docker control': 'docker_control',
  'wait_for_port': 'wait_for_port',
  'wait-for-port': 'wait_for_port',
  'wait for port': 'wait_for_port',
  'delay': 'delay',
  'wait': 'delay',
  'shell_command': 'shell_command',
  'shell-command': 'shell_command',
  'run shell command': 'shell_command',
  'if_condition': 'if_condition',
  'if-condition': 'if_condition',
  'conditional branch': 'if_condition',
  'check_app_running': 'check_app_running',
  'check-app-running': 'check_app_running',
  'check app running': 'check_app_running',
  'is_app_running': 'check_app_running'
};

export function normalizeTriggerType(val) {
  if (!val) return val;
  const key = String(val).trim().toLowerCase();
  if (TRIGGER_TYPE_MAPPINGS[key]) return TRIGGER_TYPE_MAPPINGS[key];
  const cleaned = key.replace(/[\s-]+/g, '_');
  return TRIGGER_TYPE_MAPPINGS[cleaned] || cleaned;
}

export function normalizeActionType(val) {
  if (!val) return val;
  const key = String(val).trim().toLowerCase();
  if (ACTION_TYPE_MAPPINGS[key]) return ACTION_TYPE_MAPPINGS[key];
  const cleaned = key.replace(/[\s-]+/g, '_');
  return ACTION_TYPE_MAPPINGS[cleaned] || cleaned;
}

const ConditionSchema = new mongoose.Schema(
  {
    field: {
      type: String,
      trim: true,
      default: 'status'
    },
    operator: {
      type: String,
      enum: ['equals', 'not_equals', 'contains', 'not_contains', 'greater_than', 'less_than', 'is_present', 'regex'],
      default: 'equals'
    },
    value: {
      type: String,
      trim: true,
      default: ''
    }
  },
  { _id: false }
);

const ConditionGroupSchema = new mongoose.Schema(
  {
    logic: {
      type: String,
      enum: ['AND', 'OR'],
      default: 'AND'
    },
    conditions: {
      type: [ConditionSchema],
      default: () => []
    }
  },
  { _id: false }
);

const ActionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: [true, 'Action type is required'],
      set: normalizeActionType,
      validate: {
        validator: (v) => ALLOWED_ACTION_TYPES.includes(v),
        message: (props) => `Unsupported action type: "${props.value}". Allowed: ${ALLOWED_ACTION_TYPES.join(', ')}`
      }
    },
    target: {
      type: String,
      required: [true, 'Action target or parameter is required'],
      trim: true,
      validate: {
        validator: function (val) {
          if (this.type === 'open_url' || this.type === 'http_request') {
            if (!isValidHttpUrl(val)) {
              throw new Error('URL target must be a valid http:// or https:// web address.');
            }
            return true;
          }
          if (this.type === 'send_email') {
            const toCheck = validateTemplateOrEmailList(val, { required: true });
            if (!toCheck.valid) {
              throw new Error(toCheck.reason || 'Provide between 1 and 10 valid comma-separated recipient email addresses.');
            }
            const ccCheck = validateTemplateOrEmailList(this.configuration?.cc, { required: false });
            if (!ccCheck.valid) {
              throw new Error(`Invalid CC field: ${ccCheck.reason}`);
            }
            const bccCheck = validateTemplateOrEmailList(this.configuration?.bcc, { required: false });
            if (!bccCheck.valid) {
              throw new Error(`Invalid BCC field: ${bccCheck.reason}`);
            }
            return true;
          }
          if (this.type === 'shell_command') {
            const check = validateShellCommandTarget(val);
            if (!check.valid) throw new Error(check.reason);
            return true;
          }
          if (this.type === 'delay') {
            const ms = Number(val);
            if (!Number.isFinite(ms) || ms < 0 || ms > 300000) {
              throw new Error('Delay duration must be between 0 and 300,000 ms.');
            }
            return true;
          }
          return val.length > 0;
        },
        message: (props) => props?.reason?.message || `Invalid target for action at ${props?.path || 'action'}.`
      }
    },
    label: {
      type: String,
      trim: true,
      default: ''
    },
    configuration: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
    },
    order: {
      type: Number,
      default: 0
    },
    delayMs: {
      type: Number,
      default: 0,
      min: 0,
      max: 300000
    },
    onError: {
      type: String,
      enum: ['stop', 'continue'],
      default: 'stop'
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
      max: 3
    },
    retryDelayMs: {
      type: Number,
      default: 1000,
      min: 0,
      max: 30000
    },
    requiresConsent: {
      type: Boolean,
      default: function () {
        return SENSITIVE_ACTION_TYPES.includes(this.type);
      }
    },
    consentGranted: {
      type: Boolean,
      default: false
    },
    condition: {
      type: ConditionSchema,
      default: null
    }
  },
  { _id: true }
);

const TriggerSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: [true, 'Trigger type is required'],
      set: normalizeTriggerType,
      validate: {
        validator: (v) => ALLOWED_TRIGGER_TYPES.includes(v),
        message: (props) => `Unsupported trigger type: "${props.value}". Allowed: ${ALLOWED_TRIGGER_TYPES.join(', ')}`
      }
    },
    configuration: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
    }
  },
  { _id: false }
);

const AutomationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      select: false
    },
    webhookSecretHash: {
      type: String,
      select: false
    },
    name: {
      type: String,
      required: [true, 'Automation name is required'],
      trim: true,
      maxlength: [140, 'Automation name cannot exceed 140 characters']
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [500, 'Description cannot exceed 500 characters']
    },
    category: {
      type: String,
      enum: ALLOWED_CATEGORIES,
      default: 'Productivity'
    },
    enabled: {
      type: Boolean,
      default: true
    },
    paused: {
      type: Boolean,
      default: false
    },
    trigger: {
      type: TriggerSchema,
      required: [true, 'Trigger definition is required']
    },
    conditionLogic: {
      type: String,
      enum: ['AND', 'OR'],
      default: 'AND'
    },
    conditions: {
      type: [ConditionSchema],
      default: () => []
    },
    conditionGroups: {
      type: [ConditionGroupSchema],
      default: () => []
    },
    actions: {
      type: [ActionSchema],
      validate: {
        validator: (val) => Array.isArray(val) && val.length > 0,
        message: 'An automation must define at least one valid action step.'
      }
    },
    priority: {
      type: Number,
      default: 5,
      min: 1,
      max: 10
    },
    cooldownSeconds: {
      type: Number,
      default: 0,
      min: 0,
      max: 86400
    },
    allowConcurrent: {
      type: Boolean,
      default: false
    },
    executionLimit: {
      maxTotal: { type: Number, default: null, min: 1 },
      maxPerHour: { type: Number, default: null, min: 1 },
      maxPerDay: { type: Number, default: null, min: 1 }
    },
    scheduleState: {
      lastFiredAt: { type: Date, default: null },
      lastMinuteKey: { type: String, default: '' },
      nextRunAt: { type: Date, default: null },
      completedOnce: { type: Boolean, default: false }
    },
    lastTriggeredAt: {
      type: Date,
      default: null
    },
    errorState: {
      hasError: { type: Boolean, default: false },
      lastError: { type: String, default: '' },
      lastErrorAt: { type: Date, default: null }
    },
    estimatedMinutesSaved: {
      type: Number,
      default: 5,
      min: 0,
      max: 240
    },
    deviceId: {
      type: String,
      trim: true,
      default: null
    },
    deviceRoutingMode: {
      type: String,
      enum: ['specific', 'recent_online', 'all_online'],
      default: 'recent_online'
    },
    permissionsRequired: {
      type: [String],
      default: () => []
    },
    syncVersion: {
      type: Number,
      default: 1,
      min: 1
    },
    runCount: {
      type: Number,
      default: 0,
      min: [0, 'Run count cannot be negative']
    },
    lastRunAt: {
      type: Date,
      default: null
    },
    successRate: {
      type: Number,
      default: 100,
      min: 0,
      max: 100
    }
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        delete ret.__v;
        delete ret.userId;
        delete ret.webhookSecretHash;
        return ret;
      }
    }
  }
);

AutomationSchema.index({ name: 'text', description: 'text' });
AutomationSchema.index({ enabled: 1 });
AutomationSchema.index({ category: 1 });
AutomationSchema.index({ 'trigger.type': 1 });
AutomationSchema.index({ createdAt: -1 });
AutomationSchema.index({ userId: 1, priority: -1 });

export const Automation = mongoose.model('Automation', AutomationSchema);
