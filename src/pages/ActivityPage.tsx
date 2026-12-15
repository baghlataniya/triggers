import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Clock,
  Play,
  Terminal,
  ExternalLink,
  XCircle,
  RotateCcw
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useAutomations } from '../context/AutomationContext';
import { translateExecutionSummary } from '../lib/errorTranslator';
import { ActivityEvent } from '../types';

export const ActivityPage: React.FC = () => {
  const { activities, executions, devices, uiMode, openActivityModal, runAutomation, retryExecution, cancelExecution, automations, executionStats } = useAutomations();
  const [filterStatus, setFilterStatus] = useState<'all' | 'success' | 'warning' | 'error' | 'queued'>('all');
  const [automationFilter, setAutomationFilter] = useState<string>('all');
  const [deviceFilter, setDeviceFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [search, setSearch] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const filtered = activities.filter((act) => {
    const matchesStatus = filterStatus === 'all' || act.status === filterStatus;
    const matchesAutomation = automationFilter === 'all' || act.automationId === automationFilter;
    const matchesDevice = deviceFilter === 'all' || (act.deviceId || '') === deviceFilter;

    let matchesDate = true;
    if (dateFilter !== 'all' && act.createdAt) {
      const ts = new Date(act.createdAt).getTime();
      if (!Number.isNaN(ts)) {
        const now = new Date();
        if (dateFilter === 'today') {
          const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          matchesDate = ts >= startOfDay;
        } else if (dateFilter === '7d') {
          matchesDate = ts >= now.getTime() - 7 * 86_400_000;
        } else if (dateFilter === '30d') {
          matchesDate = ts >= now.getTime() - 30 * 86_400_000;
        }
      }
    }

    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      act.automationName.toLowerCase().includes(q) ||
      act.details.toLowerCase().includes(q) ||
      (act.triggerSource && act.triggerSource.toLowerCase().includes(q)) ||
      (act.deviceId && act.deviceId.toLowerCase().includes(q));
    return matchesStatus && matchesAutomation && matchesDevice && matchesDate && matchesSearch;
  });

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Derive actual metrics from activities
  const actualActivities = activities.filter((activity) => !activity.isLegacyDemo);
  const totalExecs = executionStats.totalRuns;
  const successCount = executionStats.successfulRuns;
  const calculatedSuccessRate = totalExecs > 0 ? ((successCount / totalExecs) * 100).toFixed(1) : '0';
  const averageLatency = actualActivities.length > 0
    ? Math.round(actualActivities.reduce((total, activity) => total + (parseFloat(activity.duration) || 0), 0) / actualActivities.length)
    : 0;
  const activeCount = automations.filter((a) => a.status === 'active').length;

  const getStatusIcon = (status: ActivityEvent['status']) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-[#5BA878]" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[#D99B43]" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[#E06D6D]" />;
      case 'queued':
      default:
        return <Clock className="w-4 h-4 text-[#A49B97]" />;
    }
  };

  const handleRunAutomation = async () => {
    const automation = automations.find((item) => item.enabled);
    if (!automation) return;
    setIsRunning(true);
    try {
      await runAutomation(automation.id);
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#302A28]">
        <div>
          <h2 className="font-editorial-heading text-2xl sm:text-3xl font-bold text-[#F5F0ED] tracking-tight">
            Execution Activity
          </h2>
          <p className="text-xs text-[#A49B97] mt-1">
            Real-time telemetry, audit trails, and execution logs
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRunAutomation}
            disabled={isRunning || !automations.some((item) => item.enabled)}
            icon={<Play className={`w-3.5 h-3.5 text-[#EAB7A4] ${isRunning ? 'animate-pulse' : ''}`} />}
            iconPosition="left"
          >
            {isRunning ? 'Running...' : 'Run automation'}
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-[#191716] border border-[#302A28]">
          <span className="text-[10px] font-mono uppercase text-[#A49B97] block mb-1">Total Executions</span>
          <span className="font-editorial-heading text-2xl font-bold text-[#F5F0ED]">{totalExecs}</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#191716] border border-[#302A28]">
          <span className="text-[10px] font-mono uppercase text-[#A49B97] block mb-1">Average duration</span>
          <span className="font-editorial-heading text-2xl font-bold text-[#EAB7A4]">{averageLatency}ms</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#191716] border border-[#302A28]">
          <span className="text-[10px] font-mono uppercase text-[#A49B97] block mb-1">Success Rate</span>
          <span className="font-editorial-heading text-2xl font-bold text-[#5BA878]">{calculatedSuccessRate}%</span>
        </div>
        <div className="p-4 rounded-2xl bg-[#191716] border border-[#302A28]">
          <span className="text-[10px] font-mono uppercase text-[#A49B97] block mb-1">Active Daemons</span>
          <span className="font-editorial-heading text-2xl font-bold text-[#F5F0ED]">{activeCount} active</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-4 shadow-card space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#A49B97] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search activity by automation, error details, trigger, or device ID..."
              className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
            />
          </div>

          {/* Status Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 text-xs shrink-0">
            {(['all', 'success', 'warning', 'error'] as const).map((st) => (
              <button
                key={st}
                onClick={() => {
                  setFilterStatus(st);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors border capitalize ${
                  filterStatus === st
                    ? 'bg-[#EAB7A4] text-[#0A0909] font-semibold border-[#EAB7A4]'
                    : 'bg-[#141211] text-[#A49B97] border-[#2E2724] hover:text-[#F5F0ED]'
                }`}
              >
                {st === 'all' ? 'All Logs' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#262220] text-xs">
          <select
            value={automationFilter}
            onChange={(e) => {
              setAutomationFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter by automation"
            className="px-3 py-1.5 rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          >
            <option value="all">All Automations</option>
            {automations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            value={deviceFilter}
            onChange={(e) => {
              setDeviceFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter by device"
            className="px-3 py-1.5 rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          >
            <option value="all">All Devices</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.name} ({d.status})
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d');
              setCurrentPage(1);
            }}
            aria-label="Filter by date range"
            className="px-3 py-1.5 rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
        </div>
      </div>

      {/* Active In-Flight Executions Monitor */}
      {executions.some((ex) => ex.status === 'pending' || ex.status === 'running') && (
        <div className="bg-[#191716] border border-[#523A33] rounded-2xl p-4 space-y-2.5 shadow-card">
          <div className="flex items-center justify-between text-xs font-semibold text-[#EAB7A4]">
            <span>Active Workflow Executions ({executions.filter((ex) => ex.status === 'pending' || ex.status === 'running').length})</span>
            <span className="text-[11px] font-mono text-[#A49B97]">Live Backend Monitor</span>
          </div>
          <div className="space-y-2">
            {executions
              .filter((ex) => ex.status === 'pending' || ex.status === 'running')
              .map((ex) => (
                <div key={ex.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#121111] border border-[#2B2523] text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#F5F0ED] truncate block">
                      {ex.automationName || ex.automationId}
                    </span>
                    <span className="text-[11px] font-mono text-[#A49B97]">
                      Status: {ex.status} · Trigger: {ex.triggerSource || ex.triggerType}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => cancelExecution(ex.id)}
                    icon={<XCircle className="w-3 h-3 text-[#E06D6D]" />}
                    iconPosition="left"
                  >
                    Cancel
                  </Button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Activity Timeline Table */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl overflow-hidden shadow-card">
        <div className="divide-y divide-[#262220]">
          {paginated.length > 0 ? (
            paginated.map((act) => (
              <motion.div
                key={act.id}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onClick={() => openActivityModal(act)}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#201C1A]/50 transition-colors cursor-pointer group"
              >
                {/* Left details */}
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className="mt-1 shrink-0">
                    {getStatusIcon(act.status)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-semibold text-sm text-[#F5F0ED] group-hover:text-[#EAB7A4] transition-colors truncate">
                        {act.automationName}
                      </span>
                      <Badge
                        variant={
                          act.status === 'success'
                            ? 'active'
                            : act.status === 'warning'
                            ? 'warning'
                            : act.status === 'error'
                            ? 'error'
                            : 'neutral'
                        }
                        size="xs"
                      >
                        {act.status}
                      </Badge>
                      <span className="text-[11px] font-mono text-[#6A625E]">
                        {act.duration}
                      </span>
                    </div>

                    <p className="text-xs text-[#A49B97] line-clamp-2 leading-relaxed">
                      {uiMode === 'simple'
                        ? (() => {
                            const translated = translateExecutionSummary(act);
                            return translated.suggestion
                              ? `${translated.headline} — ${translated.suggestion}`
                              : translated.headline;
                          })()
                        : act.details}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#6A625E] mt-2">
                      <span>Trigger: {act.triggerSource || 'System'}</span>
                      {act.deviceId && (
                        <>
                          <span>•</span>
                          <span>Device: {devices.find((d) => d.deviceId === act.deviceId)?.name || act.deviceId}</span>
                        </>
                      )}
                      <span>•</span>
                      <span>{act.timestamp}</span>
                    </div>
                  </div>
                </div>

                {/* Right Actions */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={(e: React.MouseEvent) => {
                      e.stopPropagation();
                      if (act.executionId && (act.status === 'error' || act.status === 'warning')) {
                        void retryExecution(act.executionId);
                      } else if (act.automationId) {
                        void runAutomation(act.automationId);
                      }
                    }}
                    icon={act.executionId && (act.status === 'error' || act.status === 'warning')
                      ? <RotateCcw className="w-3 h-3 text-[#EAB7A4]" />
                      : <Play className="w-3 h-3 text-[#EAB7A4]" />}
                    iconPosition="left"
                    title={act.executionId && (act.status === 'error' || act.status === 'warning') ? 'Retry failed execution' : 'Run workflow'}
                  >
                    {act.executionId && (act.status === 'error' || act.status === 'warning') ? 'Retry Failed' : 'Re-run'}
                  </Button>

                  <button
                    onClick={(e: React.MouseEvent) => {
                      e.stopPropagation();
                      openActivityModal(act);
                    }}
                    className="p-1.5 rounded-lg text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                    title="View full trace"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            ))
          ) : (
            <div className="p-12 text-center text-xs text-[#A49B97] space-y-2">
              <Terminal className="w-6 h-6 mx-auto text-[#6A625E]" />
              <div>No activity records matching your current filter.</div>
            </div>
          )}
        </div>

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#262220] flex items-center justify-between text-xs text-[#A49B97] bg-[#141211]">
            <span className="font-mono text-[11px]">
              Page {currentPage} of {totalPages} ({filtered.length} total events)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="xs"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ActivityPage;
