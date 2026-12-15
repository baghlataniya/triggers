import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, CheckCircle2, Globe, LoaderCircle, RefreshCw, ShieldCheck, Sparkles, Workflow, Zap } from 'lucide-react';
import { clearRuntimeApiUrl, getApiBaseUrl, hydrateRuntimeServerUrl, probeServerHealth, setRuntimeApiUrl } from '../../lib/api';
import { disconnectRealtimeSocket } from '../../lib/realtime';
import { useAuth } from '../../context/auth';

interface AuthPageShellProps {
  title: string;
  description: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  spaciousText?: boolean;
}

export const AuthPageShell: React.FC<AuthPageShellProps> = ({
  title,
  description,
  children,
  footer,
  spaciousText = false
}) => {
  const { retrySessionCheck } = useAuth();
  const [serverOpen, setServerOpen] = useState(false);
  const [currentUrl, setCurrentUrl] = useState(() => getApiBaseUrl());
  const [urlDraft, setUrlDraft] = useState(() => getApiBaseUrl());
  const [healthState, setHealthState] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle');
  const [healthMsg, setHealthMsg] = useState('');

  useEffect(() => {
    let active = true;
    void hydrateRuntimeServerUrl().then(async (resolved) => {
      if (!active) return;
      setCurrentUrl(resolved);
      setUrlDraft(resolved);
      setHealthState('checking');
      const probe = await probeServerHealth(resolved);
      if (!active) return;
      setHealthState(probe.ok ? 'ok' : 'error');
      setHealthMsg(
        probe.ok
          ? `Connected (${probe.latencyMs}ms · DB ${probe.database})`
          : (probe.error || 'Server unreachable')
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const handleApplyServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setHealthState('checking');
    setHealthMsg('Verifying backend health...');
    try {
      const normalized = await setRuntimeApiUrl(urlDraft);
      const probe = await probeServerHealth(normalized);
      setCurrentUrl(normalized);
      setUrlDraft(normalized);
      if (probe.ok) {
        disconnectRealtimeSocket();
        setHealthState('ok');
        setHealthMsg(`Connected (${probe.latencyMs}ms · DB ${probe.database})`);
        await retrySessionCheck();
      } else {
        setHealthState('error');
        setHealthMsg(probe.error || 'Backend URL saved, but health check failed.');
      }
    } catch (err: any) {
      setHealthState('error');
      setHealthMsg(err?.message || 'Enter a valid http:// or https:// backend URL.');
    }
  };

  const handleResetServerUrl = async () => {
    setHealthState('checking');
    const fallback = await clearRuntimeApiUrl();
    setCurrentUrl(fallback);
    setUrlDraft(fallback);
    disconnectRealtimeSocket();
    const probe = await probeServerHealth(fallback);
    setHealthState(probe.ok ? 'ok' : 'error');
    setHealthMsg(probe.ok ? `Connected (${probe.latencyMs}ms)` : (probe.error || 'Unreachable'));
    await retrySessionCheck();
  };

  return (
  <main className="relative min-h-screen overflow-hidden bg-[#0A0909] bg-halftone-subtle text-[#F5F0ED]">
    <div className="pointer-events-none absolute -left-40 top-12 h-96 w-96 rounded-full bg-[#EAB7A4]/[0.07] blur-[110px]" />
    <div className="pointer-events-none absolute -right-36 bottom-0 h-96 w-96 rounded-full bg-[#EAB7A4]/[0.05] blur-[120px]" />

    <div className="relative mx-auto grid min-h-screen w-full max-w-7xl grid-cols-1 items-center gap-10 px-4 py-8 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-12 lg:py-12">
      <section className="mx-auto w-full max-w-xl lg:mx-0">
        <Link to="/landing" className="group mb-9 inline-flex items-center gap-3" aria-label="TriggerX home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#3A3330] bg-[#191716] text-[#EAB7A4] transition-colors group-hover:border-[#EAB7A4]/50">
            <Zap className="h-4 w-4 fill-[#EAB7A4]/20" />
          </span>
          <span>
            <span className="block font-editorial-heading text-lg font-extrabold tracking-tight">
              Trigger<span className="text-[#EAB7A4]">X</span>
            </span>
            <span className="mt-0.5 block text-[9px] font-mono font-semibold uppercase tracking-[0.2em] text-[#827975]">
              Intelligent automation
            </span>
          </span>
        </Link>

        <div className={`mb-4 inline-flex items-center gap-2 rounded-full border border-[#EAB7A4]/20 bg-[#EAB7A4]/[0.06] text-[10px] font-mono uppercase text-[#EAB7A4] ${spaciousText ? 'ml-2 px-4 py-2 tracking-[0.18em]' : 'px-3 py-1.5 tracking-[0.16em]'}`}>
          <Sparkles className="h-3.5 w-3.5" />
          Your workflow, already in motion
        </div>
        <h2 className={`max-w-lg font-editorial-heading text-4xl font-bold leading-[1.08] sm:text-5xl ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : 'tracking-tight'}`}>
          Make room for
          <span className="mt-1 block text-[#EAB7A4]">the work that matters.</span>
        </h2>
        <p className="mt-5 max-w-lg text-sm leading-7 text-[#A49B97] sm:text-base">
          Turn the routines around your day into thoughtful automations—and keep every workflow easy to follow from one calm workspace.
        </p>

        <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <div className="flex items-start gap-3 rounded-2xl border border-[#302A28]/80 bg-[#121111]/70 p-3.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#3A3330] bg-[#191716] text-[#EAB7A4]">
              <Workflow className="h-4 w-4" />
            </span>
            <div>
              <h3 className={`text-xs font-semibold text-[#F5F0ED] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>Automations that fit your day</h3>
              <p className={`mt-1 text-[11px] leading-5 text-[#827975] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>Connect the triggers and actions behind your repeat work.</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl border border-[#302A28]/80 bg-[#121111]/70 p-3.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#3A3330] bg-[#191716] text-[#EAB7A4]">
              <Activity className="h-4 w-4" />
            </span>
            <div>
              <h3 className={`text-xs font-semibold text-[#F5F0ED] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>Every run, in view</h3>
              <p className={`mt-1 text-[11px] leading-5 text-[#827975] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>Follow activity, status, and insights as your workspace evolves.</p>
            </div>
          </div>
        </div>

        <div className="mt-7 hidden max-w-lg items-center justify-between rounded-2xl border border-[#302A28] bg-[#121111]/80 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.3)] sm:flex">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAB7A4]/10 text-[#EAB7A4]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className={`text-[10px] font-mono uppercase text-[#6A625E] ${spaciousText ? 'tracking-[0.12em]' : 'tracking-widest'}`}>Your workspace</p>
              <p className={`mt-1 text-xs font-medium text-[#F5F0ED] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>Private by design. Clear by default.</p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-[#6A625E]" />
        </div>
      </section>

      <div className="mx-auto w-full max-w-[500px] lg:mx-0 lg:justify-self-end">
        <section className="rounded-3xl border border-[#302A28] bg-[#121111]/95 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.55)] sm:p-8">
          <div className="mb-7">
            <p className={`mb-3 text-[10px] font-mono uppercase text-[#EAB7A4] ${spaciousText ? 'tracking-[0.24em]' : 'tracking-[0.22em]'}`}>Secure workspace access</p>
            <h1 className={`font-editorial-heading text-2xl font-bold sm:text-3xl ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : 'tracking-tight'}`}>{title}</h1>
            <p className={`mt-2 text-sm leading-6 text-[#A49B97] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.025em]' : ''}`}>{description}</p>
          </div>
          {children}
        </section>

        <div className={`mt-5 text-center text-sm text-[#A49B97] ${spaciousText ? 'tracking-[0.01em] [word-spacing:0.02em]' : ''}`}>{footer}</div>

        {/* Pre-login Backend Server Configuration */}
        <div className="mt-5 rounded-2xl border border-[#302A28] bg-[#121111]/90 px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Globe className="w-3.5 h-3.5 text-[#EAB7A4] shrink-0" />
              <span className="text-[#A49B97] truncate font-mono text-[11px]" title={currentUrl}>
                {currentUrl}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                  healthState === 'ok'
                    ? 'bg-[#142318] border-[#22442C] text-[#5BA878]'
                    : healthState === 'checking'
                      ? 'bg-[#251E1C] border-[#523A33] text-[#EAB7A4]'
                      : healthState === 'error'
                        ? 'bg-[#2B1616] border-[#5C2929] text-[#F28B8B]'
                        : 'bg-[#191716] border-[#302A28] text-[#A49B97]'
                }`}
              >
                {healthState === 'checking' && <LoaderCircle className="w-2.5 h-2.5 animate-spin" />}
                {healthState === 'ok' && <CheckCircle2 className="w-2.5 h-2.5" />}
                {healthState === 'ok' ? 'Online' : healthState === 'checking' ? 'Checking' : healthState === 'error' ? 'Offline' : 'Ready'}
              </span>
              <button
                type="button"
                onClick={() => setServerOpen((v) => !v)}
                className="text-[11px] font-medium text-[#EAB7A4] hover:text-[#F4C9B8]"
              >
                {serverOpen ? 'Hide' : 'Configure Server'}
              </button>
            </div>
          </div>

          {healthMsg && (
            <p className={`mt-1.5 text-[11px] ${healthState === 'error' ? 'text-[#F28B8B]' : 'text-[#827975]'}`}>
              {healthMsg}
            </p>
          )}

          {serverOpen && (
            <form onSubmit={(e) => void handleApplyServerUrl(e)} className="mt-3 pt-3 border-t border-[#262220] space-y-2">
              <label htmlFor="prelogin-server-url" className="block text-[10px] font-mono uppercase text-[#A49B97]">
                TriggerX Cloud Backend API URL
              </label>
              <input
                id="prelogin-server-url"
                type="url"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://your-triggerx-api.onrender.com/api"
                className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-3 py-2 text-xs font-mono text-[#F5F0ED] placeholder:text-[#6A625E] focus:border-[#EAB7A4]/70 focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleResetServerUrl()}
                  className="inline-flex items-center gap-1 text-[11px] text-[#A49B97] hover:text-[#F5F0ED]"
                >
                  <RefreshCw className="w-3 h-3" />
                  Reset Default
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#EAB7A4] text-[#0A0909] text-xs font-semibold hover:bg-[#F4C9B8] transition-colors"
                >
                  Test &amp; Apply
                </button>
              </div>
            </form>
          )}
        </div>

        <p className={`mt-6 text-center text-[10px] font-mono uppercase text-[#6A625E] ${spaciousText ? 'tracking-[0.12em]' : 'tracking-widest'}`}>
          Built for clearer, more connected work
        </p>
      </div>
    </div>
  </main>
  );
};
