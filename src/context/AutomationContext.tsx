import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  Automation,
  ActivityEvent,
  CreateAutomationFormData,
  ExecutionRecord,
  ExecutionStats,
  InAppNotification,
  DeviceInfo
} from '../types';
import { api, BackendUserSettings } from '../lib/api';
import { getRealtimeSocket, disconnectRealtimeSocket } from '../lib/realtime';
import { usePolling } from '../hooks/usePolling';
import { useDeviceTriggers } from '../hooks/useDeviceTriggers';
import { useAuth } from './auth';

export interface ToastInfo {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface AutomationContextType {
  automations: Automation[];
  activities: ActivityEvent[];
  executions: ExecutionRecord[];
  notifications: InAppNotification[];
  devices: DeviceInfo[];
  onlineDevice: DeviceInfo | null;
  globalPaused: boolean;
  unreadNotificationCount: number;
  runningAutomationIds: string[];
  executionStatuses: Record<string, ExecutionRecord['status']>;
  stats: {
    total: number;
    totalRuns: number;
    active: number;
    successfulRuns: number;
    failedRuns: number;
    timeSaved: string;
    successRate: number;
  };
  executionStats: ExecutionStats;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingNotifications: boolean;
  error: string | null;
  refreshData: () => Promise<void>;
  refreshDevices: () => Promise<void>;
  emergencyStop: () => Promise<void>;
  toggleGlobalPause: () => Promise<void>;
  isCreateModalOpen: boolean;
  prefillData: Partial<CreateAutomationFormData> | null;
  editingAutomationId: string | null;
  selectedActivity: ActivityEvent | null;
  isActivityModalOpen: boolean;
  toasts: ToastInfo[];
  openCreateModal: (prefill?: Partial<CreateAutomationFormData>) => void;
  openEditModal: (automation: Automation) => void;
  closeCreateModal: () => void;
  openActivityModal: (activity: ActivityEvent) => void;
  closeActivityModal: () => void;
  toggleAutomation: (id: string) => Promise<boolean>;
  duplicateAutomation: (id: string) => Promise<Automation | null>;
  runAutomation: (id: string, deviceId?: string) => Promise<void>;
  cancelExecution: (executionId: string) => Promise<void>;
  retryExecution: (executionId: string) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearNotifications: () => Promise<void>;
  deleteAutomation: (id: string) => Promise<boolean>;
  addAutomation: (data: CreateAutomationFormData) => Promise<Automation | null>;
  updateAutomation: (id: string, data: CreateAutomationFormData) => Promise<Automation | null>;
  showToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  removeToast: (id: string) => void;
  settings: BackendUserSettings | null;
  isLoadingSettings: boolean;
  uiMode: 'simple' | 'advanced';
  setUiMode: (mode: 'simple' | 'advanced') => Promise<void>;
  updateSettings: (updates: Partial<BackendUserSettings>) => Promise<boolean>;
  refreshSettings: () => Promise<void>;
}

const AutomationContext = createContext<AutomationContextType | undefined>(undefined);

export const AutomationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [runningAutomationIds, setRunningAutomationIds] = useState<string[]>([]);
  const [executionStatuses, setExecutionStatuses] = useState<Record<string, ExecutionRecord['status']>>({});
  const [executionStats, setExecutionStats] = useState<ExecutionStats>({
    totalRuns: 0,
    successfulRuns: 0,
    failedRuns: 0,
    cancelledRuns: 0,
    pendingRuns: 0,
    runningRuns: 0,
    avgDurationMs: 0,
    successRate: 0
  });
  const [settings, setSettings] = useState<BackendUserSettings | null>(null);
  const [localUiMode, setLocalUiMode] = useState<'simple' | 'advanced'>(() => {
    try {
      const saved = localStorage.getItem('triggerx_ui_mode');
      return saved === 'advanced' ? 'advanced' : 'simple';
    } catch {
      return 'simple';
    }
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(true);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [prefillData, setPrefillData] = useState<Partial<CreateAutomationFormData> | null>(null);
  const [editingAutomationId, setEditingAutomationId] = useState<string | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<ActivityEvent | null>(null);
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastInfo[]>([]);
  const syncInFlightRef = React.useRef(false);
  const pollErrorActiveRef = React.useRef(false);
  const notificationsVersionRef = React.useRef(0);
  const notificationMutationsRef = React.useRef(0);

  useDeviceTriggers(user?.id ?? null, automations, isLoading);

  const showToast = useCallback((message: string, type: 'info' | 'success' | 'warning' | 'error' = 'success') => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 6);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const [automationsRes, activitiesRes, executionsRes, executionStatsRes, devicesRes] = await Promise.all([
        api.getAutomations({ limit: 50 }),
        api.getActivities({ limit: 50 }),
        api.getExecutions({ limit: 25 }).catch(() => [] as ExecutionRecord[]),
        api.getExecutionStats(),
        api.getDevices().catch(() => [] as DeviceInfo[])
      ]);

      setAutomations(automationsRes.items);
      setActivities(activitiesRes.items);
      setExecutions(executionsRes);
      setExecutionStats(executionStatsRes);
      setDevices(devicesRes);
    } catch (err: any) {
      const msg = err.message || 'Failed to connect to backend server';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [showToast]);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.getDevices();
      setDevices(list);
    } catch {
      // ignore transient poll error
    }
  }, []);

  const applyNotificationSnapshot = useCallback((
    snapshot: { notifications: InAppNotification[]; unreadCount: number },
    requestVersion: number
  ) => {
    if (
      requestVersion !== notificationsVersionRef.current ||
      notificationMutationsRef.current > 0
    ) return;

    setNotifications((current) => (
      JSON.stringify(current) === JSON.stringify(snapshot.notifications)
        ? current
        : snapshot.notifications
    ));
    setUnreadNotificationCount((current) => (
      current === snapshot.unreadCount ? current : snapshot.unreadCount
    ));
  }, []);

  const fetchNotifications = useCallback(async (showLoading = false) => {
    const requestVersion = notificationsVersionRef.current;
    if (showLoading) setIsLoadingNotifications(true);
    try {
      const snapshot = await api.getNotifications(50);
      applyNotificationSnapshot(snapshot, requestVersion);
    } catch {
      // ignore
    } finally {
      if (showLoading) setIsLoadingNotifications(false);
    }
  }, [applyNotificationSnapshot]);

  const beginNotificationMutation = useCallback(() => {
    notificationsVersionRef.current += 1;
    notificationMutationsRef.current += 1;
  }, []);

  const finishNotificationMutation = useCallback(() => {
    notificationMutationsRef.current = Math.max(0, notificationMutationsRef.current - 1);
    notificationsVersionRef.current += 1;
    if (notificationMutationsRef.current === 0) {
      void fetchNotifications();
    }
  }, [fetchNotifications]);

  const syncLatestData = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    const notificationRequestVersion = notificationsVersionRef.current;

    try {
      const results = await Promise.allSettled([
        api.getAutomations({ limit: 50 }),
        api.getActivities({ limit: 50 }),
        api.getExecutions({ limit: 25 }),
        api.getExecutionStats(),
        api.getNotifications(50),
        api.getDevices()
      ] as const);

      const [automationsResult, activitiesResult, executionsResult, statsResult, notificationsResult, devicesResult] = results;
      const errors: unknown[] = [];

      if (automationsResult.status === 'fulfilled') {
        setAutomations((current) => (
          JSON.stringify(current) === JSON.stringify(automationsResult.value.items)
            ? current
            : automationsResult.value.items
        ));
      } else {
        errors.push(automationsResult.reason);
      }

      if (activitiesResult.status === 'fulfilled') {
        setActivities((current) => (
          JSON.stringify(current) === JSON.stringify(activitiesResult.value.items)
            ? current
            : activitiesResult.value.items
        ));
      } else {
        errors.push(activitiesResult.reason);
      }

      if (executionsResult.status === 'fulfilled') {
        setExecutions((current) => (
          JSON.stringify(current) === JSON.stringify(executionsResult.value)
            ? current
            : executionsResult.value
        ));
      }

      if (statsResult.status === 'fulfilled') {
        setExecutionStats((current) => (
          JSON.stringify(current) === JSON.stringify(statsResult.value)
            ? current
            : statsResult.value
        ));
      } else {
        errors.push(statsResult.reason);
      }

      if (notificationsResult.status === 'fulfilled') {
        applyNotificationSnapshot(notificationsResult.value, notificationRequestVersion);
      } else {
        errors.push(notificationsResult.reason);
      }

      if (devicesResult.status === 'fulfilled') {
        setDevices((current) => (
          JSON.stringify(current) === JSON.stringify(devicesResult.value)
            ? current
            : devicesResult.value
        ));
      }

      if (errors.length > 0) {
        if (!pollErrorActiveRef.current) {
          pollErrorActiveRef.current = true;
        }
      } else {
        pollErrorActiveRef.current = false;
        setError(null);
      }
    } finally {
      syncInFlightRef.current = false;
    }
  }, [applyNotificationSnapshot]);

  const fetchSettings = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const data = await api.getSettings();
      setSettings(data);
    } catch {
      // ignore
    } finally {
      setIsLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
    void fetchSettings();
    void fetchNotifications(true);
  }, [fetchData, fetchNotifications, fetchSettings]);

  usePolling(syncLatestData, 2500, !isLoading);

  useEffect(() => {
    const socket = getRealtimeSocket();
    const handleDataChanged = () => { void syncLatestData(); };
    const handleSettingsSynced = () => { void fetchSettings(); };
    const handleNotificationCreated = () => { void syncLatestData(); };
    const handlePauseChanged = (payload: { globalPaused?: boolean }) => {
      setSettings((prev) => prev ? { ...prev, globalPaused: Boolean(payload?.globalPaused) } : prev);
    };
    const handleEmergencyStop = () => {
      setSettings((prev) => prev ? { ...prev, globalPaused: true } : prev);
      void syncLatestData();
    };

    socket.on('notification.created', handleNotificationCreated);
    socket.on('notifications.changed', handleDataChanged);
    socket.on('execution.updated', handleDataChanged);
    socket.on('automation.synced', handleDataChanged);
    socket.on('recommendations.synced', handleDataChanged);
    socket.on('settings.synced', handleSettingsSynced);
    socket.on('device.status', handleDataChanged);
    socket.on('device.telemetry', handleDataChanged);
    socket.on('system.pause_changed', handlePauseChanged);
    socket.on('system.emergency_stop', handleEmergencyStop);
    socket.on('connect', handleDataChanged);

    return () => {
      socket.off('notification.created', handleNotificationCreated);
      socket.off('notifications.changed', handleDataChanged);
      socket.off('execution.updated', handleDataChanged);
      socket.off('automation.synced', handleDataChanged);
      socket.off('recommendations.synced', handleDataChanged);
      socket.off('settings.synced', handleSettingsSynced);
      socket.off('device.status', handleDataChanged);
      socket.off('device.telemetry', handleDataChanged);
      socket.off('system.pause_changed', handlePauseChanged);
      socket.off('system.emergency_stop', handleEmergencyStop);
      socket.off('connect', handleDataChanged);
    };
  }, [syncLatestData, fetchSettings]);

  useEffect(() => {
    return () => {
      disconnectRealtimeSocket();
    };
  }, []);

  const refreshData = async () => {
    await fetchData(true);
  };

  const refreshSettings = async () => {
    await fetchSettings();
  };

  const emergencyStop = async () => {
    try {
      const res = await api.emergencyStop();
      setSettings((prev) => prev ? { ...prev, globalPaused: true } : prev);
      showToast(
        `Emergency Stop active: ${res.abortedActiveCount} running workflow(s) cancelled, all triggers paused.`,
        'warning'
      );
      await fetchData(true);
    } catch (err: any) {
      showToast(err.message || 'Emergency Stop failed.', 'error');
    }
  };

  const toggleGlobalPause = async () => {
    const nextPaused = !settings?.globalPaused;
    try {
      const res = await api.setGlobalPause(nextPaused);
      setSettings((prev) => prev ? { ...prev, globalPaused: res.globalPaused } : prev);
      showToast(
        res.globalPaused ? 'All automations paused globally.' : 'Automations resumed.',
        res.globalPaused ? 'warning' : 'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Could not update global pause state.', 'error');
    }
  };

  const openCreateModal = (prefill?: Partial<CreateAutomationFormData>) => {
    setEditingAutomationId(null);
    setPrefillData(prefill || null);
    setIsCreateModalOpen(true);
  };

  const openEditModal = (automation: Automation) => {
    setEditingAutomationId(automation.id);
    setPrefillData({
      name: automation.name,
      description: automation.description,
      category: automation.category,
      triggerType: automation.triggerType,
      triggerConfig: automation.triggerConfig || {},
      conditionLogic: automation.conditionLogic || 'AND',
      conditions: automation.conditions || [],
      conditionGroups: automation.conditionGroups || [],
      priority: automation.priority ?? 5,
      cooldownSeconds: automation.cooldownSeconds ?? 0,
      allowConcurrent: Boolean(automation.allowConcurrent),
      executionLimit: automation.executionLimit,
      estimatedMinutesSaved: automation.estimatedMinutesSaved ?? 5,
      deviceId: automation.deviceId ?? null,
      deviceRoutingMode: automation.deviceId ? 'specific' : (automation.deviceRoutingMode || 'recent_online'),
      actions: automation.actions,
      enabled: automation.enabled
    });
    setIsCreateModalOpen(true);
  };

  const closeCreateModal = () => {
    setIsCreateModalOpen(false);
    setPrefillData(null);
    setEditingAutomationId(null);
  };

  const openActivityModal = (activity: ActivityEvent) => {
    setSelectedActivity(activity);
    setIsActivityModalOpen(true);
  };

  const closeActivityModal = () => {
    setIsActivityModalOpen(false);
    setSelectedActivity(null);
  };

  const toggleAutomation = async (id: string): Promise<boolean> => {
    const current = automations.find((a) => a.id === id);
    if (!current) return false;

    const nextEnabled = !current.enabled;
    const nextStatus = nextEnabled ? 'active' : 'paused';

    setAutomations((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, enabled: nextEnabled, status: nextStatus }
          : item
      )
    );

    try {
      const updated = await api.toggleAutomationEnabled(id, nextEnabled);
      setAutomations((prev) =>
        prev.map((item) => (item.id === id ? updated : item))
      );
      showToast(`"${updated.name}" is now ${nextStatus}.`, 'info');
      return true;
    } catch (err: any) {
      setAutomations((prev) =>
        prev.map((item) => (item.id === id ? current : item))
      );
      showToast(err.message || 'Failed to update automation status.', 'error');
      return false;
    }
  };

  const runAutomation = async (id: string, deviceId?: string): Promise<void> => {
    const target = automations.find((a) => a.id === id);
    if (!target) return;

    setRunningAutomationIds((ids) => ids.includes(id) ? ids : [...ids, id]);
    const targetLabel = deviceId
      ? devices.find((d) => d.deviceId === deviceId)?.name || deviceId
      : '';
    showToast(`Starting "${target.name}"${targetLabel ? ` on ${targetLabel}` : ''}...`, 'info');
    try {
      let execution: ExecutionRecord = await api.runAutomation(id, deviceId);
      setExecutionStatuses((statuses) => ({ ...statuses, [id]: execution.status }));
      const deadline = Date.now() + 60_000;
      while ((execution.status === 'pending' || execution.status === 'running') && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        execution = await api.getExecution(execution.id);
        setExecutionStatuses((statuses) => statuses[id] === execution.status
          ? statuses
          : { ...statuses, [id]: execution.status });
      }

      await fetchData(true);
      await fetchNotifications();
      if (execution.status === 'success') {
        showToast(`"${target.name}" completed successfully in ${execution.durationMs ?? 0}ms.`, 'success');
      } else if (execution.status === 'failed') {
        showToast(`"${target.name}" failed: ${execution.error || 'An action failed.'}`, 'error');
      } else if (execution.status === 'cancelled') {
        showToast(`"${target.name}" was skipped or cancelled: ${execution.error || ''}`, 'warning');
      } else {
        showToast(`"${target.name}" is still running.`, 'info');
      }
    } catch (err: any) {
      showToast(err.message || 'Unable to start or track this execution.', 'error');
      await fetchData(true);
    } finally {
      setRunningAutomationIds((ids) => ids.filter((runningId) => runningId !== id));
    }
  };

  const duplicateAutomation = async (id: string): Promise<Automation | null> => {
    try {
      const copy = await api.duplicateAutomation(id);
      setAutomations((prev) => [copy, ...prev]);
      showToast(`Duplicated "${copy.name}".`, 'success');
      return copy;
    } catch (err: any) {
      showToast(err.message || 'Failed to duplicate automation.', 'error');
      return null;
    }
  };

  const cancelExecution = async (executionId: string): Promise<void> => {
    try {
      const cancelled = await api.cancelExecution(executionId);
      setExecutions((prev) => prev.map((e) => (e.id === executionId ? cancelled : e)));
      showToast('Execution cancelled.', 'warning');
      await fetchData(true);
    } catch (err: any) {
      showToast(err.message || 'Could not cancel execution.', 'error');
    }
  };

  const retryExecution = async (executionId: string): Promise<void> => {
    try {
      const retried = await api.retryExecution(executionId);
      setExecutions((prev) => [retried, ...prev]);
      showToast(`Retried "${retried.automationName || 'workflow'}".`, 'info');
      await fetchData(true);
    } catch (err: any) {
      showToast(err.message || 'Could not retry failed execution.', 'error');
    }
  };

  const markNotificationRead = async (id: string) => {
    const target = notifications.find((item) => item.id === id);
    if (!target || target.readAt) return;

    beginNotificationMutation();
    const readAt = new Date().toISOString();
    setNotifications((items) => items.map((item) => (
      item.id === id ? { ...item, readAt } : item
    )));
    setUnreadNotificationCount((count) => Math.max(0, count - 1));

    try {
      await api.markNotificationRead(id);
    } catch (err: any) {
      showToast(err.message || 'Could not mark notification as read.', 'error');
    } finally {
      finishNotificationMutation();
    }
  };

  const markAllNotificationsRead = async () => {
    if (unreadNotificationCount === 0) return;

    beginNotificationMutation();
    const readAt = new Date().toISOString();
    setNotifications((items) => items.map((item) => (
      item.readAt ? item : { ...item, readAt }
    )));
    setUnreadNotificationCount(0);

    try {
      await api.markAllNotificationsRead();
    } catch (err: any) {
      showToast(err.message || 'Could not mark notifications as read.', 'error');
    } finally {
      finishNotificationMutation();
    }
  };

  const deleteNotification = async (id: string) => {
    const target = notifications.find((item) => item.id === id);
    if (!target) return;

    beginNotificationMutation();
    setNotifications((items) => items.filter((item) => item.id !== id));
    if (!target.readAt) {
      setUnreadNotificationCount((count) => Math.max(0, count - 1));
    }

    try {
      await api.deleteNotification(id);
    } catch (err: any) {
      showToast(err.message || 'Could not delete notification.', 'error');
    } finally {
      finishNotificationMutation();
    }
  };

  const clearNotifications = async () => {
    if (notifications.length === 0) return;
    const confirmed = window.confirm('Clear all notifications? This cannot be undone.');
    if (!confirmed) return;

    beginNotificationMutation();
    setNotifications([]);
    setUnreadNotificationCount(0);

    try {
      await api.clearNotifications();
    } catch (err: any) {
      showToast(err.message || 'Could not clear notifications.', 'error');
    } finally {
      finishNotificationMutation();
    }
  };

  const deleteAutomation = async (id: string): Promise<boolean> => {
    const target = automations.find((a) => a.id === id);
    if (!target) return false;

    setAutomations((prev) => prev.filter((a) => a.id !== id));

    try {
      await api.deleteAutomation(id);
      showToast(`Removed "${target.name}".`, 'info');
      return true;
    } catch (err: any) {
      setAutomations((prev) => [target, ...prev]);
      showToast(err.message || 'Failed to delete automation.', 'error');
      return false;
    }
  };

  const addAutomation = async (data: CreateAutomationFormData): Promise<Automation | null> => {
    try {
      const created = await api.createAutomation(data);
      setAutomations((prev) => [created, ...prev]);
      showToast(`Automation "${created.name}" created and saved!`, 'success');
      closeCreateModal();
      return created;
    } catch (err: any) {
      showToast(err.message || 'Failed to save automation.', 'error');
      return null;
    }
  };

  const updateAutomation = async (id: string, data: CreateAutomationFormData): Promise<Automation | null> => {
    const existing = automations.find((item) => item.id === id);
    const payload: CreateAutomationFormData = {
      ...data,
      ...(typeof existing?.syncVersion === 'number' && data.baseSyncVersion === undefined
        ? { baseSyncVersion: existing.syncVersion }
        : {})
    };

    try {
      const updated = await api.updateAutomation(id, payload);
      setAutomations((prev) => prev.map((item) => (item.id === id ? updated : item)));
      showToast(`Automation "${updated.name}" updated.`, 'success');
      closeCreateModal();
      return updated;
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('updated on another device')) {
        void syncLatestData();
      }
      showToast(err.message || 'Failed to update automation.', 'error');
      return null;
    }
  };

  const updateSettings = async (updates: Partial<BackendUserSettings>): Promise<boolean> => {
    try {
      const updated = await api.updateSettings(updates);
      setSettings(updated);
      if (updated.uiMode === 'simple' || updated.uiMode === 'advanced') {
        setLocalUiMode(updated.uiMode);
        try {
          localStorage.setItem('triggerx_ui_mode', updated.uiMode);
        } catch {
          // ignore storage errors
        }
      }
      showToast('Workspace settings saved.', 'success');
      return true;
    } catch (err: any) {
      showToast(err.message || 'Failed to update settings.', 'error');
      return false;
    }
  };

  const uiMode: 'simple' | 'advanced' =
    settings?.uiMode === 'advanced' || settings?.uiMode === 'simple'
      ? settings.uiMode
      : localUiMode;

  const setUiMode = useCallback(async (mode: 'simple' | 'advanced') => {
    setLocalUiMode(mode);
    try {
      localStorage.setItem('triggerx_ui_mode', mode);
    } catch {
      // ignore storage errors
    }
    setSettings((prev) => (prev ? { ...prev, uiMode: mode } : prev));
    try {
      const updated = await api.updateSettings({ uiMode: mode });
      setSettings(updated);
      showToast(
        mode === 'simple'
          ? 'Switched to Simple Mode — streamlined for everyday workflows.'
          : 'Switched to Advanced Mode — full technical controls visible.',
        'info'
      );
    } catch {
      // Keep local preference active even if offline
    }
  }, [showToast]);

  const activeCount = automations.filter((a) => a.status === 'active').length;
  const totalEstimatedMins = automations.reduce(
    (sum, a) => sum + (a.runsCount * (a.estimatedMinutesSaved ?? 5)),
    0
  );
  const hoursSaved = (totalEstimatedMins / 60).toFixed(1);
  const onlineDevice = devices.find((d) => d.status === 'online') || null;
  const globalPaused = Boolean(settings?.globalPaused);

  return (
    <AutomationContext.Provider
      value={{
        automations,
        activities,
        executions,
        notifications,
        devices,
        onlineDevice,
        globalPaused,
        unreadNotificationCount,
        runningAutomationIds,
        executionStatuses,
        stats: {
          total: automations.length,
          totalRuns: executionStats.totalRuns,
          active: activeCount,
          successfulRuns: executionStats.successfulRuns,
          failedRuns: executionStats.failedRuns,
          timeSaved: `${hoursSaved} hours`,
          successRate: executionStats.successRate
        },
        executionStats,
        isLoading,
        isRefreshing,
        isLoadingNotifications,
        error,
        refreshData,
        refreshDevices,
        emergencyStop,
        toggleGlobalPause,
        isCreateModalOpen,
        prefillData,
        editingAutomationId,
        selectedActivity,
        isActivityModalOpen,
        toasts,
        openCreateModal,
        openEditModal,
        closeCreateModal,
        openActivityModal,
        closeActivityModal,
        toggleAutomation,
        duplicateAutomation,
        runAutomation,
        cancelExecution,
        retryExecution,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        clearNotifications,
        deleteAutomation,
        addAutomation,
        updateAutomation,
        showToast,
        removeToast,
        settings,
        isLoadingSettings,
        uiMode,
        setUiMode,
        updateSettings,
        refreshSettings
      }}
    >
      {children}
    </AutomationContext.Provider>
  );
};

export const useAutomations = () => {
  const context = useContext(AutomationContext);
  if (!context) {
    throw new Error('useAutomations must be used within an AutomationProvider');
  }
  return context;
};
