import React, { useEffect, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Activity, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { AnalyticsResponse } from '../../types';

type TimeRange = '7d' | '30d' | '90d';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#191716] border border-[#302A28] rounded-xl p-3 shadow-modal text-xs">
        <div className="font-mono text-[#A49B97] mb-2">{label}</div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#EAB7A4]">
              <span className="w-2 h-2 rounded-full bg-[#EAB7A4]" />
              Total Runs:
            </span>
            <span className="font-semibold text-[#F5F0ED]">{payload[0]?.value ?? 0}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#5BA878]">
              <span className="w-2 h-2 rounded-full bg-[#5BA878]" />
              Success:
            </span>
            <span className="font-semibold text-[#F5F0ED]">{payload[1]?.value ?? 0}</span>
          </div>
          {(payload[2]?.value ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-[#E06D6D]">
                <span className="w-2 h-2 rounded-full bg-[#E06D6D]" />
                Failed:
              </span>
              <span className="font-semibold text-[#F5F0ED]">{payload[2]?.value}</span>
            </div>
          )}
        </div>
      </div>
    );
  }
  return null;
};

export const AutomationChart: React.FC = () => {
  const [range, setRange] = useState<TimeRange>('7d');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.getAnalytics(range)
      .then((res) => {
        if (active) setAnalytics(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [range]);

  const data = analytics?.series || [];
  const totalRuns = analytics?.summary.totalRuns ?? 0;
  const totalSuccess = analytics?.summary.successfulRuns ?? 0;
  const totalFailed = analytics?.summary.failedRuns ?? 0;

  return (
    <div className="rounded-2xl bg-[#191716] border border-[#302A28] p-5 sm:p-6 shadow-card space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[#F5F0ED] tracking-tight">
              Automation activity
            </h3>
            <span className="text-[10px] font-mono text-[#5BA878] px-2 py-0.5 rounded-full bg-[#142318] border border-[#22442C]">
              Live MongoDB Telemetry
            </span>
          </div>
          <p className="text-xs text-[#A49B97] mt-0.5">
            Real execution history aggregated across your selected window.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#121111] p-1 rounded-xl border border-[#2B2523] self-start sm:self-auto">
          {(['7d', '30d', '90d'] as TimeRange[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setRange(tab)}
              className={`px-3 py-1 text-xs font-medium rounded-lg transition-all ${
                range === tab
                  ? 'bg-[#262220] text-[#EAB7A4] shadow-sm font-semibold'
                  : 'text-[#A49B97] hover:text-[#F5F0ED]'
              }`}
            >
              {tab === '7d' ? '7 days' : tab === '30d' ? '30 days' : '90 days'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-[#262220]">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[#EAB7A4]" />
          <span className="text-xs text-[#A49B97]">Total Runs:</span>
          <span className="font-mono text-xs font-semibold text-[#F5F0ED]">{totalRuns}</span>
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#5BA878]" />
          <span className="text-xs text-[#A49B97]">Successful:</span>
          <span className="font-mono text-xs font-semibold text-[#5BA878]">{totalSuccess}</span>
        </div>
        <div className="flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 text-[#E06D6D]" />
          <span className="text-xs text-[#A49B97]">Failed:</span>
          <span className="font-mono text-xs font-semibold text-[#E06D6D]">{totalFailed}</span>
        </div>
      </div>

      <div className="w-full h-[250px] sm:h-[280px]">
        {loading && data.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-[#A49B97]">
            Loading execution telemetry...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="peachGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#EAB7A4" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#EAB7A4" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="successGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#5BA878" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#5BA878" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#262220" vertical={false} />
              <XAxis
                dataKey="day"
                stroke="#423A37"
                tick={{ fill: '#A49B97', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: '#2A2422' }}
              />
              <YAxis
                allowDecimals={false}
                stroke="#423A37"
                tick={{ fill: '#A49B97', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: '#2A2422' }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="runs"
                stroke="#EAB7A4"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#peachGradient)"
              />
              <Area
                type="monotone"
                dataKey="success"
                stroke="#5BA878"
                strokeWidth={1.5}
                fillOpacity={1}
                fill="url(#successGradient)"
              />
              <Area
                type="monotone"
                dataKey="failed"
                stroke="#E06D6D"
                strokeWidth={1}
                fill="transparent"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
