import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Clock,
  Play,
  Terminal,
  Layers,
  RotateCcw,
  Wrench,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Laptop,
  Activity as ActivityIcon
} from 'lucide-react';
import { Button } from '../ui/Button';
import { useAutomations } from '../../context/AutomationContext';
import { api } from '../../lib/api';
import { ExecutionRecord } from '../../types';
import { translateExecutionSummary } from '../../lib/errorTranslator';

function getTroubleshootingHint(details: string, actionResults?: Array<{ error?: string }>): string {
  const combined = `${details} ${(actionResults || []).map((a) => a.error || '').join(' ')}`.toLowerCase();
  if (combined.includes('offline') || combined.includes('not connected') || combined.includes('targets paired device')) {
    return 'The target desktop device was offline when this step executed. Start the Desktop Agent (`npm run agent:start`) or assign this workflow to an online device under Automations.';
  }
  if (combined.includes('consent')) {
    return 'This workflow includes a sensitive action without consent. Open the automation editor, review the sensitive action warning, and grant consent before saving.';
  }
  if (combined.includes('not found') || combined.includes('enoent') || combined.includes('executable') || combined.includes('path')) {
    return 'The target application or path could not be resolved on the machine. Verify the executable/folder path in Devices -> Configure App Paths.';
  }
  if (combined.includes('allowlist') || combined.includes('blocked') || combined.includes('permission')) {
    return 'Security safeguards blocked this action or command. Review Settings permissions and the command allowlist before retrying.';
  }
  if (combined.includes('timeout') || combined.includes('timed out')) {
    return 'The action exceeded its timeout window. Ensure the target service or port is reachable on the host machine and retry.';
  }
  return 'Inspect the failed action step above or ask the AI Assistant to analyze this execution failure and repair the workflow.';
}

export const ActivityDetailModal: React.FC = () => {
  const { isActivityModalOpen, closeActivityModal, selectedActivity, runAutomation, retryExecution, devices, uiMode } = useAutomations();
  const [showRawDiagnostics, setShowRawDiagnostics] = useState(false);
  const [liveExecution, setLiveExecution] = useState<ExecutionRecord | null>(null);
  const [loadingExecution, setLoadingExecution] = useState(false);

  useEffect(() => {
    setShowRawDiagnostics(uiMode === 'advanced');
  }, [uiMode, selectedActivity?.id]);

  useEffect(() => {
    if (!isActivityModalOpen || !selectedActivity?.executionId) {
      setLiveExecution(null);
      return;
    }

    let cancelled = false;
    let pollTimer: number | undefined;

    const loadExecution = async () => {
      try {
        if (!liveExecution) setLoadingExecution(true);
        const rec = await api.getExecution(selectedActivity.executionId!);
        if (cancelled) return;
        setLiveExecution(rec);
        if (rec.status === 'pending' || rec.status === 'running') {
          pollTimer = window.setTimeout(loadExecution, 800);
        }
      } catch {
        // Fall back gracefully to selectedActivity summary fields
      } finally {
        if (!cancelled) setLoadingExecution(false);
      }
    };

    void loadExecution();
    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [isActivityModalOpen, selectedActivity?.executionId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isActivityModalOpen) {
        closeActivityModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActivityModalOpen, closeActivityModal]);

  if (!isActivityModalOpen || !selectedActivity) return null;

  const friendlySummary = translateExecutionSummary(selectedActivity);
  const effectiveStatus = liveExecution?.status || selectedActivity.executionStatus || selectedActivity.status;
  const effectiveDuration = liveExecution?.durationMs !== undefined ? `${liveExecution.durationMs}ms` : selectedActivity.duration;
  const effectiveDeviceId = liveExecution?.deviceId || selectedActivity.deviceId || '';
  const targetDevice = devices.find((d) => d.deviceId === effectiveDeviceId);
  const effectiveSteps = (liveExecution?.actionResults && liveExecution.actionResults.length > 0)
    ? liveExecution.actionResults.map((step) => ({
        order: step.actionIndex,
        type: step.actionType,
        status: step.status,
        attempts: step.attempts ?? 1,
        startedAt: step.startedAt || null,
        completedAt: step.completedAt || null,
        durationMs: step.durationMs ?? 0,
        result: step.result || step.message || '',
        error: step.error || '',
        metadata: (step.metadata || {}) as Record<string, any>
      }))
    : (selectedActivity.actionResults || []).map((step) => ({
        order: step.order,
        type: step.type,
        status: step.status,
        attempts: step.attempts ?? 1,
        startedAt: null as string | null,
        completedAt: null as string | null,
        durationMs: step.durationMs ?? 0,
        result: step.result || '',
        error: step.error || '',
        metadata: {} as Record<string, any>
      }));
  const effectiveLogs = (liveExecution?.logs && liveExecution.logs.length > 0)
    ? liveExecution.logs
    : (selectedActivity.logs || []);
  const triggerContextEntries = Object.entries(liveExecution?.triggerContext || {}).filter(
    ([, val]) => val !== undefined && val !== null && val !== '' && typeof val !== 'object'
  );

  // Compute proportional waterfall timing offsets using real timestamps or step durations
  const execStartMs = liveExecution?.startedAt ? new Date(liveExecution.startedAt).getTime() : null;
  const totalStepDurationMs = Math.max(
    1,
    liveExecution?.durationMs || effectiveSteps.reduce((sum, s) => sum + (s.durationMs || 0), 0)
  );
  let cumulativeOffsetMs = 0;
  const timelineSteps = effectiveSteps.map((step) => {
    const startOffset =
      execStartMs && step.startedAt
        ? Math.max(0, new Date(step.startedAt).getTime() - execStartMs)
        : cumulativeOffsetMs;
    const widthMs = Math.max(1, step.durationMs || 0);
    cumulativeOffsetMs = startOffset + widthMs;
    const leftPct = Math.min(96, Math.max(0, (startOffset / totalStepDurationMs) * 100));
    const widthPct = Math.min(100 - leftPct, Math.max(3, (widthMs / totalStepDurationMs) * 100));
    return { ...step, leftPct, widthPct };
  });

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="w-5 h-5 text-[#5BA878]" />;
      case 'warning':
        return <AlertTriangle className="w-5 h-5 text-[#D99B43]" />;
      case 'error':
        return <AlertCircle className="w-5 h-5 text-[#E06D6D]" />;
      default:
        return <Clock className="w-5 h-5 text-[#A49B97]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-md overflow-y-auto"
      onClick={closeActivityModal}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#191716] border border-[#302A28] rounded-2xl shadow-modal overflow-hidden flex flex-col max-h-[90vh] my-auto"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#302A28] flex items-center justify-between shrink-0 bg-[#141211]">
          <div className="flex items-center gap-3">
            <div className="mt-0.5 shrink-0">
              {getStatusIcon(selectedActivity.status)}
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
                {selectedActivity.automationName}
              </h3>
              <p className="text-xs text-[#A49B97]">
                Execution trace: {selectedActivity.id}
              </p>
            </div>
          </div>

          <button
            onClick={closeActivityModal}
            className="text-[#A49B97] hover:text-[#F5F0ED] p-1.5 rounded-lg hover:bg-[#262220] transition-colors"
            aria-label="Close trace modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
              <span className="text-[10px] font-mono text-[#A49B97] block uppercase">Status</span>
              <span className="text-xs font-bold text-[#F5F0ED] capitalize inline-flex items-center gap-1.5">
                {(effectiveStatus === 'pending' || effectiveStatus === 'running') && (
                  <ActivityIcon className="w-3 h-3 text-[#EAB7A4] animate-pulse" />
                )}
                {effectiveStatus}
              </span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
              <span className="text-[10px] font-mono text-[#A49B97] block uppercase">Duration</span>
              <span className="text-xs font-bold text-[#EAB7A4] font-mono">{effectiveDuration}</span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
              <span className="text-[10px] font-mono text-[#A49B97] block uppercase">Timestamp</span>
              <span className="text-xs font-medium text-[#F5F0ED]">{selectedActivity.timestamp}</span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
              <span className="text-[10px] font-mono text-[#A49B97] block uppercase">Trigger</span>
              <span className="text-xs font-medium text-[#F5F0ED] truncate block">
                {liveExecution?.triggerSource || selectedActivity.triggerSource || 'System'}
              </span>
            </div>
            <div className="bg-[#121111] p-3 rounded-xl border border-[#2B2523]">
              <span className="text-[10px] font-mono text-[#A49B97] block uppercase">Device</span>
              <span className="text-xs font-medium text-[#F5F0ED] truncate inline-flex items-center gap-1">
                <Laptop className="w-3 h-3 text-[#EAB7A4] shrink-0" />
                {targetDevice?.name || effectiveDeviceId || 'Local / Cloud'}
              </span>
            </div>
          </div>

          {triggerContextEntries.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {triggerContextEntries.slice(0, 6).map(([k, v]) => (
                <span
                  key={k}
                  className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#121111] border border-[#2B2523] text-[#A49B97]"
                >
                  {k}: <span className="text-[#F5F0ED]">{String(v)}</span>
                </span>
              ))}
            </div>
          )}

          {/* Plain-English Outcome Summary */}
          <div className="p-4 rounded-xl bg-[#121111] border border-[#2E2724] space-y-2">
            <span className="text-[11px] font-mono uppercase text-[#EAB7A4] block">
              What Happened
            </span>
            <h4 className="text-sm font-semibold text-[#F5F0ED]">
              {friendlySummary.headline}
            </h4>
            <p className="text-xs text-[#A49B97] leading-relaxed">
              {friendlySummary.explanation}
            </p>
            {friendlySummary.suggestion && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F5F0ED]">
                <span>
                  <strong className="text-[#EAB7A4]">Next step:</strong> {friendlySummary.suggestion}
                </span>
                {friendlySummary.actionRoute && friendlySummary.actionLabel && (
                  <Link
                    to={friendlySummary.actionRoute}
                    onClick={closeActivityModal}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EAB7A4] hover:underline shrink-0"
                  >
                    {friendlySummary.actionLabel}
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                )}
              </div>
            )}
          </div>

          {(selectedActivity.status === 'error' || selectedActivity.status === 'warning') && (
            <div className="p-4 rounded-xl bg-[#241614] border border-[#523029] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase text-[#EAB7A4] flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5" />
                  Troubleshooting Suggestion
                </span>
                <Link
                  to="/assistant"
                  onClick={closeActivityModal}
                  className="text-[11px] font-medium text-[#EAB7A4] hover:underline inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  Ask AI Assistant
                </Link>
              </div>
              <p className="text-xs text-[#F5F0ED] leading-relaxed">
                {getTroubleshootingHint(selectedActivity.details, selectedActivity.actionResults)}
              </p>
            </div>
          )}

          {timelineSteps.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F5F0ED]">
                <span className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#EAB7A4]" />
                  <span>Execution Timeline &amp; Step Waterfall ({timelineSteps.length})</span>
                </span>
                {loadingExecution && (
                  <span className="text-[10px] font-mono text-[#A49B97]">Syncing trace...</span>
                )}
              </div>
              <div className="space-y-2">
                {timelineSteps.map((action) => {
                  const barColor =
                    action.status === 'success'
                      ? 'bg-[#5BA878]'
                      : action.status === 'failed'
                        ? 'bg-[#E06D6D]'
                        : action.status === 'running'
                          ? 'bg-[#EAB7A4] animate-pulse'
                          : 'bg-[#D99B43]';
                  return (
                    <div key={`${action.order}-${action.type}`} className="p-3 rounded-xl bg-[#121111] border border-[#2B2523] space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-[#F5F0ED]">
                          {action.order + 1}. {action.type}
                          {action.attempts > 1 && (
                            <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#221F1E] border border-[#302A28] text-[#D99B43]">
                              {action.attempts} attempts
                            </span>
                          )}
                        </span>
                        <span className={`text-[10px] font-mono uppercase ${
                          action.status === 'success' ? 'text-[#5BA878]' : action.status === 'failed' ? 'text-[#E06D6D]' : 'text-[#D99B43]'
                        }`}>
                          {action.status}{action.durationMs !== undefined ? ` · ${action.durationMs}ms` : ''}
                        </span>
                      </div>

                      {/* Waterfall proportion bar */}
                      <div className="w-full h-1.5 rounded-full bg-[#191716] overflow-hidden relative">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ marginLeft: `${action.leftPct}%`, width: `${action.widthPct}%` }}
                        />
                      </div>

                      {(action.startedAt || action.completedAt) && (
                        <div className="flex items-center justify-between text-[10px] font-mono text-[#6A625E]">
                          <span>Start: {action.startedAt ? new Date(action.startedAt).toLocaleTimeString() : '—'}</span>
                          <span>End: {action.completedAt ? new Date(action.completedAt).toLocaleTimeString() : '—'}</span>
                        </div>
                      )}

                      {(action.error || action.result) && (
                        <p className="text-[11px] text-[#A49B97] break-words">
                          {action.error || action.result}
                        </p>
                      )}
                      {action.metadata?.emailDelivery && (
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-[#EAB7A4]">
                          <span className="px-2 py-0.5 rounded bg-[#191716] border border-[#302A28]">
                            Provider: {String(action.metadata.emailDelivery.provider || 'email').toUpperCase()}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#191716] border border-[#302A28]">
                            Message ID: {action.metadata.emailDelivery.messageId || 'accepted'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Expandable Raw Technical Logs */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setShowRawDiagnostics((prev) => !prev)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#121111] border border-[#2B2523] hover:border-[#302A28] text-xs font-semibold text-[#F5F0ED] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#EAB7A4]" />
                <span>Technical Trace &amp; Raw Error Details</span>
              </span>
              {showRawDiagnostics ? <ChevronUp className="w-4 h-4 text-[#A49B97]" /> : <ChevronDown className="w-4 h-4 text-[#A49B97]" />}
            </button>

            {showRawDiagnostics && (
              <div className="space-y-2.5">
                {selectedActivity.details && (
                  <div className="p-3 rounded-xl bg-[#0D0C0B] border border-[#2B2523] font-mono text-[11px] text-[#A49B97] break-words">
                    Raw status detail: {selectedActivity.details}
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[#0D0C0B] border border-[#2B2523] font-mono text-xs space-y-1.5 max-h-52 overflow-y-auto">
                  {effectiveLogs.length > 0 ? (
                    effectiveLogs.map((log, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-[11px]">
                        <span className="text-[#6A625E] shrink-0">{log.time}</span>
                        <span
                          className={`font-semibold shrink-0 uppercase text-[9px] px-1 rounded ${
                            log.level === 'error'
                              ? 'bg-[#361515] text-[#E06D6D]'
                              : log.level === 'warn'
                              ? 'bg-[#302111] text-[#D99B43]'
                              : 'bg-[#162419] text-[#5BA878]'
                          }`}
                        >
                          {log.level}
                        </span>
                        <span className="text-[#A49B97]">{log.message}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[#6A625E]">No execution trace logs are available.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#302A28] flex items-center justify-between shrink-0 bg-[#141211]">
          <Button
            variant="ghost"
            size="sm"
            onClick={closeActivityModal}
          >
            Dismiss
          </Button>

          <div className="flex items-center gap-2">
            {selectedActivity.executionId && (selectedActivity.status === 'error' || selectedActivity.status === 'warning') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void retryExecution(selectedActivity.executionId!);
                  closeActivityModal();
                }}
                icon={<RotateCcw className="w-3.5 h-3.5 text-[#EAB7A4]" />}
                iconPosition="left"
              >
                Retry failed execution
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                runAutomation(selectedActivity.automationId);
                closeActivityModal();
              }}
              icon={<Play className="w-3.5 h-3.5 fill-[#0A0909]" />}
              iconPosition="left"
              className="shadow-peach-glow-subtle font-semibold"
            >
              Re-run this workflow
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
