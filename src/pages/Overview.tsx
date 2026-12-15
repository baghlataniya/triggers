import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { DashboardHero } from '../components/dashboard/DashboardHero';
import { MetricCard } from '../components/dashboard/MetricCard';
import { AutomationChart } from '../components/dashboard/AutomationChart';
import { AutomationList } from '../components/dashboard/AutomationList';
import { RecentActivity } from '../components/dashboard/RecentActivity';
import { AISuggestion } from '../components/dashboard/AISuggestion';
import { useAutomations } from '../context/AutomationContext';
import { EMPLOYEE_TEMPLATES } from '../data/employeeTemplates';
import { formatRelativeTime } from '../lib/api';
import {
  Zap,
  CheckCircle2,
  Clock,
  ShieldCheck,
  MonitorSmartphone,
  Bell,
  ArrowRight,
  AlertTriangle,
  Sparkles,
  BarChart3,
  X
} from 'lucide-react';

export const Overview: React.FC = () => {
  const {
    stats,
    automations,
    devices,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    uiMode,
    setUiMode,
    settings,
    openCreateModal
  } = useAutomations();
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try {
      return window.localStorage.getItem('triggerx_onboarding_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [welcomeAcknowledged, setWelcomeAcknowledged] = useState(() => {
    try {
      return window.localStorage.getItem('triggerx_welcome_ack') === '1';
    } catch {
      return false;
    }
  });

  const hasPairedDevice = devices.some((d) => !d.revoked);
  const hasDiscoveredApps = Object.keys(settings?.appPaths || {}).length > 0;
  const hasAutomation = automations.length > 0;
  const hasActiveTestedAutomation = automations.some((a) => a.enabled) && stats.totalRuns > 0;
  const showOnboarding =
    !onboardingDismissed && (!hasPairedDevice || !hasAutomation || !hasActiveTestedAutomation);

  const onlineDevices = devices.filter((d) => d.status === 'online' && !d.revoked);
  const offlineOrRevoked = devices.filter((d) => d.status !== 'online' || d.revoked);
  const importantAlerts = notifications
    .filter((n) => !n.readAt || n.severity === 'error' || n.severity === 'warning' || n.category === 'recommendation')
    .slice(0, 3);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-8 max-w-7xl mx-auto pb-10"
    >
      {/* 1. Hero Section with Floating Liquid Glass Spheres */}
      <DashboardHero />

      {showOnboarding && (
        <div className="rounded-2xl bg-[#191716] border border-[#523A33] p-5 shadow-card space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="text-[10px] font-mono uppercase text-[#EAB7A4] tracking-wider">
                Optional Quick Setup (5 Steps)
              </span>
              <h3 className="text-sm font-semibold text-[#F5F0ED]">
                Get TriggerX running in under a minute
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setOnboardingDismissed(true);
                try {
                  window.localStorage.setItem('triggerx_onboarding_dismissed', '1');
                } catch {
                  // ignore storage errors
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#121111] transition-colors"
              aria-label="Skip setup checklist"
            >
              <span>Skip for now</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setWelcomeAcknowledged(true);
                try {
                  window.localStorage.setItem('triggerx_welcome_ack', '1');
                } catch {
                  // ignore storage errors
                }
                void setUiMode('simple');
              }}
              className={`p-3 rounded-xl border text-left transition-colors ${
                welcomeAcknowledged || uiMode === 'simple'
                  ? 'bg-[#121C15] border-[#22442C]'
                  : 'bg-[#121111] border-[#302A28] hover:border-[#EAB7A4]/50'
              }`}
            >
              <div className="font-semibold text-[#F5F0ED] flex items-center justify-between">
                <span>1. Welcome</span>
                {(welcomeAcknowledged || uiMode === 'simple') && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />
                )}
              </div>
              <p className="text-[11px] text-[#A49B97] mt-1">
                Start in Simple Mode or switch to Advanced anytime in the header.
              </p>
            </button>

            <Link
              to="/devices"
              className={`p-3 rounded-xl border transition-colors ${
                hasPairedDevice ? 'bg-[#121C15] border-[#22442C]' : 'bg-[#121111] border-[#302A28] hover:border-[#EAB7A4]/50'
              }`}
            >
              <div className="font-semibold text-[#F5F0ED] flex items-center justify-between">
                <span>2. Connect Agent</span>
                {hasPairedDevice && <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />}
              </div>
              <p className="text-[11px] text-[#A49B97] mt-1">
                Verify your Windows Desktop Agent is paired and online.
              </p>
            </Link>

            <Link
              to="/devices"
              className={`p-3 rounded-xl border transition-colors ${
                hasDiscoveredApps ? 'bg-[#121C15] border-[#22442C]' : 'bg-[#121111] border-[#302A28] hover:border-[#EAB7A4]/50'
              }`}
            >
              <div className="font-semibold text-[#F5F0ED] flex items-center justify-between">
                <span>3. Pick Work Apps</span>
                {hasDiscoveredApps && <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />}
              </div>
              <p className="text-[11px] text-[#A49B97] mt-1">
                Scan installed Windows apps so rules launch reliably.
              </p>
            </Link>

            <button
              type="button"
              onClick={() => openCreateModal(EMPLOYEE_TEMPLATES[0].prefill)}
              className={`p-3 rounded-xl border text-left transition-colors ${
                hasAutomation ? 'bg-[#121C15] border-[#22442C]' : 'bg-[#121111] border-[#302A28] hover:border-[#EAB7A4]/50'
              }`}
            >
              <div className="font-semibold text-[#F5F0ED] flex items-center justify-between">
                <span>4. First Workflow</span>
                {hasAutomation && <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />}
              </div>
              <p className="text-[11px] text-[#A49B97] mt-1">
                Start from an editable template or describe it in plain English.
              </p>
            </button>

            <Link
              to="/activity"
              className={`p-3 rounded-xl border transition-colors ${
                hasActiveTestedAutomation ? 'bg-[#121C15] border-[#22442C]' : 'bg-[#121111] border-[#302A28] hover:border-[#EAB7A4]/50'
              }`}
            >
              <div className="font-semibold text-[#F5F0ED] flex items-center justify-between">
                <span>5. Test &amp; Enable</span>
                {hasActiveTestedAutomation && <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />}
              </div>
              <p className="text-[11px] text-[#A49B97] mt-1">
                Run a safe test and switch the workflow on when ready.
              </p>
            </Link>
          </div>
        </div>
      )}

      {/* 2. Four Key Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <MetricCard
          label="Active automations"
          value={stats.active}
          trend={`${stats.total} total`}
          trendPositive={true}
          subtext="Enabled workflows synced"
          icon={Zap}
          delay={0.05}
        />
        <MetricCard
          label="Successful runs"
          value={stats.successfulRuns}
          trend={`${stats.failedRuns} failed`}
          trendPositive={stats.failedRuns === 0}
          subtext={`of ${stats.totalRuns} total executions`}
          icon={CheckCircle2}
          delay={0.1}
        />
        <MetricCard
          label="Estimated time saved"
          value={stats.timeSaved}
          trend={`${stats.successfulRuns} verified runs`}
          trendPositive={true}
          subtext="Per-rule mins × successful runs"
          icon={Clock}
          delay={0.15}
        />
        <MetricCard
          label="Success rate"
          value={`${stats.successRate}%`}
          trend={`${stats.totalRuns} total runs`}
          trendPositive={stats.failedRuns === 0}
          subtext={stats.failedRuns > 0 ? `${stats.failedRuns} failed executions` : 'Zero failed executions'}
          icon={ShieldCheck}
          delay={0.2}
        />
      </div>

      {/* 3. Device Health & Alerts Ecosystem Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl bg-[#191716] border border-[#302A28] p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#262220] pb-3">
            <div className="flex items-center gap-2.5">
              <MonitorSmartphone className="w-4 h-4 text-[#EAB7A4]" />
              <div>
                <h3 className="text-sm font-semibold text-[#F5F0ED]">Device Health</h3>
                <p className="text-[11px] text-[#A49B97]">
                  {onlineDevices.length} online · {offlineOrRevoked.length} offline across {devices.length} paired device(s)
                </p>
              </div>
            </div>
            <Link
              to="/devices"
              className="text-xs font-medium text-[#EAB7A4] hover:text-[#F4C9B8] inline-flex items-center gap-1"
            >
              <span>Manage devices</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {devices.length === 0 ? (
            <div className="py-4 text-xs text-[#A49B97] flex items-center justify-between gap-4">
              <span>No desktop agents paired yet. Pair a Windows device to enable OS automation.</span>
              <Link to="/devices" className="text-[#EAB7A4] font-medium hover:underline shrink-0">
                Pair device
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {devices.slice(0, 4).map((dev) => {
                const isHealthy = dev.status === 'online' && !dev.revoked;
                return (
                  <div
                    key={dev.deviceId}
                    className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                      isHealthy
                        ? 'bg-[#121111] border-[#2B2523]'
                        : 'bg-[#1A1413] border-[#4A3224]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5F0ED] truncate">{dev.name}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                          dev.revoked
                            ? 'bg-[#291717] text-[#E06D6D] border-[#522929]'
                            : isHealthy
                              ? 'bg-[#132218] text-[#5BA878] border-[#22442C]'
                              : 'bg-[#261E14] text-[#D99B43] border-[#4D3A20]'
                        }`}
                      >
                        {dev.revoked ? 'revoked' : dev.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#A49B97] truncate">
                      {dev.telemetry?.activeApp
                        ? `Active: ${dev.telemetry.activeApp}`
                        : `Last seen ${formatRelativeTime(dev.lastSeenAt)}`}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#6A625E]">
                      <span>{dev.agentVersion ? `v${dev.agentVersion}` : dev.platform}</span>
                      {dev.telemetry?.batteryPercent !== undefined && dev.telemetry?.batteryPercent !== null && (
                        <span>Battery {dev.telemetry.batteryPercent}%</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#191716] border border-[#302A28] p-5 shadow-card space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-[#262220] pb-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#EAB7A4]" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F5F0ED]">Ecosystem Alerts</h3>
                  <p className="text-[11px] text-[#A49B97]">{unreadNotificationCount} unread notification(s)</p>
                </div>
              </div>
              <Link
                to="/activity"
                className="text-xs font-medium text-[#EAB7A4] hover:text-[#F4C9B8] inline-flex items-center gap-1"
              >
                <span>History</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {importantAlerts.length === 0 ? (
              <p className="text-xs text-[#A49B97] py-2">
                No urgent workflow failures or unread alerts right now.
              </p>
            ) : (
              <div className="space-y-2">
                {importantAlerts.map((alert) => (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => void markNotificationRead(alert.id)}
                    className="w-full text-left p-2.5 rounded-xl bg-[#121111] border border-[#2B2523] hover:border-[#523A33] transition-colors flex items-start gap-2.5"
                  >
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                        alert.severity === 'error'
                          ? 'text-[#E06D6D]'
                          : alert.severity === 'warning'
                            ? 'text-[#D99B43]'
                            : 'text-[#EAB7A4]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`font-medium truncate ${alert.readAt ? 'text-[#A49B97]' : 'text-[#F5F0ED]'}`}>
                          {alert.title}
                        </span>
                        <span className="text-[10px] font-mono text-[#6A625E] shrink-0">
                          {formatRelativeTime(alert.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A49B97] line-clamp-1">{alert.message}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#262220] flex flex-wrap items-center gap-2 text-[11px]">
            <Link
              to="/insights"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#121111] border border-[#2E2724] text-[#EAB7A4] hover:border-[#EAB7A4]/50"
            >
              <BarChart3 className="w-3 h-3" />
              Analytics
            </Link>
            <Link
              to="/assistant"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#121111] border border-[#2E2724] text-[#F5F0ED] hover:border-[#EAB7A4]/50"
            >
              <Sparkles className="w-3 h-3 text-[#EAB7A4]" />
              AI Assistant
            </Link>
            <Link
              to="/automations"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#121111] border border-[#2E2724] text-[#A49B97] hover:text-[#F5F0ED]"
            >
              All Workflows
            </Link>
          </div>
        </div>
      </div>

      {/* 4. Automation Activity Area Chart */}
      <AutomationChart />

      {/* 5. Main Section: Automation List + Recent Activity Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7">
          <AutomationList />
        </div>

        <div className="lg:col-span-5 h-full">
          <RecentActivity />
        </div>
      </div>

      {/* 6. AI Suggestion Panel */}
      <AISuggestion />
    </motion.div>
  );
};

export default Overview;
