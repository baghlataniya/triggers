import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Plus,
  Trash2,
  Clock,
  Laptop,
  Battery,
  Wifi,
  Sliders,
  Globe,
  Bell,
  Moon,
  Mail,
  Zap,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Power,
  Lock,
  Timer,
  FolderOpen,
  FileText,
  Container,
  Terminal,
  GitBranch,
  ShieldAlert,
  ArrowUp,
  ArrowDown,
  Activity,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Play,
  HelpCircle
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Toggle } from '../ui/Toggle';
import { useAutomations } from '../../context/AutomationContext';
import { EMPLOYEE_TEMPLATES } from '../../data/employeeTemplates';
import {
  AutomationCategory,
  AutomationCondition,
  ConditionGroup,
  ConditionOperator,
  DeviceRoutingMode,
  TriggerCategory,
  ActionType,
  ActionItem,
  CreateAutomationFormData
} from '../../types';
import {
  api,
  getApiBaseUrl,
  mapBackendActionType,
  mapBackendTriggerToCategory
} from '../../lib/api';

const DEFAULT_TRIGGER_CONFIG: CreateAutomationFormData['triggerConfig'] = {
  time: '09:00 AM (Mon-Fri)',
  appName: 'IntelliJ IDEA',
  batteryLevel: 20,
  chargingState: 'any',
  networkState: 'any',
  wifiSsid: '',
  minutesBefore: 5,
  tag: '',
  idleSeconds: 300,
  lockState: 'any',
  eventName: '',
  shortcut: 'Ctrl+Shift+X'
};

const SENSITIVE_FRONTEND_ACTIONS = new Set<ActionType>([
  'Close an application',
  'Docker control',
  'Run shell command',
  'Send an email'
]);

const createDefaultActions = (): ActionItem[] => [
  { id: '1', type: 'Show a notification', target: 'Automation completed', label: 'Automation complete' }
];

export const CreateAutomationModal: React.FC = () => {
  const {
    isCreateModalOpen,
    closeCreateModal,
    addAutomation,
    updateAutomation,
    runAutomation,
    showToast,
    prefillData,
    editingAutomationId,
    devices,
    settings,
    uiMode
  } = useAutomations();
  const isEditMode = editingAutomationId !== null;

  const [guidedPrompt, setGuidedPrompt] = useState('');
  const [isDraftingAi, setIsDraftingAi] = useState(false);
  const [showAdvancedControls, setShowAdvancedControls] = useState(uiMode === 'advanced');
  const [emailReadyStatus, setEmailReadyStatus] = useState<{
    configured: boolean;
    provider?: string;
    fromMasked?: string;
    reason: string | null;
  } | null>(null);
  const [testingEmailActionId, setTestingEmailActionId] = useState<string | null>(null);
  const [testEmailFeedback, setTestEmailFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [showEmailExtraById, setShowEmailExtraById] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isCreateModalOpen) return;
    api.getIntegrationStatus()
      .then((res) =>
        setEmailReadyStatus({
          configured: res.email.configured,
          provider: res.email.provider,
          fromMasked: res.email.fromMasked,
          reason: res.email.reason
        })
      )
      .catch(() => {});
  }, [isCreateModalOpen]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<AutomationCategory>('Productivity');
  const [triggerType, setTriggerType] = useState<TriggerCategory>('Manual trigger');
  const [triggerConfig, setTriggerConfig] = useState<CreateAutomationFormData['triggerConfig']>({
    ...DEFAULT_TRIGGER_CONFIG
  });
  const [conditionLogic, setConditionLogic] = useState<'AND' | 'OR'>('AND');
  const [conditions, setConditions] = useState<AutomationCondition[]>([]);
  const [conditionGroups, setConditionGroups] = useState<ConditionGroup[]>([]);
  const [priority, setPriority] = useState(5);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [allowConcurrent, setAllowConcurrent] = useState(false);
  const [maxPerHour, setMaxPerHour] = useState<string>('');
  const [estimatedMinutesSaved, setEstimatedMinutesSaved] = useState(5);
  const [deviceId, setDeviceId] = useState<string>('');
  const [deviceRoutingMode, setDeviceRoutingMode] = useState<DeviceRoutingMode>('recent_online');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [actions, setActions] = useState<ActionItem[]>(createDefaultActions);
  const [enabled, setEnabled] = useState(true);
  const [errors, setErrors] = useState<{ name?: string; triggerConfig?: string; actions?: string }>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isCreateModalOpen) {
      if (prefillData) {
        setName(prefillData.name || '');
        setDescription(prefillData.description || '');
        setCategory(prefillData.category || 'Productivity');
        setTriggerType(prefillData.triggerType || 'Manual trigger');
        setTriggerConfig({ ...DEFAULT_TRIGGER_CONFIG, ...prefillData.triggerConfig });
        setConditionLogic(prefillData.conditionLogic || 'AND');
        setConditions(prefillData.conditions || []);
        setConditionGroups(prefillData.conditionGroups || []);
        setPriority(prefillData.priority ?? 5);
        setCooldownSeconds(prefillData.cooldownSeconds ?? 0);
        setAllowConcurrent(Boolean(prefillData.allowConcurrent));
        setMaxPerHour(prefillData.executionLimit?.maxPerHour ? String(prefillData.executionLimit.maxPerHour) : '');
        setEstimatedMinutesSaved(prefillData.estimatedMinutesSaved ?? 5);
        setDeviceId(prefillData.deviceId || '');
        setDeviceRoutingMode(prefillData.deviceId ? 'specific' : (prefillData.deviceRoutingMode || 'recent_online'));
        setWebhookSecret('');
        if (prefillData.actions && prefillData.actions.length > 0) {
          setActions(prefillData.actions);
        } else {
          setActions([{ id: Date.now().toString(), type: 'Show a notification', target: 'Routine completed' }]);
        }
        setEnabled(prefillData.enabled !== undefined ? prefillData.enabled : true);
      } else {
        setName('');
        setDescription('');
        setCategory('Productivity');
        setTriggerType('Manual trigger');
        setTriggerConfig({ ...DEFAULT_TRIGGER_CONFIG });
        setConditionLogic('AND');
        setConditions([]);
        setConditionGroups([]);
        setPriority(5);
        setCooldownSeconds(0);
        setAllowConcurrent(false);
        setMaxPerHour('');
        setEstimatedMinutesSaved(5);
        setDeviceId('');
        setDeviceRoutingMode('recent_online');
        setWebhookSecret('');
        setActions(createDefaultActions());
        setEnabled(true);
      }
      setErrors({});
      setGuidedPrompt('');
      const prefillHasAdvanced =
        Boolean(prefillData?.conditions && prefillData.conditions.length > 0) ||
        Boolean(prefillData?.deviceId) ||
        (prefillData?.priority !== undefined && prefillData.priority !== 5) ||
        Boolean(prefillData?.cooldownSeconds) ||
        Boolean(prefillData?.allowConcurrent) ||
        Boolean(prefillData?.executionLimit?.maxPerHour);
      setShowAdvancedControls(uiMode === 'advanced' || prefillHasAdvanced);
    }
  }, [isCreateModalOpen, prefillData, uiMode]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isCreateModalOpen) {
        closeCreateModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCreateModalOpen, closeCreateModal]);

  if (!isCreateModalOpen) return null;

  const handleAddAction = () => {
    const newAction: ActionItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      type: 'Show a notification',
      target: 'Workspace notification',
      delayMs: 0,
      onError: 'stop',
      retryCount: 0
    };
    setActions([...actions, newAction]);
    setErrors((prev) => ({ ...prev, actions: undefined }));
  };

  const handleRemoveAction = (id: string) => {
    if (actions.length <= 1) {
      setErrors((prev) => ({ ...prev, actions: 'At least one action is required' }));
      return;
    }
    setActions(actions.filter((a) => a.id !== id));
  };

  const handleMoveAction = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= actions.length) return;
    setActions((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const handleUpdateAction = (id: string, updates: Partial<ActionItem>) => {
    setActions(actions.map((a) => (a.id === id ? { ...a, ...updates } : a)));
    if (errors.actions) setErrors((prev) => ({ ...prev, actions: undefined }));
  };

  const handleUpdateTriggerConfig = (updates: Partial<typeof DEFAULT_TRIGGER_CONFIG>) => {
    setTriggerConfig((current) => ({ ...current, ...updates }));
    if (errors.triggerConfig) setErrors((prev) => ({ ...prev, triggerConfig: undefined }));
  };

  const handleAddCondition = () => {
    setConditions((prev) => [...prev, { field: 'day.isWeekday', operator: 'equals', value: 'true' }]);
  };

  const handleUpdateCondition = (idx: number, patch: Partial<AutomationCondition>) => {
    setConditions((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const handleRemoveCondition = (idx: number) => {
    setConditions((prev) => prev.filter((_, i) => i !== idx));
  };

  const applyTemplateToForm = (tplPrefill: Partial<CreateAutomationFormData>) => {
    if (tplPrefill.name) setName(tplPrefill.name);
    if (tplPrefill.description !== undefined) setDescription(tplPrefill.description);
    if (tplPrefill.category) setCategory(tplPrefill.category);
    if (tplPrefill.triggerType) setTriggerType(tplPrefill.triggerType);
    if (tplPrefill.triggerConfig) {
      setTriggerConfig({ ...DEFAULT_TRIGGER_CONFIG, ...tplPrefill.triggerConfig });
    }
    if (tplPrefill.actions && tplPrefill.actions.length > 0) {
      setActions(tplPrefill.actions);
    }
    if (tplPrefill.estimatedMinutesSaved !== undefined) {
      setEstimatedMinutesSaved(tplPrefill.estimatedMinutesSaved);
    }
    if (tplPrefill.enabled !== undefined) {
      setEnabled(tplPrefill.enabled);
    }
    setErrors({});
  };

  const handleGuidedAiDraft = async () => {
    const trimmed = guidedPrompt.trim();
    if (!trimmed || isDraftingAi) return;

    setIsDraftingAi(true);
    try {
      const interpreted = await api.interpretAiPrompt(trimmed);
      const proposed = interpreted.proposedAutomation;
      if (!proposed) {
        showToast(
          interpreted.summary || 'Could not draft a workflow from that prompt. Try selecting a template or trigger below.',
          'warning'
        );
        return;
      }

      setName(proposed.name || 'Guided Workflow');
      setDescription(proposed.description || '');
      setCategory((proposed.category as AutomationCategory) || 'Productivity');
      setTriggerType(mapBackendTriggerToCategory(proposed.trigger?.type || 'manual'));
      setTriggerConfig({
        ...DEFAULT_TRIGGER_CONFIG,
        ...(proposed.trigger?.configuration || {})
      });
      setConditionLogic(proposed.conditionLogic === 'OR' ? 'OR' : 'AND');
      setConditions((proposed.conditions || []) as AutomationCondition[]);
      setDeviceId(proposed.deviceId || '');
      setActions(
        (proposed.actions || []).map((a, idx) => ({
          id: `ai-step-${Date.now()}-${idx}`,
          type: mapBackendActionType(a.type),
          target: a.target || '',
          label: a.label,
          requiresConsent: Boolean(a.requiresConsent),
          consentGranted: false,
          configuration: a.configuration as ActionItem['configuration']
        }))
      );
      setErrors({});
      showToast('Draft filled below — review the steps, then Save or Test Run.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Unable to generate guided draft right now.', 'error');
    } finally {
      setIsDraftingAi(false);
    }
  };

  const submitAutomationForm = async (runAfterSave = false) => {
    if (isSubmitting) return;

    const newErrors: { name?: string; triggerConfig?: string; actions?: string } = {};

    if (!name.trim()) {
      newErrors.name = 'Please provide an automation name';
    }
    if (triggerType === 'Webhook') {
      if (!editingAutomationId && webhookSecret.trim().length < 32) {
        newErrors.triggerConfig = 'Use a webhook secret with at least 32 characters';
      } else if (webhookSecret && webhookSecret.trim().length < 32) {
        newErrors.triggerConfig = 'Webhook secrets must contain at least 32 characters';
      }
    } else if (triggerType === 'Time-based') {
      if (triggerConfig.scheduleType === 'once' && !triggerConfig.runAt?.trim()) {
        newErrors.triggerConfig = 'One-time schedules require a valid date and time.';
      } else if (triggerConfig.scheduleType !== 'once' && !triggerConfig.time?.trim()) {
        newErrors.triggerConfig = 'Provide a schedule such as "09:00 AM (Mon-Fri)" or 5-field cron.';
      }
    } else if (triggerType === 'Battery threshold') {
      const level = triggerConfig.batteryLevel;
      if (typeof level !== 'number' || level < 5 || level > 95) {
        newErrors.triggerConfig = 'Choose a battery threshold between 5% and 95%';
      }
    } else if (
      triggerType === 'Network changed' &&
      !['any', 'online', 'offline'].includes(triggerConfig.networkState ?? '')
    ) {
      newErrors.triggerConfig = 'Choose whether to trigger on any network change, online, or offline';
    }

    if (actions.length === 0 || actions.some((action) => !action.target.trim())) {
      newErrors.actions = actions.length === 0
        ? 'At least one action is required'
        : 'Please provide a target for every action';
    }
    if (actions.some((action) => {
      if (action.type !== 'Send an email') return false;
      const isValidOrTpl = (token: string) =>
        /\{\{\s*[A-Za-z0-9_.]+\s*\}\}/.test(token) || /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(token);
      const recips = action.target.split(/[,;]/).map((r) => r.trim()).filter(Boolean);
      const validRecips = recips.length > 0 && recips.length <= 10 && recips.every(isValidOrTpl);
      const ccRecips = (action.configuration?.cc || '').split(/[,;]/).map((r) => r.trim()).filter(Boolean);
      const bccRecips = (action.configuration?.bcc || '').split(/[,;]/).map((r) => r.trim()).filter(Boolean);
      const validCc = ccRecips.length <= 10 && ccRecips.every(isValidOrTpl);
      const validBcc = bccRecips.length <= 10 && bccRecips.every(isValidOrTpl);
      const hasContent = Boolean(action.configuration?.body?.trim() || action.configuration?.html?.trim());
      return !validRecips || !validCc || !validBcc || !action.label?.trim() || !hasContent;
    })) {
      newErrors.actions = 'Email actions require valid To/CC/BCC email address(es), a subject, and a plain-text or HTML body.';
    }
    if (actions.some((action) => SENSITIVE_FRONTEND_ACTIONS.has(action.type) && !action.consentGranted)) {
      newErrors.actions = 'Sensitive actions (Close App, Docker Control, Shell Command, Send Email) require checking the consent box.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const parsedMaxPerHour = maxPerHour.trim() ? Number(maxPerHour.trim()) : null;
      const formData: CreateAutomationFormData = {
        name: name.trim(),
        description: description.trim(),
        category,
        triggerType,
        triggerConfig,
        conditionLogic,
        conditions,
        conditionGroups,
        priority,
        cooldownSeconds,
        allowConcurrent,
        ...(parsedMaxPerHour && Number.isFinite(parsedMaxPerHour) && parsedMaxPerHour > 0
          ? { executionLimit: { maxPerHour: parsedMaxPerHour } }
          : {}),
        estimatedMinutesSaved,
        deviceId: deviceId || null,
        deviceRoutingMode: deviceId ? 'specific' : deviceRoutingMode,
        webhookSecret,
        actions,
        enabled
      };
      const saved = editingAutomationId
        ? await updateAutomation(editingAutomationId, formData)
        : await addAutomation(formData);
      if (runAfterSave && saved?.id) {
        await runAutomation(saved.id);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAutomationForm(false);
  };

  const triggerTypes: { id: TriggerCategory; label: string; icon: any; desc: string }[] = [
    { id: 'Time-based', label: 'Time-based', icon: Clock, desc: 'Cron or daily/weekday schedule' },
    { id: 'Application opened', label: 'Application opened', icon: Laptop, desc: 'When an app launches (e.g. IntelliJ IDEA)' },
    { id: 'Application closed', label: 'Application closed', icon: Laptop, desc: 'When a tracked app closes' },
    { id: 'Application focused', label: 'App becomes active', icon: Laptop, desc: 'Foreground app / meeting focus change' },
    { id: 'Application unfocused', label: 'App loses focus', icon: Laptop, desc: 'When foreground window switches away' },
    { id: 'Battery threshold', label: 'Battery threshold', icon: Battery, desc: 'Battery drops below threshold' },
    { id: 'Battery changed', label: 'Battery changed', icon: Battery, desc: 'Any battery percentage transition' },
    { id: 'Battery charging', label: 'Battery charging', icon: Battery, desc: 'Charger connected or disconnected' },
    { id: 'Wi-Fi connected', label: 'Wi-Fi connected', icon: Wifi, desc: 'Connected to specific Wi-Fi SSID' },
    { id: 'Network changed', label: 'Network changed', icon: Wifi, desc: 'Online / offline status transition' },
    { id: 'Network disconnected', label: 'Network offline', icon: Wifi, desc: 'Connection dropped offline' },
    { id: 'Calendar approaching', label: 'Calendar event', icon: Calendar, desc: 'Before meeting / interview event' },
    { id: 'System startup', label: 'System startup', icon: Power, desc: 'When Desktop Agent starts up' },
    { id: 'User idle', label: 'User idle', icon: Timer, desc: 'No keyboard/mouse activity for N secs' },
    { id: 'System lock', label: 'Lock / unlock', icon: Lock, desc: 'Session locked or unlocked' },
    { id: 'Manual trigger', label: 'Manual trigger', icon: Sliders, desc: 'Run on-demand via dashboard' },
    { id: 'Webhook', label: 'Webhook', icon: Globe, desc: 'Authenticated inbound HTTP webhook' },
    { id: 'Custom event', label: 'Custom event', icon: Zap, desc: 'Named custom event trigger' },
    { id: 'Workflow failed', label: 'Workflow failed', icon: AlertCircle, desc: 'When a workflow execution fails' }
  ];

  const actionTypes: { type: ActionType; label: string; icon: any; placeholder: string }[] = [
    { type: 'Open an application', label: 'Open an application (OS)', icon: Laptop, placeholder: 'VS Code, IntelliJ IDEA, Postman, Chrome' },
    { type: 'Close an application', label: 'Close an application (Consent)', icon: Laptop, placeholder: 'Process/app name (e.g. Slack)' },
    { type: 'Open a URL', label: 'Open a URL in browser (OS)', icon: Globe, placeholder: 'https://docs.oracle.com/... or Meet URL' },
    { type: 'Open a folder', label: 'Open a folder (OS)', icon: FolderOpen, placeholder: 'C:\\Projects\\my-java-app' },
    { type: 'Open a file', label: 'Open a file (OS)', icon: FileText, placeholder: 'C:\\Documents\\resume.pdf' },
    { type: 'Check if app is running', label: 'Check if app is running (OS)', icon: Activity, placeholder: 'Docker Desktop, IntelliJ IDEA, Code' },
    { type: 'Docker control', label: 'Docker control (Consent)', icon: Container, placeholder: 'Docker Desktop or container name (e.g. mysql)' },
    { type: 'Wait for port', label: 'Wait for TCP port', icon: Timer, placeholder: '127.0.0.1:3306' },
    { type: 'Enable Focus Mode', label: 'Enable Focus Mode (OS)', icon: Moon, placeholder: 'dnd_enable or eco_power_saver' },
    { type: 'Show a notification', label: 'Show notification (In-App + Desktop)', icon: Bell, placeholder: 'Notification message' },
    { type: 'Delay', label: 'Wait / Delay (ms)', icon: Clock, placeholder: '2000' },
    { type: 'Send an email', label: 'Send an email', icon: Mail, placeholder: 'recipient@example.com, team@example.com' },
    { type: 'Make an HTTP request', label: 'Make an HTTP request', icon: Globe, placeholder: 'https://api.example.com/events' },
    { type: 'Run shell command', label: 'Run allowlisted command (Consent)', icon: Terminal, placeholder: 'docker ps or git status' },
    { type: 'Conditional branch', label: 'Conditional branch (IF/ELSE)', icon: GitBranch, placeholder: 'branch-label' }
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-md overflow-y-auto"
      onClick={closeCreateModal}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#191716] border border-[#302A28] rounded-2xl shadow-modal overflow-hidden flex flex-col max-h-[90vh] my-auto"
      >
        <div className="px-6 py-4 border-b border-[#302A28] flex items-center justify-between shrink-0 bg-[#141211]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#251E1C] border border-[#523A33] text-[#EAB7A4] flex items-center justify-center shadow-soft">
              <Zap className="w-4 h-4 fill-[#EAB7A4]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
                {isEditMode ? 'Edit Automation Workflow' : 'Create Automation Workflow'}
              </h3>
              <p className="text-xs text-[#A49B97]">
                {uiMode === 'simple'
                  ? 'Describe what you want, pick a template, or customize steps in plain English'
                  : 'Configure triggers, conditions, execution order, retries, and OS actions'}
              </p>
            </div>
          </div>

          <button
            onClick={closeCreateModal}
            className="text-[#A49B97] hover:text-[#F5F0ED] p-1.5 rounded-lg hover:bg-[#262220] transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Guided Natural Language + Employee Templates (shown cleanly in Simple Mode or new workflows) */}
          {!isEditMode && uiMode === 'simple' && (
            <div className="rounded-xl bg-[#121111] border border-[#302A28] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F0ED]">
                  <Sparkles className="w-3.5 h-3.5 text-[#EAB7A4]" />
                  <span>Quick Guided Builder (Optional)</span>
                </div>
                <span className="text-[10px] font-mono text-[#A49B97]">
                  Populates editable steps below
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={guidedPrompt}
                  onChange={(e) => setGuidedPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleGuidedAiDraft();
                    }
                  }}
                  placeholder='Describe what you want (e.g. "Every weekday at 9 AM open Chrome and Slack")'
                  className="flex-1 px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#191716] text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleGuidedAiDraft()}
                  disabled={isDraftingAi || !guidedPrompt.trim()}
                  icon={<Sparkles className="w-3.5 h-3.5 text-[#EAB7A4]" />}
                >
                  {isDraftingAi ? 'Drafting...' : 'Draft Steps'}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-mono uppercase text-[#6A625E] mr-1">Templates:</span>
                {EMPLOYEE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplateToForm(tpl.prefill)}
                    className="px-2.5 py-1 rounded-lg bg-[#191716] border border-[#302A28] hover:border-[#EAB7A4]/50 text-[11px] text-[#A49B97] hover:text-[#F5F0ED] transition-colors"
                    title={tpl.summary}
                  >
                    {tpl.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Basic Info */}
          <div className="space-y-4">
            <div className={showAdvancedControls ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'grid grid-cols-1 gap-4'}>
              <div>
                <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">
                  Automation Name <span className="text-[#EAB7A4]">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  maxLength={140}
                  required
                  onChange={(e) => {
                    setName(e.target.value);
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder={uiMode === 'simple' ? 'e.g. Morning Work Setup' : 'e.g. Java Development Setup'}
                  className={`w-full px-4 py-2 text-xs sm:text-sm rounded-xl border bg-[#121111] text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4] ${
                    errors.name ? 'border-[#E06D6D]' : 'border-[#302A28]'
                  }`}
                />
                {errors.name && (
                  <p className="text-[11px] text-[#E06D6D] font-medium mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    {errors.name}
                  </p>
                )}
              </div>

              {showAdvancedControls && (
                <div>
                  <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5" title="Choose a specific paired PC or multi-device routing strategy.">
                    Target Device &amp; Routing
                  </label>
                  <select
                    value={deviceId || (deviceRoutingMode === 'all_online' ? '__all_online__' : '__recent_online__')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__all_online__') {
                        setDeviceId('');
                        setDeviceRoutingMode('all_online');
                      } else if (val === '__recent_online__') {
                        setDeviceId('');
                        setDeviceRoutingMode('recent_online');
                      } else {
                        setDeviceId(val);
                        setDeviceRoutingMode('specific');
                      }
                    }}
                    className="w-full px-3.5 py-2 text-xs sm:text-sm rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
                  >
                    <option value="__recent_online__">Most recent online device (Smart Auto)</option>
                    <option value="__all_online__">All online synced devices (Fan-out)</option>
                    {devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        Specific PC: {d.name} ({d.revoked ? 'revoked' : d.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">Description</label>
              <textarea
                rows={2}
                value={description}
                maxLength={500}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what routine this automation performs..."
                className="w-full px-4 py-2 text-xs sm:text-sm rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4] resize-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {(['Productivity', 'Engineering', 'Focus', 'System', 'Meetings', 'Personal', 'General'] as const).map((cat) => (
                <button
                  type="button"
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-colors border ${
                    category === cat
                      ? 'bg-[#EAB7A4] text-[#0A0909] font-semibold border-[#EAB7A4]'
                      : 'bg-[#121111] text-[#A49B97] border-[#302A28] hover:text-[#F5F0ED]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Trigger Selector */}
          <div className="space-y-3 pt-3 border-t border-[#262220]">
            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED]">
                {uiMode === 'simple' ? 'When should this run? (Trigger)' : 'Trigger Type'}{' '}
                <span className="text-[#EAB7A4]">*</span>
              </label>
              {uiMode === 'simple' && (
                <p className="text-[11px] text-[#A49B97] mt-0.5">
                  Choose the event or schedule that automatically starts this workflow.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {triggerTypes.map((t) => {
                const Icon = t.icon;
                const isSelected = triggerType === t.id;
                return (
                  <div
                    key={t.id}
                    onClick={() => setTriggerType(t.id)}
                    className={`p-2.5 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-[#221C1A] border-[#EAB7A4] ring-1 ring-[#EAB7A4]/50'
                        : 'bg-[#121111] border-[#302A28] hover:border-[#4D423F]'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <Icon className="w-3.5 h-3.5 text-[#EAB7A4] shrink-0" />
                      <span className="text-[11px] font-semibold text-[#F5F0ED] truncate">{t.label}</span>
                    </div>
                    <p className="text-[10px] text-[#A49B97] line-clamp-1">{t.desc}</p>
                  </div>
                );
              })}
            </div>

            {/* Trigger Configuration */}
            <div className="pt-2 space-y-3">
              {triggerType === 'Time-based' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Schedule Mode</label>
                      <select
                        value={triggerConfig.scheduleType || 'cron'}
                        onChange={(e) => handleUpdateTriggerConfig({ scheduleType: e.target.value as any })}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      >
                        <option value="cron">Text / 5-field Cron</option>
                        <option value="once">One-Time Run</option>
                        <option value="daily">Daily</option>
                        <option value="weekdays">Weekdays (Mon-Fri)</option>
                        <option value="weekly">Custom Weekdays</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Timezone (Optional)</label>
                      <input
                        type="text"
                        value={triggerConfig.timezone || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ timezone: e.target.value })}
                        placeholder="Asia/Kolkata or America/New_York"
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                  </div>

                  {triggerConfig.scheduleType === 'once' ? (
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Run At (Local Date/Time)</label>
                      <input
                        type="datetime-local"
                        value={triggerConfig.runAt || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ runAt: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Schedule / Time</label>
                      <input
                        type="text"
                        value={triggerConfig.time || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ time: e.target.value })}
                        placeholder="e.g. 09:00 AM (Mon-Fri) or 0 9 * * 1-5"
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Start Date (Optional)</label>
                      <input
                        type="date"
                        value={triggerConfig.startDate || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ startDate: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">End Date (Optional)</label>
                      <input
                        type="date"
                        value={triggerConfig.endDate || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ endDate: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(triggerType === 'Application opened' || triggerType === 'Application closed' || triggerType === 'Application focused' || triggerType === 'Application unfocused') && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-[#A49B97] mb-1">
                      Application Name (Desktop Agent)
                    </label>
                    <input
                      type="text"
                      list="triggerx-discovered-apps"
                      value={triggerConfig.appName || ''}
                      onChange={(e) => handleUpdateTriggerConfig({ appName: e.target.value })}
                      placeholder="e.g. IntelliJ IDEA, VS Code, Google Meet, Zoom, Chrome"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Match Mode</label>
                      <select
                        value={triggerConfig.matchMode || 'contains'}
                        onChange={(e) => handleUpdateTriggerConfig({ matchMode: e.target.value as any })}
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      >
                        <option value="contains">Flexible (Name / Process / Title)</option>
                        <option value="exact">Exact Application Name</option>
                        <option value="executable">Executable / Binary Match</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Executable / Process (Optional)</label>
                      <input
                        type="text"
                        value={triggerConfig.executable || ''}
                        onChange={(e) => handleUpdateTriggerConfig({ executable: e.target.value })}
                        placeholder="e.g. idea64.exe or Code.exe"
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(triggerType === 'Battery threshold' || triggerType === 'Battery changed') && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A49B97]">
                    <span>TRIGGER WHEN BATTERY FALLS BELOW:</span>
                    <span className="text-[#EAB7A4] font-bold">{triggerConfig.batteryLevel}%</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="95"
                    step="5"
                    value={triggerConfig.batteryLevel ?? 20}
                    onChange={(e) => handleUpdateTriggerConfig({ batteryLevel: Number(e.target.value) })}
                    className="w-full accent-[#EAB7A4] cursor-pointer"
                  />
                </div>
              )}

              {triggerType === 'Battery charging' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Charging Transition</label>
                  <select
                    value={triggerConfig.chargingState || 'any'}
                    onChange={(e) => handleUpdateTriggerConfig({ chargingState: e.target.value as any })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  >
                    <option value="any">Any charging change</option>
                    <option value="charging">Charger connected</option>
                    <option value="discharging">Charger disconnected</option>
                  </select>
                </div>
              )}

              {triggerType === 'Wi-Fi connected' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Target Wi-Fi SSID</label>
                  <input
                    type="text"
                    value={triggerConfig.wifiSsid || ''}
                    onChange={(e) => handleUpdateTriggerConfig({ wifiSsid: e.target.value })}
                    placeholder="e.g. Office-WiFi (or * for any SSID)"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
              )}

              {triggerType === 'Network changed' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Trigger on</label>
                  <select
                    value={triggerConfig.networkState || 'any'}
                    onChange={(e) => handleUpdateTriggerConfig({ networkState: e.target.value as any })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  >
                    <option value="any">Any online/offline or connection change</option>
                    <option value="online">Connection becomes online</option>
                    <option value="offline">Connection becomes offline</option>
                  </select>
                </div>
              )}

              {triggerType === 'Calendar approaching' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Minutes Before</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={triggerConfig.minutesBefore ?? 5}
                      onChange={(e) => handleUpdateTriggerConfig({ minutesBefore: Number(e.target.value) })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Event Tag / Keyword</label>
                    <input
                      type="text"
                      value={triggerConfig.tag || ''}
                      onChange={(e) => handleUpdateTriggerConfig({ tag: e.target.value })}
                      placeholder="e.g. interview (leave blank for all)"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                    />
                  </div>
                </div>
              )}

              {triggerType === 'User idle' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Idle Seconds</label>
                  <input
                    type="number"
                    min={30}
                    max={7200}
                    value={triggerConfig.idleSeconds ?? 300}
                    onChange={(e) => handleUpdateTriggerConfig({ idleSeconds: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
              )}

              {triggerType === 'System lock' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Session State</label>
                  <select
                    value={triggerConfig.lockState || 'any'}
                    onChange={(e) => handleUpdateTriggerConfig({ lockState: e.target.value as any })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  >
                    <option value="any">Any lock or unlock</option>
                    <option value="locked">Screen locked</option>
                    <option value="unlocked">Screen unlocked</option>
                  </select>
                </div>
              )}

              {triggerType === 'Custom event' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Custom Event Name</label>
                  <input
                    type="text"
                    value={triggerConfig.eventName || ''}
                    onChange={(e) => handleUpdateTriggerConfig({ eventName: e.target.value })}
                    placeholder="e.g. build.finished"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
              )}

              {triggerType === 'Workflow failed' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-1.5">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">
                    Failed Workflow Filter (Optional)
                  </label>
                  <input
                    type="text"
                    value={triggerConfig.automationName || ''}
                    onChange={(e) => handleUpdateTriggerConfig({ automationName: e.target.value })}
                    placeholder="Leave blank to catch all workflow failures, or filter by name"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                  <p className="text-[10px] text-[#A49B97]">
                    Loop-protected: failure alerts never re-trigger themselves. Variables available: {'{{workflow.name}}'}, {'{{execution.status}}'}, {'{{execution.error}}'}, {'{{timestamp}}'}.
                  </p>
                </div>
              )}

              {triggerType === 'Webhook' && (
                <div className="bg-[#121111] p-3.5 rounded-xl border border-[#302A28] space-y-2">
                  <label className="block text-[11px] font-mono uppercase text-[#A49B97]">Webhook Secret</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    placeholder={editingAutomationId ? 'Leave blank to keep current secret' : 'At least 32 characters'}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                  {editingAutomationId && (
                    <code className="block break-all text-[10px] text-[#EAB7A4]">
                      POST {getApiBaseUrl()}/webhooks/automations/{editingAutomationId}
                    </code>
                  )}
                </div>
              )}

              {/* Priority, Cooldown, Safeguards (Progressive Disclosure in Simple Mode) */}
              {showAdvancedControls && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Priority (1-10)</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Cooldown (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    value={cooldownSeconds}
                    onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                    className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Max / Hour</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={maxPerHour}
                    onChange={(e) => setMaxPerHour(e.target.value)}
                    placeholder="Unlimited"
                    className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#A49B97] mb-1">Est. Saved (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={estimatedMinutesSaved}
                    onChange={(e) => setEstimatedMinutesSaved(Number(e.target.value))}
                    className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                  />
                </div>
                <label className="col-span-2 sm:col-span-4 flex items-center gap-2 text-[11px] text-[#A49B97] pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowConcurrent}
                    onChange={(e) => setAllowConcurrent(e.target.checked)}
                    className="accent-[#EAB7A4]"
                  />
                  <span>Allow overlapping concurrent runs of this workflow (default enforces single-instance lock)</span>
                </label>
              </div>
              )}
            </div>

            {errors.triggerConfig && (
              <p role="alert" className="text-[11px] text-[#E06D6D] font-medium flex items-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {errors.triggerConfig}
              </p>
            )}
          </div>

          {/* Progressive Disclosure Toggle when in Simple Mode */}
          {uiMode === 'simple' && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowAdvancedControls((prev) => !prev)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#121111] border border-[#302A28] hover:border-[#EAB7A4]/40 text-xs text-[#A49B97] hover:text-[#F5F0ED] transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle className="w-3.5 h-3.5 text-[#EAB7A4]" />
                  <span>
                    Optional: Target Device, Logic Conditions, Retries &amp; Safeguard Limits
                    {conditions.length > 0 ? ` (${conditions.length} active)` : ''}
                  </span>
                </span>
                {showAdvancedControls ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          )}

          {/* Workflow Conditions */}
          {showAdvancedControls && (
          <div className="space-y-3 pt-3 border-t border-[#262220]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-semibold text-[#F5F0ED]">
                  Trigger Conditions ({conditions.length})
                </label>
                <p className="text-[11px] text-[#A49B97]">
                  Optional predicates (e.g. day.isWeekday equals true, battery.level less_than 30)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={conditionLogic}
                  onChange={(e) => setConditionLogic(e.target.value as 'AND' | 'OR')}
                  className="px-2 py-1 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#EAB7A4]"
                  aria-label="Condition combinator"
                >
                  <option value="AND">Match ALL (AND)</option>
                  <option value="OR">Match ANY (OR)</option>
                </select>
                <Button type="button" variant="outline" size="xs" onClick={handleAddCondition} icon={<Plus className="w-3 h-3" />}>
                  Add Condition
                </Button>
              </div>
            </div>
            {conditions.map((cond, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#121111] p-2.5 rounded-xl border border-[#2B2523]">
                <input
                  type="text"
                  value={cond.field}
                  onChange={(e) => handleUpdateCondition(idx, { field: e.target.value })}
                  placeholder="day.isWeekday"
                  className="col-span-5 px-2.5 py-1 text-xs font-mono rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                />
                <select
                  value={cond.operator}
                  onChange={(e) => handleUpdateCondition(idx, { operator: e.target.value as ConditionOperator })}
                  className="col-span-3 px-2 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                >
                  <option value="equals">equals</option>
                  <option value="not_equals">not_equals</option>
                  <option value="contains">contains</option>
                  <option value="not_contains">not_contains</option>
                  <option value="greater_than">greater_than</option>
                  <option value="less_than">less_than</option>
                  <option value="is_present">is_present</option>
                  <option value="regex">regex</option>
                </select>
                <input
                  type="text"
                  value={cond.value}
                  onChange={(e) => handleUpdateCondition(idx, { value: e.target.value })}
                  placeholder="true"
                  className="col-span-3 px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                />
                <button type="button" onClick={() => handleRemoveCondition(idx)} className="col-span-1 text-[#6A625E] hover:text-[#E06D6D] flex justify-center">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {/* Condition Groups */}
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-[#A49B97]">
                  Nested Condition Groups ({conditionGroups.length})
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setConditionGroups((prev) => [
                      ...prev,
                      { logic: 'AND', conditions: [{ field: 'network.online', operator: 'equals', value: 'true' }] }
                    ])
                  }
                  icon={<Plus className="w-3 h-3" />}
                >
                  Add Condition Group
                </Button>
              </div>
              {conditionGroups.map((group, gIdx) => (
                <div key={gIdx} className="p-2.5 rounded-xl bg-[#121111] border border-[#2B2523] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase text-[#EAB7A4]">Group #{gIdx + 1}</span>
                      <select
                        value={group.logic}
                        onChange={(e) =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) => (i === gIdx ? { ...g, logic: e.target.value as 'AND' | 'OR' } : g))
                          )
                        }
                        className="px-2 py-0.5 text-[11px] rounded border border-[#302A28] bg-[#191716] text-[#EAB7A4]"
                      >
                        <option value="AND">ALL (AND)</option>
                        <option value="OR">ANY (OR)</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx
                                ? { ...g, conditions: [...g.conditions, { field: 'battery.level', operator: 'greater_than', value: '20' }] }
                                : g
                            )
                          )
                        }
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#191716] border border-[#302A28] text-[#EAB7A4]"
                      >
                        + Rule
                      </button>
                      <button
                        type="button"
                        onClick={() => setConditionGroups((prev) => prev.filter((_, i) => i !== gIdx))}
                        className="text-[#6A625E] hover:text-[#E06D6D] p-1"
                        title="Remove group"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {group.conditions.map((gc, cIdx) => (
                    <div key={cIdx} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={gc.field}
                        onChange={(e) =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx
                                ? { ...g, conditions: g.conditions.map((c, j) => (j === cIdx ? { ...c, field: e.target.value } : c)) }
                                : g
                            )
                          )
                        }
                        className="col-span-5 px-2 py-1 text-[11px] font-mono rounded border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                      <select
                        value={gc.operator}
                        onChange={(e) =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx
                                ? { ...g, conditions: g.conditions.map((c, j) => (j === cIdx ? { ...c, operator: e.target.value as ConditionOperator } : c)) }
                                : g
                            )
                          )
                        }
                        className="col-span-3 px-1.5 py-1 text-[11px] rounded border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      >
                        <option value="equals">equals</option>
                        <option value="not_equals">not_equals</option>
                        <option value="contains">contains</option>
                        <option value="not_contains">not_contains</option>
                        <option value="greater_than">greater_than</option>
                        <option value="less_than">less_than</option>
                        <option value="is_present">is_present</option>
                        <option value="regex">regex</option>
                      </select>
                      <input
                        type="text"
                        value={gc.value}
                        onChange={(e) =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx
                                ? { ...g, conditions: g.conditions.map((c, j) => (j === cIdx ? { ...c, value: e.target.value } : c)) }
                                : g
                            )
                          )
                        }
                        className="col-span-3 px-2 py-1 text-[11px] rounded border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setConditionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx ? { ...g, conditions: g.conditions.filter((_, j) => j !== cIdx) } : g
                            )
                          )
                        }
                        className="col-span-1 text-[#6A625E] hover:text-[#E06D6D] flex justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Actions Sequence */}
          <div className="space-y-3 pt-3 border-t border-[#262220]">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-xs font-semibold text-[#F5F0ED]">
                  {uiMode === 'simple'
                    ? `What should TriggerX do? (${actions.length} step${actions.length === 1 ? '' : 's'})`
                    : `Action Sequence (${actions.length})`}{' '}
                  <span className="text-[#EAB7A4]">*</span>
                </label>
                <p className="text-[11px] text-[#A49B97]">
                  {uiMode === 'simple'
                    ? 'Steps run in order from top to bottom. Add apps, links, focus mode, or reminders.'
                    : 'Actions execute sequentially with optional delays, retries, and error policies.'}
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleAddAction}
                icon={<Plus className="w-3.5 h-3.5 text-[#EAB7A4]" />}
                iconPosition="left"
              >
                Add Action
              </Button>
            </div>

            {errors.actions && (
              <p className="text-[11px] text-[#E06D6D] font-medium flex items-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {errors.actions}
              </p>
            )}

            <div className="space-y-2.5">
              {actions.map((action, idx) => {
                const isSensitive = SENSITIVE_FRONTEND_ACTIONS.has(action.type);
                return (
                  <div key={action.id} className="p-3 rounded-xl bg-[#121111] border border-[#302A28] space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[10px] font-mono text-[#EAB7A4] uppercase">Action #{idx + 1}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveAction(idx, -1)}
                          disabled={idx === 0}
                          className="text-[#A49B97] hover:text-[#F5F0ED] disabled:opacity-30 p-1 rounded"
                          aria-label="Move action up"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveAction(idx, 1)}
                          disabled={idx === actions.length - 1}
                          className="text-[#A49B97] hover:text-[#F5F0ED] disabled:opacity-30 p-1 rounded"
                          aria-label="Move action down"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAction(action.id)}
                          className="text-[#6A625E] hover:text-[#E06D6D] p-1 rounded"
                          aria-label="Remove action"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={action.type}
                        onChange={(e) => handleUpdateAction(action.id, { type: e.target.value as ActionType })}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      >
                        {actionTypes.map((at) => (
                          <option key={at.type} value={at.type}>{at.label}</option>
                        ))}
                      </select>

                      <input
                        type="text"
                        list={
                          action.type === 'Open an application' ||
                          action.type === 'Close an application' ||
                          action.type === 'Check if app is running'
                            ? 'triggerx-discovered-apps'
                            : undefined
                        }
                        value={action.target}
                        maxLength={2048}
                        required
                        onChange={(e) => handleUpdateAction(action.id, { target: e.target.value })}
                        placeholder={actionTypes.find((at) => at.type === action.type)?.placeholder || 'Target'}
                        className="sm:col-span-2 px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                      />
                    </div>

                    {/* Step options: Delay, Retries, Error Handling */}
                    {showAdvancedControls && (
                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <input
                        type="number"
                        min={0}
                        max={300000}
                        value={action.delayMs ?? 0}
                        onChange={(e) => handleUpdateAction(action.id, { delayMs: Number(e.target.value) })}
                        placeholder="Delay (ms)"
                        title="Pre-step delay in ms"
                        className="px-2.5 py-1 rounded-lg border border-[#2B2523] bg-[#191716] text-[#A49B97]"
                      />
                      <select
                        value={action.retryCount ?? 0}
                        onChange={(e) => handleUpdateAction(action.id, { retryCount: Number(e.target.value) })}
                        className="px-2.5 py-1 rounded-lg border border-[#2B2523] bg-[#191716] text-[#A49B97]"
                      >
                        <option value={0}>0 retries</option>
                        <option value={1}>1 retry</option>
                        <option value={2}>2 retries</option>
                        <option value={3}>3 retries</option>
                      </select>
                      <select
                        value={action.onError || 'stop'}
                        onChange={(e) => handleUpdateAction(action.id, { onError: e.target.value as 'stop' | 'continue' })}
                        className="px-2.5 py-1 rounded-lg border border-[#2B2523] bg-[#191716] text-[#A49B97]"
                      >
                        <option value="stop">On error: Stop</option>
                        <option value="continue">On error: Continue</option>
                      </select>
                    </div>
                    )}

                    {action.type === 'Send an email' && (() => {
                      const showExtra = uiMode === 'advanced' || Boolean(showEmailExtraById[action.id]) || Boolean(action.configuration?.cc || action.configuration?.bcc || action.configuration?.html);
                      const vars = [
                        '{{user.name}}',
                        '{{user.email}}',
                        '{{workflow.name}}',
                        '{{execution.status}}',
                        '{{execution.error}}',
                        '{{timestamp}}',
                        '{{app.name}}'
                      ];
                      const emailPermOff = settings?.permissions?.emailSending !== true;
                      const feedback = testEmailFeedback[action.id];
                      return (
                        <div className="space-y-2.5 p-3 rounded-lg bg-[#191716] border border-[#2B2523]">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono uppercase text-[#EAB7A4]">
                              Email Delivery ({emailReadyStatus?.configured
                                ? `${String(emailReadyStatus.provider || 'ready').toUpperCase()}${emailReadyStatus.fromMasked ? ` · ${emailReadyStatus.fromMasked}` : ''}`
                                : 'Provider Not Configured'})
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowEmailExtraById((prev) => ({ ...prev, [action.id]: !showExtra }))}
                              className="text-[10px] font-mono text-[#A49B97] hover:text-[#EAB7A4]"
                            >
                              {showExtra ? 'Hide CC / BCC / HTML' : 'Add CC / BCC / HTML'}
                            </button>
                          </div>

                          {emailReadyStatus && !emailReadyStatus.configured && (
                            <div className="text-[11px] text-[#F2B66D] bg-[#221B14] border border-[#523C24] px-3 py-2 rounded-lg">
                              Email provider unavailable: {emailReadyStatus.reason || 'Configure RESEND_API_KEY, SENDGRID_API_KEY, or SMTP_HOST and EMAIL_FROM in backend/.env.'}
                            </div>
                          )}

                          {emailPermOff && (
                            <div className="text-[11px] text-[#F2B66D] bg-[#221B14] border border-[#523C24] px-3 py-2 rounded-lg">
                              Global Email Sending authorization is currently OFF in Settings → Privacy &amp; OS Execution Permissions. Enable it before this workflow runs.
                            </div>
                          )}

                          {showExtra && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={action.configuration?.cc || ''}
                                onChange={(e) => handleUpdateAction(action.id, {
                                  configuration: { ...action.configuration, cc: e.target.value }
                                })}
                                placeholder="CC (comma-separated, optional)"
                                className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                              />
                              <input
                                type="text"
                                value={action.configuration?.bcc || ''}
                                onChange={(e) => handleUpdateAction(action.id, {
                                  configuration: { ...action.configuration, bcc: e.target.value }
                                })}
                                placeholder="BCC (comma-separated, optional)"
                                className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                              />
                            </div>
                          )}

                          <input
                            type="text"
                            value={action.label || ''}
                            maxLength={200}
                            onChange={(e) => handleUpdateAction(action.id, { label: e.target.value })}
                            placeholder="Email subject (e.g. Alert: {{workflow.name}} {{execution.status}})"
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                          />

                          <textarea
                            rows={3}
                            value={action.configuration?.body || ''}
                            onChange={(e) => handleUpdateAction(action.id, {
                              configuration: { ...action.configuration, body: e.target.value }
                            })}
                            placeholder="Plain-text body (e.g. Workflow {{workflow.name}} failed: {{execution.error}} at {{timestamp}})"
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                          />

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-mono text-[#6A625E] mr-1">Insert variable:</span>
                            {vars.map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() =>
                                  handleUpdateAction(action.id, {
                                    configuration: {
                                      ...action.configuration,
                                      body: `${action.configuration?.body || ''}${action.configuration?.body ? ' ' : ''}${v}`
                                    }
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-[#121111] border border-[#302A28] hover:border-[#EAB7A4]/50 text-[10px] font-mono text-[#EAB7A4]"
                              >
                                {v}
                              </button>
                            ))}
                          </div>

                          {showExtra && (
                            <textarea
                              rows={2}
                              value={action.configuration?.html || ''}
                              onChange={(e) => handleUpdateAction(action.id, {
                                configuration: { ...action.configuration, html: e.target.value }
                              })}
                              placeholder="Optional HTML body (e.g. <p>Workflow <b>{{workflow.name}}</b>: {{execution.status}}</p>)"
                              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                            />
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-[10px] text-[#A49B97]">
                              Comma-separated addresses (max 10/field, 20 total). Template vars resolved at run time.
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={testingEmailActionId === action.id || !action.target.trim()}
                              onClick={async () => {
                                setTestingEmailActionId(action.id);
                                setTestEmailFeedback((prev) => {
                                  const copy = { ...prev };
                                  delete copy[action.id];
                                  return copy;
                                });
                                try {
                                  const delivery = await api.sendTestEmail({
                                    to: action.target.trim(),
                                    cc: action.configuration?.cc || '',
                                    bcc: action.configuration?.bcc || '',
                                    subject: action.label?.trim() || 'TriggerX Test Email',
                                    text: action.configuration?.body?.trim() || 'TriggerX workflow test email.',
                                    html: action.configuration?.html?.trim() || ''
                                  });
                                  setTestEmailFeedback((prev) => ({
                                    ...prev,
                                    [action.id]: {
                                      ok: true,
                                      text: `Sent via ${delivery.provider.toUpperCase()} (ID: ${delivery.messageId}).`
                                    }
                                  }));
                                  showToast(`Test email sent via ${delivery.provider}.`, 'success');
                                } catch (err: any) {
                                  const msg = err?.message || 'Test email failed.';
                                  setTestEmailFeedback((prev) => ({
                                    ...prev,
                                    [action.id]: { ok: false, text: msg }
                                  }));
                                  showToast(msg, 'error');
                                } finally {
                                  setTestingEmailActionId(null);
                                }
                              }}
                            >
                              {testingEmailActionId === action.id ? 'Sending Test...' : 'Send Test Email'}
                            </Button>
                          </div>

                          {feedback && (
                            <div className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                              feedback.ok
                                ? 'bg-[#162419] border-[#2C5434] text-[#98D8AA]'
                                : 'bg-[#251514] border-[#5A2D2B] text-[#F5D0CE]'
                            }`}>
                              {feedback.text}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {action.type === 'Docker control' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={action.configuration?.operation || 'ensure_running'}
                          onChange={(e) => handleUpdateAction(action.id, {
                            configuration: { ...action.configuration, operation: e.target.value as any }
                          })}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                        >
                          <option value="ensure_running">Ensure Docker Desktop is running</option>
                          <option value="start_container">Start named container</option>
                          <option value="stop_container">Stop named container</option>
                        </select>
                        <input
                          type="text"
                          value={action.configuration?.containerName || ''}
                          onChange={(e) => handleUpdateAction(action.id, {
                            configuration: { ...action.configuration, containerName: e.target.value }
                          })}
                          placeholder="Container name (optional unless starting/stopping)"
                          className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                        />
                      </div>
                    )}

                    {action.type === 'Wait for port' && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[11px] text-[#A49B97]">Timeout (ms):</span>
                        <input
                          type="number"
                          min={1000}
                          max={60000}
                          value={action.configuration?.timeoutMs ?? 20000}
                          onChange={(e) => handleUpdateAction(action.id, {
                            configuration: { ...action.configuration, timeoutMs: Number(e.target.value) }
                          })}
                          className="w-28 px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                        />
                      </div>
                    )}

                    {action.type === 'Conditional branch' && (
                      <div className="p-3 rounded-lg bg-[#191716] border border-[#2B2523] space-y-3">
                        <div className="text-[10px] font-mono uppercase text-[#EAB7A4]">
                          If Condition → Multi-Step THEN / ELSE Branches
                        </div>
                        <div className="grid grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={action.configuration?.condition?.field || 'app.name'}
                            onChange={(e) => handleUpdateAction(action.id, {
                              configuration: {
                                ...action.configuration,
                                condition: {
                                  field: e.target.value,
                                  operator: action.configuration?.condition?.operator || 'contains',
                                  value: action.configuration?.condition?.value || ''
                                }
                              }
                            })}
                            placeholder="Field (e.g. battery.level, day.isWeekday)"
                            className="col-span-5 px-2.5 py-1 text-xs font-mono rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                          />
                          <select
                            value={action.configuration?.condition?.operator || 'contains'}
                            onChange={(e) => handleUpdateAction(action.id, {
                              configuration: {
                                ...action.configuration,
                                condition: {
                                  field: action.configuration?.condition?.field || 'app.name',
                                  operator: e.target.value as ConditionOperator,
                                  value: action.configuration?.condition?.value || ''
                                }
                              }
                            })}
                            className="col-span-3 px-2 py-1 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                          >
                            <option value="equals">equals</option>
                            <option value="not_equals">not_equals</option>
                            <option value="contains">contains</option>
                            <option value="not_contains">not_contains</option>
                            <option value="greater_than">greater_than</option>
                            <option value="less_than">less_than</option>
                            <option value="is_present">is_present</option>
                            <option value="regex">regex</option>
                          </select>
                          <input
                            type="text"
                            value={action.configuration?.condition?.value || ''}
                            onChange={(e) => handleUpdateAction(action.id, {
                              configuration: {
                                ...action.configuration,
                                condition: {
                                  field: action.configuration?.condition?.field || 'app.name',
                                  operator: action.configuration?.condition?.operator || 'contains',
                                  value: e.target.value
                                }
                              }
                            })}
                            placeholder="Expected value"
                            className="col-span-4 px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                          />
                        </div>

                        {(['thenActions', 'elseActions'] as const).map((branchKey) => {
                          const branchLabel = branchKey === 'thenActions' ? 'THEN Branch' : 'ELSE Branch (Optional)';
                          const branchItems = action.configuration?.[branchKey] || [];
                          return (
                            <div key={branchKey} className="space-y-1.5 pt-1 border-t border-[#262220]">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono uppercase text-[#A49B97]">
                                  {branchLabel} ({branchItems.length} step{branchItems.length === 1 ? '' : 's'})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextStep: ActionItem = {
                                      id: `${branchKey}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                                      type: 'Show a notification',
                                      target: branchKey === 'thenActions' ? 'Branch matched' : 'Branch fallback'
                                    };
                                    handleUpdateAction(action.id, {
                                      configuration: {
                                        ...action.configuration,
                                        [branchKey]: [...branchItems, nextStep]
                                      }
                                    });
                                  }}
                                  className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#121111] border border-[#302A28] text-[#EAB7A4]"
                                >
                                  + Add {branchKey === 'thenActions' ? 'THEN' : 'ELSE'} step
                                </button>
                              </div>
                              {branchItems.map((sub, subIdx) => {
                                const subSensitive = SENSITIVE_FRONTEND_ACTIONS.has(sub.type);
                                return (
                                  <div key={sub.id || subIdx} className="space-y-1.5 bg-[#121111] p-2 rounded-lg border border-[#2B2523]">
                                    <div className="grid grid-cols-12 gap-2 items-center">
                                      <select
                                        value={sub.type}
                                        onChange={(e) => {
                                          const nextList = branchItems.map((item, i) =>
                                            i === subIdx ? { ...item, type: e.target.value as ActionType } : item
                                          );
                                          handleUpdateAction(action.id, {
                                            configuration: { ...action.configuration, [branchKey]: nextList }
                                          });
                                        }}
                                        className="col-span-5 px-2 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                                      >
                                        {actionTypes
                                          .filter((at) => at.type !== 'Conditional branch')
                                          .map((at) => (
                                            <option key={at.type} value={at.type}>{at.type}</option>
                                          ))}
                                      </select>
                                      <input
                                        type="text"
                                        list={
                                          sub.type === 'Open an application' ||
                                          sub.type === 'Close an application' ||
                                          sub.type === 'Check if app is running'
                                            ? 'triggerx-discovered-apps'
                                            : undefined
                                        }
                                        value={sub.target}
                                        onChange={(e) => {
                                          const nextList = branchItems.map((item, i) =>
                                            i === subIdx ? { ...item, target: e.target.value } : item
                                          );
                                          handleUpdateAction(action.id, {
                                            configuration: { ...action.configuration, [branchKey]: nextList }
                                          });
                                        }}
                                        placeholder="Target application, URL, or message"
                                        className="col-span-6 px-2.5 py-1 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextList = branchItems.filter((_, i) => i !== subIdx);
                                          handleUpdateAction(action.id, {
                                            configuration: { ...action.configuration, [branchKey]: nextList }
                                          });
                                        }}
                                        className="col-span-1 text-[#6A625E] hover:text-[#E06D6D] flex justify-center"
                                        title="Remove branch action"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    {subSensitive && (
                                      <label className="flex items-center gap-2 text-[10px] text-[#F2B66D] cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(sub.consentGranted)}
                                          onChange={(e) => {
                                            const nextList = branchItems.map((item, i) =>
                                              i === subIdx ? { ...item, consentGranted: e.target.checked } : item
                                            );
                                            handleUpdateAction(action.id, {
                                              configuration: { ...action.configuration, [branchKey]: nextList }
                                            });
                                          }}
                                          className="accent-[#EAB7A4]"
                                        />
                                        <span>Explicit consent to run sensitive "{sub.type}" inside branch</span>
                                      </label>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {action.type === 'Make an HTTP request' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={action.configuration?.method || 'GET'}
                          onChange={(e) => handleUpdateAction(action.id, {
                            configuration: { ...action.configuration, method: e.target.value as any }
                          })}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                        >
                          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                        <textarea
                          value={action.configuration?.body || ''}
                          onChange={(e) => handleUpdateAction(action.id, {
                            configuration: { ...action.configuration, body: e.target.value }
                          })}
                          placeholder="Optional JSON body"
                          className="sm:col-span-2 px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                        />
                      </div>
                    )}

                    {isSensitive && (
                      <label className="flex items-center gap-2 text-[11px] text-[#F2B66D] bg-[#221B14] border border-[#523C24] px-3 py-2 rounded-lg cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(action.consentGranted)}
                          onChange={(e) => handleUpdateAction(action.id, { consentGranted: e.target.checked })}
                          className="accent-[#EAB7A4]"
                        />
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>Explicit consent: allow TriggerX to execute "{action.type}" on "{action.target || 'target'}".</span>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Autocomplete catalog populated from paired devices' discovered Windows apps */}
          <datalist id="triggerx-discovered-apps">
            {Array.from(
              new Set([
                'VS Code',
                'IntelliJ IDEA',
                'Chrome',
                'Postman',
                'Docker Desktop',
                'Slack',
                'Zoom',
                'Microsoft Teams',
                ...devices.flatMap((d) => [
                  ...(d.discoveredAppsCatalog || []).map((c) => c.displayName).filter(Boolean),
                  ...Object.keys(d.appPaths || {})
                ])
              ])
            ).map((appName) => (
              <option key={appName} value={appName} />
            ))}
          </datalist>

          {/* Enabled toggle */}
          <div className="pt-3 border-t border-[#262220] flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-[#F5F0ED]">
                {isEditMode ? 'Automation enabled' : 'Enable Automation Immediately'}
              </div>
              <div className="text-[11px] text-[#A49B97]">
                Synchronized across your paired devices
              </div>
            </div>

            <Toggle checked={enabled} onChange={setEnabled} id="enable-automation" />
          </div>
        </form>

        <div className="px-6 py-4 border-t border-[#302A28] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#141211]">
          <Button type="button" variant="ghost" size="sm" onClick={closeCreateModal}>
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void submitAutomationForm(true)}
              disabled={isSubmitting}
              icon={<Play className="w-3.5 h-3.5 text-[#EAB7A4]" />}
            >
              {isSubmitting ? 'Saving...' : 'Save & Test Run'}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={isSubmitting}
              icon={<CheckCircle2 className="w-4 h-4 stroke-[2.5]" />}
              iconPosition="right"
              className="shadow-peach-glow-subtle font-semibold"
            >
              {isSubmitting
                ? 'Saving...'
                : (isEditMode ? 'Save Changes' : 'Create automation')}
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
