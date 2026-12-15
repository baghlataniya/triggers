import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend
} from 'recharts';
import {
  TrendingUp,
  Clock,
  Zap,
  ArrowUpRight,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  X,
  AlertCircle,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useAutomations } from '../context/AutomationContext';
import { api } from '../lib/api';
import { AnalyticsResponse, PatternRecommendationItem } from '../types';

type TimeRange = '7d' | '30d' | '90d' | 'custom';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#191716] border border-[#302A28] rounded-xl p-3 shadow-modal text-xs">
        <div className="font-mono text-[#A49B97] mb-1.5">{label}</div>
        {payload.map((entry: any, index: number) => (
          <div key={index} className="flex items-center justify-between gap-4 py-0.5">
            <span className="flex items-center gap-1.5" style={{ color: entry.color }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}:
            </span>
            <span className="font-semibold text-[#F5F0ED]">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export const InsightsPage: React.FC = () => {
  const navigate = useNavigate();
  const [range, setRange] = useState<TimeRange>('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [recommendations, setRecommendations] = useState<PatternRecommendationItem[]>([]);
  const [observationCount, setObservationCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { automations, stats, refreshData, showToast } = useAutomations();

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const custom = range === 'custom' && fromDate && toDate ? { from: fromDate, to: toDate } : undefined;
      const [analyticsRes, patternRes] = await Promise.all([
        api.getAnalytics(range === 'custom' && !custom ? '30d' : range, custom),
        api.getPatternRecommendations().catch(() => null)
      ]);
      setAnalytics(analyticsRes);
      if (patternRes) {
        setRecommendations(patternRes.recommendations);
        setObservationCount(patternRes.observationCount);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load analytics telemetry.');
    } finally {
      setLoading(false);
    }
  }, [range, fromDate, toDate]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics, stats.totalRuns]);

  const handleAcceptRec = async (rec: PatternRecommendationItem) => {
    try {
      await api.acceptRecommendation(rec.id);
      setRecommendations((prev) => prev.filter((r) => r.id !== rec.id));
      await refreshData();
      showToast(`Created "${rec.proposedAutomation.name}" from learned pattern.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not accept recommendation.', 'error');
    }
  };

  const handleDismissRec = async (recId: string) => {
    try {
      await api.dismissRecommendation(recId);
      setRecommendations((prev) => prev.filter((r) => r.id !== recId));
      showToast('Recommendation dismissed.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Could not dismiss recommendation.', 'error');
    }
  };

  const currentData = analytics?.series || [];
  const totalExecutions = analytics?.summary.totalRuns ?? 0;
  const timeSavedHrs = analytics?.summary.estimatedHoursSaved ?? 0;
  const averageLatencyMs = analytics?.summary.averageLatencyMs ?? 0;
  const reliability = analytics?.summary.successRate ?? 0;
  const insights = analytics?.insights || [];
  const failureReasons = analytics?.failureBreakdown?.byReason || [];
  const failingWorkflows = analytics?.failureBreakdown?.byAutomation || [];

  const sortedLeaderboard = [...automations].sort((a, b) => b.runsCount - a.runsCount);

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-10">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-[#302A28]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-editorial-heading text-2xl sm:text-3xl font-bold text-[#F5F0ED] tracking-tight">
              Insights &amp; Analytics
            </h2>
            <span className="text-[10px] font-mono text-[#5BA878] px-2 py-0.5 rounded-full bg-[#142318] border border-[#22442C]">
              Real Execution Telemetry
            </span>
          </div>
          <p className="text-xs text-[#A49B97] mt-1">
            Aggregated directly from MongoDB Execution and Automation records
            {analytics?.dateRange ? ` (${analytics.dateRange.from} -> ${analytics.dateRange.to})` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#141211] p-1 rounded-xl border border-[#2B2523]">
            {(['7d', '30d', '90d'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setRange(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                  range === tab
                    ? 'bg-[#262220] text-[#EAB7A4] shadow-sm font-semibold'
                    : 'text-[#A49B97] hover:text-[#F5F0ED]'
                }`}
              >
                {tab === '7d' ? 'Last 7 Days' : tab === '30d' ? 'Last 30 Days' : 'Last 90 Days'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-[#141211] px-2.5 py-1 rounded-xl border border-[#2B2523] text-[11px]">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                if (e.target.value && toDate) setRange('custom');
              }}
              aria-label="Start date"
              className="bg-transparent text-[#F5F0ED] font-mono focus:outline-none"
            />
            <span className="text-[#6A625E]">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                if (fromDate && e.target.value) setRange('custom');
              }}
              aria-label="End date"
              className="bg-transparent text-[#F5F0ED] font-mono focus:outline-none"
            />
          </div>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-[#241313] border border-[#522929] flex items-center justify-between gap-4 text-xs text-[#F28B8B]">
          <span>{loadError}</span>
          <Button
            variant="outline"
            size="xs"
            onClick={() => void loadAnalytics()}
            icon={<RefreshCw className="w-3 h-3" />}
          >
            Retry
          </Button>
        </div>
      )}

      {/* KPI Highlight Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <div className="p-5 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#A49B97]">Executions ({range})</span>
            <Zap className="w-4 h-4 text-[#EAB7A4]" />
          </div>
          <div className="font-editorial-heading text-3xl font-bold text-[#F5F0ED]">{totalExecutions}</div>
          <div className="text-[11px] font-mono text-[#5BA878] mt-2 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{stats.active} active automations</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#A49B97]">Estimated Time Saved</span>
            <Clock className="w-4 h-4 text-[#EAB7A4]" />
          </div>
          <div className="font-editorial-heading text-3xl font-bold text-[#EAB7A4]">{timeSavedHrs} hrs</div>
          <div className="text-[11px] font-mono text-[#A49B97] mt-2">
            <span>Estimate: per-rule mins × successful runs</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#A49B97]">Execution Success Rate</span>
            <ShieldCheck className="w-4 h-4 text-[#5BA878]" />
          </div>
          <div className="font-editorial-heading text-3xl font-bold text-[#5BA878]">{reliability}%</div>
          <div className="text-[11px] font-mono text-[#A49B97] mt-2">
            <span>{analytics?.summary.failedRuns ?? stats.failedRuns} failed in range</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-[#A49B97]">Average Duration</span>
            <TrendingUp className="w-4 h-4 text-[#EAB7A4]" />
          </div>
          <div className="font-editorial-heading text-3xl font-bold text-[#F5F0ED]">{averageLatencyMs}ms</div>
          <div className="text-[11px] font-mono text-[#6A625E] mt-2">
            <span>Measured across completed runs</span>
          </div>
        </div>
      </div>

      {/* Grid of Two Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="p-5 sm:p-6 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
              Runs over time
            </h3>
            <p className="text-xs text-[#A49B97]">
              Actual executions recorded in selected range
            </p>
          </div>

          <div className="w-full h-64">
            {loading && currentData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A49B97]">Loading...</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={currentData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="peachInsight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EAB7A4" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#EAB7A4" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262220" vertical={false} />
                  <XAxis dataKey="day" stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <YAxis allowDecimals={false} stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area type="monotone" dataKey="runs" name="Runs" stroke="#EAB7A4" strokeWidth={2} fill="url(#peachInsight)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
              Success versus failure
            </h3>
            <p className="text-xs text-[#A49B97]">
              Actual successful vs failed execution outcomes
            </p>
          </div>

          <div className="w-full h-64">
            {loading && currentData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A49B97]">Loading...</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={currentData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262220" vertical={false} />
                  <XAxis dataKey="day" stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <YAxis allowDecimals={false} stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: '#A49B97' }} />
                  <Bar dataKey="success" name="Success" fill="#5BA878" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" name="Failed" fill="#E06D6D" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Latency Trend + Failure Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="p-5 sm:p-6 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
                Execution latency trend
              </h3>
              <p className="text-xs text-[#A49B97]">
                Average completion duration (ms) across recorded runs
              </p>
            </div>
            <span className="text-[11px] font-mono text-[#A49B97]">
              Min {analytics?.summary.minLatencyMs ?? 0}ms · Max {analytics?.summary.maxLatencyMs ?? 0}ms
            </span>
          </div>

          <div className="w-full h-56">
            {loading && currentData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#A49B97]">Loading...</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={currentData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262220" vertical={false} />
                  <XAxis dataKey="day" stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <YAxis allowDecimals={false} stroke="#423A37" tick={{ fill: '#A49B97', fontSize: 11 }} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Line type="monotone" dataKey="avgDurationMs" name="Avg Duration (ms)" stroke="#EAB7A4" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl bg-[#191716] border border-[#302A28] shadow-card space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
              Failure breakdown
            </h3>
            <p className="text-xs text-[#A49B97]">
              Root-cause categories and affected workflows in selected period
            </p>
          </div>

          {failureReasons.length === 0 && failingWorkflows.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#A49B97] space-y-1.5">
              <CheckCircle2 className="w-5 h-5 text-[#5BA878] mx-auto" />
              <p className="font-medium text-[#F5F0ED]">Zero recorded failures in this window</p>
              <p className="text-[11px] text-[#6A625E]">Any failing workflows or device errors will appear here automatically.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {failureReasons.length > 0 && (
                <div className="space-y-2">
                  {failureReasons.map((fr) => (
                    <div key={fr.reason} className="p-3 rounded-xl bg-[#121111] border border-[#2B2523] flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-[#F5F0ED]">{fr.reason}</div>
                        {fr.sampleError && (
                          <div className="text-[11px] text-[#A49B97] truncate">{fr.sampleError}</div>
                        )}
                      </div>
                      <span className="text-xs font-mono font-semibold text-[#E06D6D] bg-[#291717] border border-[#522929] px-2 py-0.5 rounded-full shrink-0">
                        {fr.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {failingWorkflows.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[#262220]">
                  <span className="text-[10px] font-mono uppercase text-[#6A625E]">Top failing workflows</span>
                  {failingWorkflows.slice(0, 4).map((fw) => (
                    <div key={fw.automationId} className="flex items-center justify-between text-xs py-1">
                      <span className="text-[#F5F0ED] truncate pr-3">{fw.name}</span>
                      <span className="font-mono text-[#E06D6D] shrink-0">
                        {fw.failedRuns}/{fw.totalRuns} failed ({fw.failureRate}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* AI-Powered Grounded Insights */}
      <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#EAB7A4]" />
            <span>AI Ecosystem Diagnostics &amp; Actionable Insights</span>
          </h3>
          <p className="text-xs text-[#A49B97]">
            Computed deterministically from live execution history, device state, and automation rules
          </p>
        </div>

        {insights.length === 0 ? (
          <p className="text-xs text-[#A49B97] py-2">
            No anomalies, underused rules, or urgent diagnostics detected in this window.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="p-4 rounded-xl bg-[#121111] border border-[#2E2724] flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    {ins.severity === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-[#E06D6D] shrink-0" />
                    ) : ins.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-[#D99B43] shrink-0" />
                    ) : ins.severity === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#5BA878] shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-[#EAB7A4] shrink-0" />
                    )}
                    <h4 className="text-sm font-semibold text-[#F5F0ED]">{ins.title}</h4>
                  </div>
                  <p className="text-xs text-[#A49B97]">{ins.explanation}</p>
                  <p className="text-[11px] text-[#EAB7A4]/90">Suggestion: {ins.suggestion}</p>
                </div>
                <div className="pt-2 border-t border-[#221D1B] flex justify-end">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => navigate(ins.actionPath)}
                  >
                    {ins.actionLabel}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Most-Used Automations Leaderboard */}
      <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
            Most-used automations
          </h3>
          <p className="text-xs text-[#A49B97]">
            Ranked by actual execution frequency and configured time-saved estimates
          </p>
        </div>

        {sortedLeaderboard.length === 0 ? (
          <p className="text-xs text-[#A49B97] py-4">No automations configured yet.</p>
        ) : (
          <div className="divide-y divide-[#262220]">
            {sortedLeaderboard.map((aut, idx) => (
              <div
                key={aut.id}
                className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs font-bold text-[#EAB7A4] w-5">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <div className="font-semibold text-xs text-[#F5F0ED]">{aut.name}</div>
                    <div className="text-[11px] text-[#A49B97]">{aut.triggerType}</div>
                  </div>
                </div>

                <div className="flex items-center gap-6 text-xs font-mono text-[#A49B97]">
                  <div>
                    <span className="text-[#6A625E] block text-[9px]">RUNS</span>
                    <span className="font-semibold text-[#F5F0ED]">{aut.runsCount}</span>
                  </div>
                  <div>
                    <span className="text-[#6A625E] block text-[9px]">EST. SAVED</span>
                    <span className="font-semibold text-[#EAB7A4]">
                      {(((aut.runsCount || 0) * (aut.estimatedMinutesSaved ?? 5)) / 60).toFixed(1)}h
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6A625E] block text-[9px]">RELIABILITY</span>
                    <span className="font-semibold text-[#5BA878]">{aut.successRate ?? 100}%</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Behavioral Pattern Analysis & Personalized Recommendations */}
      <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#EAB7A4]" />
              <span>Behavioral Learning &amp; Explainable Recommendations</span>
            </h3>
            <p className="text-xs text-[#A49B97]">
              Analyzed {observationCount} OS/app/manual metadata observation(s) with deterministic multi-factor scoring
            </p>
          </div>
        </div>

        {recommendations.length === 0 ? (
          <p className="text-xs text-[#A49B97] py-3">
            No pending pattern recommendations right now. Keep using your apps with the Desktop Agent online and TriggerX will surface recurring sequences and weekday habits here.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec) => {
              const sb = rec.scoreBreakdown;
              const factors = sb ? [
                { label: 'Frequency', value: sb.frequencyScore },
                { label: 'Consistency', value: sb.consistencyScore },
                { label: 'Time Regularity', value: sb.timeRegularityScore },
                { label: 'Co-occurrence', value: sb.coOccurrenceScore },
                { label: 'Sequence', value: sb.sequenceSimilarityScore },
                { label: 'Usefulness', value: sb.usefulnessScore }
              ].filter((f) => f.value > 0) : [];

              return (
                <div key={rec.id} className="p-4 rounded-xl bg-[#121111] border border-[#2E2724] space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-[#EAB7A4]">{rec.patternType.replace('_', ' ')}</span>
                        <h4 className="text-sm font-semibold text-[#F5F0ED]">{rec.title}</h4>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#5BA878] bg-[#142318] border border-[#24422B] px-2 py-0.5 rounded-full">
                        {Math.round(rec.confidence * 100)}% conf
                      </span>
                    </div>
                    <p className="text-xs text-[#A49B97]">{rec.description}</p>

                    {factors.length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {factors.map((f) => (
                          <div key={f.label} className="text-[10px] font-mono bg-[#191716] px-2 py-1 rounded border border-[#262220] flex items-center justify-between">
                            <span className="text-[#A49B97]">{f.label}</span>
                            <span className="text-[#EAB7A4]">{Math.round(f.value * 100)}%</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {rec.explanationFactors && rec.explanationFactors.length > 0 && (
                      <div className="text-[11px] text-[#A49B97] space-y-0.5">
                        {rec.explanationFactors.map((ef, i) => (
                          <div key={i}>• {ef}</div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#221D1B]">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => void handleAcceptRec(rec)}
                      icon={<CheckCircle2 className="w-3 h-3" />}
                      iconPosition="left"
                      className="flex-1 justify-center"
                    >
                      Approve &amp; Create
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => void handleDismissRec(rec.id)}
                      icon={<X className="w-3 h-3" />}
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default InsightsPage;
