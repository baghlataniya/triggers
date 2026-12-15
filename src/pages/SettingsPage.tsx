import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  User,
  Bell,
  Shield,
  Save,
  Terminal,
  Calendar,
  Trash2,
  Plus,
  OctagonAlert,
  Pause,
  Play,
  History
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Toggle } from '../components/ui/Toggle';
import { Badge } from '../components/ui/Badge';
import { useAutomations } from '../context/AutomationContext';
import { api, formatRelativeTime, getApiBaseUrl, probeServerHealth, setRuntimeApiUrl } from '../lib/api';
import { disconnectRealtimeSocket } from '../lib/realtime';
import {
  getDesktopAutoLaunch,
  isElectronDesktop,
  openDesktopLogsFolder,
  setDesktopAutoLaunch
} from '../lib/desktopBridge';
import { AuditLogEntry, CalendarEventItem } from '../types';
import {
  enableDesktopPush,
  getDesktopPushSubscription,
  requestDesktopNotificationPermission,
  sendTestDesktopNotification,
  supportsBrowserNotifications,
  serializePushSubscription,
  supportsDesktopPush
} from '../lib/desktopPush';

export const SettingsPage: React.FC = () => {
  const {
    showToast,
    settings,
    updateSettings,
    uiMode,
    setUiMode,
    onlineDevice,
    devices,
    globalPaused,
    toggleGlobalPause,
    emergencyStop
  } = useAutomations();

  const [workspaceName, setWorkspaceName] = useState('Engineering Workspace');
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata (UTC+5:30)');

  const [notifyFailures, setNotifyFailures] = useState(true);
  const [notifyMorningDigest, setNotifyMorningDigest] = useState(true);
  const [notifyDevices, setNotifyDevices] = useState(true);
  const [notifyRecommendations, setNotifyRecommendations] = useState(true);
  const [soundEffects, setSoundEffects] = useState(false);
  const [desktopBanners, setDesktopBanners] = useState(false);
  const [activityTracking, setActivityTracking] = useState(true);
  const [startupEnabled, setStartupEnabled] = useState(false);
  const [desktopPermission, setDesktopPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (supportsBrowserNotifications() ? Notification.permission : 'unsupported')
  );
  const [hasPushSubscription, setHasPushSubscription] = useState(false);
  const [isUpdatingDesktopPush, setIsUpdatingDesktopPush] = useState(false);
  const [isSendingTestNotification, setIsSendingTestNotification] = useState(false);
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem('triggerx_api_url') || getApiBaseUrl();
  });

  // Real persisted permissions
  const [permAccessibility, setPermAccessibility] = useState(true);
  const [permFullDisk, setPermFullDisk] = useState(true);
  const [permNetwork, setPermNetwork] = useState(true);
  const [permProcessControl, setPermProcessControl] = useState(true);
  const [permDocker, setPermDocker] = useState(true);
  const [permCalendar, setPermCalendar] = useState(true);
  const [permShellExecution, setPermShellExecution] = useState(false);
  const [permEmailSending, setPermEmailSending] = useState(false);

  // Test email state
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testEmailSubject, setTestEmailSubject] = useState('TriggerX Email Integration Test');
  const [testEmailBody, setTestEmailBody] = useState('TriggerX verified outbound email delivery from Settings.');
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [testEmailOutcome, setTestEmailOutcome] = useState<{ ok: boolean; text: string } | null>(null);

  // Calendar & Audit logs
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventMeetingUrl, setNewEventMeetingUrl] = useState('');
  const [newEventTags, setNewEventTags] = useState('interview');
  const [calendarIcsUrl, setCalendarIcsUrl] = useState('');
  const [isSyncingIcs, setIsSyncingIcs] = useState(false);
  const [integrations, setIntegrations] = useState<{
    email: {
      configured: boolean;
      provider: string;
      requestedProvider?: string;
      hasApiKey: boolean;
      hasFrom: boolean;
      fromValid: boolean;
      fromMasked?: string;
      supportedProviders?: string[];
      reason: string | null;
    };
    push: { configured: boolean };
    ai: { externalLlmConfigured: boolean; activeMode: string; limitationNote: string | null };
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [isSaving, setIsSaving] = useState(false);
  const isDesktopPushEnabled = desktopBanners && hasPushSubscription;

  useEffect(() => {
    const refreshPermission = () => {
      setDesktopPermission(supportsBrowserNotifications() ? Notification.permission : 'unsupported');
    };
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    refreshPermission();
    void getDesktopAutoLaunch().then(setAutoLaunchEnabled);
    return () => {
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    if (settings.workspaceName) setWorkspaceName(settings.workspaceName);
    if (settings.userName) setUserName(settings.userName);
    if (settings.userEmail) setUserEmail(settings.userEmail);
    if (settings.timezone) setTimezone(settings.timezone);
    if (settings.failureNotifications !== undefined) setNotifyFailures(settings.failureNotifications);
    if (settings.notificationsEnabled !== undefined) setNotifyMorningDigest(settings.notificationsEnabled);
    if (settings.deviceNotifications !== undefined) setNotifyDevices(settings.deviceNotifications);
    if (settings.recommendationNotifications !== undefined) setNotifyRecommendations(settings.recommendationNotifications);
    if (settings.soundEffects !== undefined) setSoundEffects(settings.soundEffects);
    if (settings.desktopBanners !== undefined) setDesktopBanners(settings.desktopBanners);
    if (settings.activityTrackingEnabled !== undefined) setActivityTracking(settings.activityTrackingEnabled);
    if (settings.startupEnabled !== undefined) setStartupEnabled(settings.startupEnabled);
    if (settings.permissions) {
      if (settings.permissions.accessibility !== undefined) setPermAccessibility(settings.permissions.accessibility);
      if (settings.permissions.fileSystem !== undefined) setPermFullDisk(settings.permissions.fileSystem);
      if (settings.permissions.network !== undefined) setPermNetwork(settings.permissions.network);
      if (settings.permissions.processControl !== undefined) setPermProcessControl(settings.permissions.processControl);
      if (settings.permissions.docker !== undefined) setPermDocker(settings.permissions.docker);
      if (settings.permissions.calendar !== undefined) setPermCalendar(settings.permissions.calendar);
      if (settings.permissions.shellExecution !== undefined) setPermShellExecution(settings.permissions.shellExecution);
      if (settings.permissions.emailSending !== undefined) setPermEmailSending(settings.permissions.emailSending);
    }
    if (settings.userEmail) {
      setTestEmailTo((prev) => prev || settings.userEmail || '');
    }
    if (settings.calendarEvents) setCalendarEvents(settings.calendarEvents);
    if (settings.calendarIcsUrl) setCalendarIcsUrl(settings.calendarIcsUrl);
  }, [settings]);

  useEffect(() => {
    api.getIntegrationStatus().then(setIntegrations).catch(() => {});
  }, []);

  useEffect(() => {
    api.getAuditLogs(20).then(setAuditLogs).catch(() => {});
  }, [globalPaused]);

  useEffect(() => {
    let active = true;
    if (!supportsDesktopPush()) return () => { active = false; };
    getDesktopPushSubscription()
      .then(async (subscription) => {
        if (!active) return;
        setHasPushSubscription(Boolean(subscription));
        if (subscription && settings?.desktopBanners) {
          await api.savePushSubscription(serializePushSubscription(subscription));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [settings?.desktopBanners]);

  const handleDesktopPushToggle = async () => {
    if (isUpdatingDesktopPush) return;
    setIsUpdatingDesktopPush(true);
    let subscription: PushSubscription | null = null;
    try {
      if (isDesktopPushEnabled) {
        const saved = await updateSettings({ desktopBanners: false });
        if (!saved) return;
        setDesktopBanners(false);
        setHasPushSubscription(false);
        if (supportsDesktopPush()) {
          const sub = await getDesktopPushSubscription();
          if (sub) {
            await api.deletePushSubscription(sub.endpoint);
            await sub.unsubscribe();
          }
        }
        return;
      }

      if (!supportsDesktopPush()) {
        showToast('This browser does not support desktop push notifications.', 'error');
        return;
      }

      const permission = await requestDesktopNotificationPermission();
      setDesktopPermission(permission);
      if (permission !== 'granted') {
        showToast('Grant notification permission in your browser site settings first.', 'error');
        return;
      }

      const configuration = await api.getPushConfiguration();
      if (!configuration.configured || !configuration.publicKey) {
        throw new Error('Web Push is not configured on the backend.');
      }

      subscription = await enableDesktopPush(configuration.publicKey);
      await api.savePushSubscription(serializePushSubscription(subscription));
      const saved = await updateSettings({ desktopBanners: true });
      if (!saved) {
        await api.deletePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
        return;
      }
      setDesktopBanners(true);
      setHasPushSubscription(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update desktop notifications.', 'error');
    } finally {
      setIsUpdatingDesktopPush(false);
    }
  };

  const handleTestDesktopNotification = async () => {
    if (isSendingTestNotification) return;
    setIsSendingTestNotification(true);
    try {
      if (!supportsBrowserNotifications()) throw new Error('Browser notifications unsupported.');
      const permission = await requestDesktopNotificationPermission();
      setDesktopPermission(permission);
      if (permission !== 'granted') {
        showToast('Notification permission not granted.', 'error');
        return;
      }
      sendTestDesktopNotification();
      showToast('Test desktop notification sent.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Test failed.', 'error');
    } finally {
      setIsSendingTestNotification(false);
    }
  };

  const handleClearActivityHistory = async () => {
    if (!window.confirm('Delete all learned activity pattern observations and pending recommendations?')) return;
    try {
      const res = await api.clearPatternHistory();
      showToast(`Cleared ${res.deletedObservations} observation(s).`, 'info');
      api.getAuditLogs(20).then(setAuditLogs).catch(() => {});
    } catch (err: any) {
      showToast(err.message || 'Could not clear activity history.', 'error');
    }
  };

  const handleAddCalendarEvent = async () => {
    if (!newEventTitle.trim() || !newEventTime) {
      showToast('Enter an event title and date/time.', 'warning');
      return;
    }
    try {
      const created = await api.addCalendarEvent({
        title: newEventTitle.trim(),
        startTime: new Date(newEventTime).toISOString(),
        meetingUrl: newEventMeetingUrl.trim() || undefined,
        tags: newEventTags.split(',').map((t) => t.trim()).filter(Boolean)
      });
      setCalendarEvents((prev) => [...prev, created]);
      setNewEventTitle('');
      setNewEventMeetingUrl('');
      showToast('Calendar event added for approaching-event triggers.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not add calendar event.', 'error');
    }
  };

  const handleDeleteCalendarEvent = async (id: string) => {
    try {
      await api.deleteCalendarEvent(id);
      setCalendarEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err: any) {
      showToast(err.message || 'Could not delete calendar event.', 'error');
    }
  };

  const handleSyncIcsFeed = async () => {
    const cleanUrl = calendarIcsUrl.trim();
    if (!cleanUrl) {
      showToast('Enter an https:// ICS calendar feed URL first.', 'warning');
      return;
    }
    setIsSyncingIcs(true);
    try {
      const res = await api.importIcsCalendar({ calendarIcsUrl: cleanUrl });
      setCalendarEvents(res.events || []);
      showToast(`Imported ${res.importedCount} calendar event(s) from ICS feed.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not sync ICS calendar feed.', 'error');
    } finally {
      setIsSyncingIcs(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    setIsSaving(true);
    try {
      await updateSettings({
        workspaceName: workspaceName.trim(),
        userName: userName.trim(),
        userEmail: userEmail.trim(),
        timezone,
        activityTrackingEnabled: activityTracking,
        startupEnabled,
        failureNotifications: notifyFailures,
        notificationsEnabled: notifyMorningDigest,
        deviceNotifications: notifyDevices,
        recommendationNotifications: notifyRecommendations,
        soundEffects,
        desktopBanners,
        permissions: {
          accessibility: permAccessibility,
          fileSystem: permFullDisk,
          network: permNetwork,
          processControl: permProcessControl,
          docker: permDocker,
          calendar: permCalendar,
          shellExecution: permShellExecution,
          emailSending: permEmailSending
        }
      });
      api.getAuditLogs(20).then(setAuditLogs).catch(() => {});
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#302A28]">
        <div>
          <h2 className="font-editorial-heading text-2xl sm:text-3xl font-bold text-[#F5F0ED] tracking-tight">
            Settings & Security Controls
          </h2>
          <p className="text-xs text-[#A49B97] mt-1">
            Configure workspace, permissions, privacy controls, calendar integrations, and Desktop Agent
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={handleSavePreferences}
          disabled={isSaving}
          icon={<Save className="w-3.5 h-3.5 stroke-[2.5]" />}
          iconPosition="left"
          className="shadow-peach-glow-subtle font-semibold"
        >
          {isSaving ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>

      {/* Experience Mode Card */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#F5F0ED]">Dashboard Experience Mode</h3>
          <p className="text-xs text-[#A49B97] mt-1">
            {uiMode === 'simple'
              ? 'Simple Mode is active — showing plain-English labels, guided templates, and clean summaries.'
              : 'Advanced Mode is active — exposing full rule logic, retries, limits, and raw technical diagnostics.'}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-[#302A28] bg-[#121111] p-1 shrink-0">
          <button
            type="button"
            onClick={() => void setUiMode('simple')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              uiMode === 'simple'
                ? 'bg-[#EAB7A4] text-[#0A0909]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Simple Mode
          </button>
          <button
            type="button"
            onClick={() => void setUiMode('advanced')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              uiMode === 'advanced'
                ? 'bg-[#EAB7A4] text-[#0A0909]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Advanced Mode
          </button>
        </div>
      </div>

      {/* Emergency Stop & Global Pause Card */}
      <div className="bg-[#191716] border border-[#4D2323] rounded-2xl p-6 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <OctagonAlert className="w-4 h-4 text-[#F28B8B]" />
            <h3 className="text-sm font-semibold text-[#F5F0ED]">Global Execution & Emergency Controls</h3>
          </div>
          <p className="text-xs text-[#A49B97] mt-1">
            {globalPaused
              ? 'All automated triggers and executions are currently PAUSED.'
              : 'Automations are active and listening for events.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void toggleGlobalPause()}
            icon={globalPaused ? <Play className="w-3.5 h-3.5 text-[#5BA878]" /> : <Pause className="w-3.5 h-3.5 text-[#F2B66D]" />}
          >
            {globalPaused ? 'Resume Automations' : 'Pause All'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void emergencyStop()}
            className="border-[#5C2929] text-[#F28B8B] hover:bg-[#2B1616]"
          >
            Emergency Stop
          </Button>
        </div>
      </div>

      <form onSubmit={handleSavePreferences} className="space-y-6">
        {/* Workspace Profile */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-6">
          <div className="flex items-center gap-3 border-b border-[#2B2523] pb-4">
            <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F5F0ED]">Workspace Profile</h3>
              <p className="text-xs text-[#A49B97]">Identity and localized timezone</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">Workspace Name</label>
              <input
                type="text"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">Full Name</label>
              <input
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">Email Address</label>
              <input
                type="email"
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#F5F0ED] mb-1.5">Timezone</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
              >
                <option value="Asia/Kolkata (UTC+5:30)">Asia/Kolkata (UTC+5:30)</option>
                <option value="America/Los_Angeles (UTC-7)">America/Los_Angeles (UTC-7)</option>
                <option value="America/New_York (UTC-4)">America/New_York (UTC-4)</option>
                <option value="Europe/London (UTC+1)">Europe/London (UTC+1)</option>
                <option value="Asia/Tokyo (UTC+9)">Asia/Tokyo (UTC+9)</option>
                <option value="UTC">UTC</option>
                {![
                  'Asia/Kolkata (UTC+5:30)',
                  'America/Los_Angeles (UTC-7)',
                  'America/New_York (UTC-4)',
                  'Europe/London (UTC+1)',
                  'Asia/Tokyo (UTC+9)',
                  'UTC'
                ].includes(timezone) && timezone && (
                  <option value={timezone}>{timezone}</option>
                )}
              </select>
            </div>
          </div>
        </div>

        {/* Real Desktop Agent Telemetry Card */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-5">
          <div className="flex items-center justify-between border-b border-[#2B2523] pb-4">
            <div className="flex items-center gap-3">
              <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${
                onlineDevice
                  ? 'bg-[#142318] border-[#24422B] text-[#5BA878]'
                  : 'bg-[#221F1E] border-[#3A3330] text-[#A49B97]'
              }`}>
                <Terminal className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#F5F0ED]">Desktop OS Integration Agent</h3>
                  <Badge variant={onlineDevice ? 'active' : 'paused'} size="xs" dot={true}>
                    {onlineDevice ? 'Online' : 'Offline'}
                  </Badge>
                </div>
                <p className="text-xs text-[#A49B97]">
                  {onlineDevice
                    ? `Connected to ${onlineDevice.name} (${onlineDevice.platform})`
                    : `${devices.length} registered device(s) — pair or start desktop agent`}
                </p>
              </div>
            </div>

            <Link to="/devices">
              <Button type="button" variant="outline" size="xs">
                Manage Devices & App Paths
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
              <span className="text-[10px] text-[#A49B97] block uppercase">Device ID</span>
              <span className="text-[#F5F0ED] truncate block mt-0.5">{onlineDevice?.deviceId || 'None online'}</span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
              <span className="text-[10px] text-[#A49B97] block uppercase">Process PID</span>
              <span className="text-[#F5F0ED] block mt-0.5">
                {onlineDevice?.telemetry?.pid ? `#${onlineDevice.telemetry.pid}` : '—'}
              </span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
              <span className="text-[10px] text-[#A49B97] block uppercase">Battery</span>
              <span className="text-[#5BA878] block mt-0.5">
                {onlineDevice?.telemetry?.batteryPercent !== null && onlineDevice?.telemetry?.batteryPercent !== undefined
                  ? `${onlineDevice.telemetry.batteryPercent}%`
                  : '—'}
              </span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
              <span className="text-[10px] text-[#A49B97] block uppercase">Memory RSS</span>
              <span className="text-[#EAB7A4] block mt-0.5">
                {onlineDevice?.telemetry?.memoryRssMb ? `${onlineDevice.telemetry.memoryRssMb} MB` : '—'}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#262220] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Start TriggerX with Windows</div>
                <div className="text-[11px] text-[#A49B97]">
                  {isElectronDesktop()
                    ? 'Optional login autostart so your desktop agent stays online in the system tray'
                    : 'Available inside the installed TriggerX Windows Desktop app'}
                </div>
              </div>
              <Toggle
                checked={autoLaunchEnabled}
                onChange={async (checked) => {
                  if (!isElectronDesktop()) {
                    showToast('Install and launch the TriggerX Windows Desktop app to configure login autostart.', 'info');
                    return;
                  }
                  const persisted = await setDesktopAutoLaunch(checked);
                  setAutoLaunchEnabled(persisted);
                  setStartupEnabled(persisted);
                  await updateSettings({ startupEnabled: persisted });
                  showToast(persisted ? 'Enabled Start TriggerX with Windows.' : 'Disabled Start TriggerX with Windows.', 'info');
                }}
                id="desktop-auto-launch"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-[#262220]">
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-[#A49B97] block">
                  Backend Server API URL (for Self-Hosted / Production Deployments)
                </label>
                <input
                  type="url"
                  value={serverUrlDraft}
                  onChange={(e) => setServerUrlDraft(e.target.value)}
                  placeholder="https://api.your-domain.com/api"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={async () => {
                    try {
                      const clean = await setRuntimeApiUrl(serverUrlDraft);
                      const probe = await probeServerHealth(clean);
                      disconnectRealtimeSocket();
                      if (probe.ok) {
                        showToast(`Connected to ${clean} (${probe.latencyMs}ms). Reloading session...`, 'success');
                        setTimeout(() => window.location.reload(), 600);
                      } else {
                        showToast(probe.error || `Saved ${clean}, but health check failed.`, 'warning');
                      }
                    } catch (err: any) {
                      showToast(err?.message || 'Enter a valid http:// or https:// API URL.', 'error');
                    }
                  }}
                >
                  Apply Server URL
                </Button>
                {isElectronDesktop() && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void openDesktopLogsFolder()}
                  >
                    Open Logs Folder
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Notifications */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-4">
          <div className="flex items-center gap-3 border-b border-[#2B2523] pb-4">
            <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F5F0ED]">Notification Preferences</h3>
              <p className="text-xs text-[#A49B97]">In-app, desktop toast, and Web Push settings</p>
            </div>
          </div>

          <div className="divide-y divide-[#262220]">
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Automation Execution Errors</div>
                <div className="text-[11px] text-[#A49B97]">Alert when an automation fails</div>
              </div>
              <Toggle checked={notifyFailures} onChange={setNotifyFailures} id="notify-failures" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Workflow Notifications Enabled</div>
                <div className="text-[11px] text-[#A49B97]">Allow workflows to create desktop/in-app alerts</div>
              </div>
              <Toggle checked={notifyMorningDigest} onChange={setNotifyMorningDigest} id="notify-digest" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Device Connection Alerts</div>
                <div className="text-[11px] text-[#A49B97]">Notify when a paired desktop agent connects or goes offline</div>
              </div>
              <Toggle checked={notifyDevices} onChange={setNotifyDevices} id="notify-devices" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">AI Recommendation Alerts</div>
                <div className="text-[11px] text-[#A49B97]">Notify when behavioral learning discovers a new pattern</div>
              </div>
              <Toggle checked={notifyRecommendations} onChange={setNotifyRecommendations} id="notify-recommendations" />
            </div>
            <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Browser Desktop Push Notifications</div>
                <div className="text-[11px] text-[#A49B97]">
                  Browser permission: {desktopPermission}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleTestDesktopNotification} disabled={isSendingTestNotification || desktopPermission === 'unsupported'}>
                  Send Test Notification
                </Button>
                <Button type="button" variant={isDesktopPushEnabled ? 'outline' : 'primary'} size="sm" onClick={handleDesktopPushToggle} disabled={isUpdatingDesktopPush || !supportsDesktopPush()}>
                  {isDesktopPushEnabled ? 'Disable Push' : 'Enable Push'}
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Privacy & Permissions */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#2B2523] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F5F0ED]">Privacy & OS Execution Permissions</h3>
                <p className="text-xs text-[#A49B97]">Enforced before every automation action executes</p>
              </div>
            </div>
            <Button type="button" variant="outline" size="xs" onClick={handleClearActivityHistory} icon={<Trash2 className="w-3 h-3 text-[#E06D6D]" />}>
              Delete Activity History
            </Button>
          </div>

          <div className="divide-y divide-[#262220]">
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Activity Pattern Learning (Metadata Only)</div>
                <div className="text-[11px] text-[#A49B97]">Detects recurring app combinations without storing sensitive content</div>
              </div>
              <Toggle checked={activityTracking} onChange={setActivityTracking} id="perm-tracking" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Process Control (Open / Close Apps)</div>
                <div className="text-[11px] text-[#A49B97]">Permits launching or consent-approved closing of desktop apps</div>
              </div>
              <Toggle checked={permProcessControl} onChange={setPermProcessControl} id="perm-proc" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Docker Container Control</div>
                <div className="text-[11px] text-[#A49B97]">Permits starting Docker Desktop and configured containers</div>
              </div>
              <Toggle checked={permDocker} onChange={setPermDocker} id="perm-docker" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Allowlisted Shell Command Execution</div>
                <div className="text-[11px] text-[#A49B97]">Disabled by default; allows only allowlisted commands with per-step consent</div>
              </div>
              <Toggle checked={permShellExecution} onChange={setPermShellExecution} id="perm-shell" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Authorized Outbound Email Sending</div>
                <div className="text-[11px] text-[#A49B97]">Disabled by default; explicitly authorizes TriggerX to dispatch workflow &amp; test emails</div>
              </div>
              <Toggle checked={permEmailSending} onChange={setPermEmailSending} id="perm-email" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">File System & Folder Launching</div>
                <div className="text-[11px] text-[#A49B97]">Allows opening configured project folders and files</div>
              </div>
              <Toggle checked={permFullDisk} onChange={setPermFullDisk} id="perm-disk" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Network & Wi-Fi Listener</div>
                <div className="text-[11px] text-[#A49B97]">Allows detecting network & SSID transitions</div>
              </div>
              <Toggle checked={permNetwork} onChange={setPermNetwork} id="perm-net" />
            </div>
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#F5F0ED]">Calendar Event Monitoring</div>
                <div className="text-[11px] text-[#A49B97]">Allows firing upcoming interview/meeting automations</div>
              </div>
              <Toggle checked={permCalendar} onChange={setPermCalendar} id="perm-cal" />
            </div>
          </div>
        </div>

        {/* Calendar Events for Calendar Approaching Triggers */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-4">
          <div className="flex items-center gap-3 border-b border-[#2B2523] pb-4">
            <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F5F0ED]">Calendar Events (Interview & Meeting Triggers)</h3>
              <p className="text-xs text-[#A49B97]">Events here trigger "Calendar approaching" workflows automatically</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              type="text"
              value={newEventTitle}
              onChange={(e) => setNewEventTitle(e.target.value)}
              placeholder="Event title (e.g. Acme Interview)"
              className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
            />
            <input
              type="datetime-local"
              value={newEventTime}
              onChange={(e) => setNewEventTime(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
            />
            <input
              type="text"
              value={newEventMeetingUrl}
              onChange={(e) => setNewEventMeetingUrl(e.target.value)}
              placeholder="https://meet.google.com/..."
              className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
            />
            <input
              type="text"
              value={newEventTags}
              onChange={(e) => setNewEventTags(e.target.value)}
              placeholder="Tags (e.g. interview)"
              className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
            />
            <Button type="button" variant="outline" size="xs" onClick={handleAddCalendarEvent} icon={<Plus className="w-3.5 h-3.5" />}>
              Add Event
            </Button>
          </div>

          <div className="pt-2 border-t border-[#262220] flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="url"
              value={calendarIcsUrl}
              onChange={(e) => setCalendarIcsUrl(e.target.value)}
              placeholder="Optional public ICS feed URL (https://.../calendar.ics)"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
            />
            <Button type="button" variant="outline" size="xs" onClick={() => void handleSyncIcsFeed()} disabled={isSyncingIcs}>
              {isSyncingIcs ? 'Syncing ICS...' : 'Sync ICS Feed'}
            </Button>
          </div>

          {calendarEvents.length > 0 && (
            <div className="divide-y divide-[#262220]">
              {calendarEvents.map((ev) => (
                <div key={ev.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold text-[#F5F0ED]">{ev.title}</span>
                    <span className="text-[#A49B97] ml-2 font-mono text-[11px]">
                      {new Date(ev.startTime).toLocaleString()}
                    </span>
                  </div>
                  <button type="button" onClick={() => void handleDeleteCalendarEvent(ev.id)} className="text-[#6A625E] hover:text-[#E06D6D]">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Provider & Integration Readiness */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-4">
          <div className="border-b border-[#2B2523] pb-3">
            <h3 className="text-sm font-semibold text-[#F5F0ED]">Backend Provider Integrations</h3>
            <p className="text-xs text-[#A49B97]">
              Live configuration status reported by the TriggerX backend server (secrets remain server-side in backend/.env)
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#121111] border border-[#2B2523] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F5F0ED]">
                  Email ({integrations?.email.provider && integrations.email.provider !== 'unconfigured'
                    ? integrations.email.provider.toUpperCase()
                    : 'Not Configured'})
                </span>
                <Badge variant={integrations?.email.configured ? 'active' : 'warning'} size="xs">
                  {integrations ? (integrations.email.configured ? 'Configured' : 'Not configured') : 'Checking...'}
                </Badge>
              </div>
              <p className="text-[11px] text-[#A49B97]">
                {integrations?.email.configured
                  ? `Ready via ${integrations.email.provider.toUpperCase()}${integrations.email.fromMasked ? ` (${integrations.email.fromMasked})` : ''}. Supports Resend, SendGrid, and SMTP.`
                  : (integrations?.email.reason || 'Configure RESEND_API_KEY, SENDGRID_API_KEY, or SMTP_HOST plus EMAIL_FROM in backend/.env.')}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#121111] border border-[#2B2523] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F5F0ED]">AI Engine</span>
                <Badge variant="active" size="xs">
                  {integrations?.ai.externalLlmConfigured ? 'External LLM' : 'Built-in Compiler'}
                </Badge>
              </div>
              <p className="text-[11px] text-[#A49B97]">
                {integrations?.ai.externalLlmConfigured
                  ? 'Connected to external LLM provider.'
                  : 'Deterministic natural-language workflow compiler active (set GEMINI_API_KEY or OPENAI_API_KEY to enable LLM mode).'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#121111] border border-[#2B2523] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F5F0ED]">Web Push (VAPID)</span>
                <Badge variant={integrations?.push.configured ? 'active' : 'paused'} size="xs">
                  {integrations ? (integrations.push.configured ? 'Configured' : 'Not configured') : 'Checking...'}
                </Badge>
              </div>
              <p className="text-[11px] text-[#A49B97]">
                {integrations?.push.configured
                  ? 'Browser Web Push notifications ready.'
                  : 'Native Windows agent & in-app notifications active; set VAPID keys in backend/.env for Web Push.'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#121111] border border-[#2B2523] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-[#F5F0ED]">Send Verification Test Email</h4>
                <p className="text-[11px] text-[#A49B97]">
                  Requires Authorized Outbound Email Sending enabled above and valid server credentials in <code className="font-mono">backend/.env</code>
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="Recipient email (e.g. you@example.com)"
                className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
              />
              <input
                type="text"
                value={testEmailSubject}
                onChange={(e) => setTestEmailSubject(e.target.value)}
                placeholder="Subject"
                className="px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSendingTestEmail || !testEmailTo.trim()}
                onClick={async () => {
                  setIsSendingTestEmail(true);
                  setTestEmailOutcome(null);
                  try {
                    const delivery = await api.sendTestEmail({
                      to: testEmailTo.trim(),
                      subject: testEmailSubject.trim() || 'TriggerX Test Email',
                      text: testEmailBody.trim() || 'TriggerX email delivery verification.'
                    });
                    setTestEmailOutcome({
                      ok: true,
                      text: `Accepted by ${delivery.provider.toUpperCase()} (ID: ${delivery.messageId}).`
                    });
                    showToast(`Test email accepted by ${delivery.provider}.`, 'success');
                    api.getAuditLogs(20).then(setAuditLogs).catch(() => {});
                  } catch (err: any) {
                    const msg = err?.message || 'Test email delivery failed.';
                    setTestEmailOutcome({ ok: false, text: msg });
                    showToast(msg, 'error');
                  } finally {
                    setIsSendingTestEmail(false);
                  }
                }}
              >
                {isSendingTestEmail ? 'Sending...' : 'Send Test Email'}
              </Button>
            </div>
            <input
              type="text"
              value={testEmailBody}
              onChange={(e) => setTestEmailBody(e.target.value)}
              placeholder="Test email message body"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
            />
            {permEmailSending && !settings?.permissions?.emailSending && (
              <div className="text-[11px] px-3 py-2 rounded-lg border bg-[#261D13] border-[#594322] text-[#F3D19C]">
                Authorized Outbound Email Sending is toggled on above, but not saved yet. Click Save Changes or Save Preferences before sending a test email.
              </div>
            )}
            {testEmailOutcome && (
              <div className={`text-[11px] px-3 py-2 rounded-lg border ${
                testEmailOutcome.ok
                  ? 'bg-[#162419] border-[#2C5434] text-[#98D8AA]'
                  : 'bg-[#251514] border-[#5A2D2B] text-[#F5D0CE]'
              }`}>
                {testEmailOutcome.text}
              </div>
            )}
          </div>
        </div>

        {/* Security Audit Log */}
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 sm:p-7 shadow-card space-y-4">
          <div className="flex items-center gap-3 border-b border-[#2B2523] pb-4">
            <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F5F0ED]">Security & Control Audit Log</h3>
              <p className="text-xs text-[#A49B97]">Immutable record of pauses, emergency stops, consents, and blocked actions</p>
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#6A625E]">No audit entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#262220] max-h-60 overflow-y-auto text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] text-[#EAB7A4] uppercase mr-2">{log.action}</span>
                    <span className="text-[#F5F0ED]">{log.summary}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#6A625E] shrink-0">
                    {formatRelativeTime(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={isSaving}
            icon={<Save className="w-4 h-4 stroke-[2.5]" />}
            iconPosition="left"
            className="shadow-peach-glow-subtle font-semibold"
          >
            {isSaving ? 'Saving...' : 'Save Preferences'}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default SettingsPage;
