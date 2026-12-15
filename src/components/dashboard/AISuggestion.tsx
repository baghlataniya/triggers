import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, ArrowRight, X, CheckCircle2, ShieldAlert, ChevronLeft, ChevronRight, Edit3 } from 'lucide-react';
import { Button } from '../ui/Button';
import { useAutomations } from '../../context/AutomationContext';
import { api, mapBackendActionType, mapBackendTriggerToCategory } from '../../lib/api';
import { PatternRecommendationItem } from '../../types';

export const AISuggestion: React.FC = () => {
  const { openCreateModal, refreshData, showToast } = useAutomations();
  const [recommendations, setRecommendations] = useState<PatternRecommendationItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [observationCount, setObservationCount] = useState(0);
  const [methodology, setMethodology] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRecommendations = useCallback(async () => {
    try {
      const data = await api.getPatternRecommendations();
      setRecommendations(data.recommendations);
      setActiveIndex(0);
      setTrackingEnabled(data.trackingEnabled);
      setObservationCount(data.observationCount);
      setMethodology(data.methodology);
    } catch {
      // ignore initial error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  const handleAccept = async (rec: PatternRecommendationItem) => {
    setBusyId(rec.id);
    try {
      await api.acceptRecommendation(rec.id);
      showToast(`Created automation "${rec.proposedAutomation.name}" from detected pattern.`, 'success');
      await Promise.all([loadRecommendations(), refreshData()]);
    } catch (err: any) {
      showToast(err.message || 'Could not create suggested automation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (rec: PatternRecommendationItem) => {
    setBusyId(rec.id);
    try {
      await api.dismissRecommendation(rec.id);
      setRecommendations((prev) => prev.filter((item) => item.id !== rec.id));
      setActiveIndex(0);
      showToast('Recommendation dismissed.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Could not dismiss recommendation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCustomize = (rec: PatternRecommendationItem) => {
    const p = rec.proposedAutomation;
    openCreateModal({
      name: p.name,
      description: p.description,
      category: p.category,
      triggerType: mapBackendTriggerToCategory(p.trigger.type),
      triggerConfig: p.trigger.configuration || {},
      conditionLogic: p.conditionLogic || 'AND',
      conditions: p.conditions || [],
      deviceId: p.deviceId ?? null,
      actions: (p.actions || []).map((a, idx) => ({
        id: `rec-act-${idx}`,
        type: mapBackendActionType(a.type),
        target: a.target,
        label: a.label || '',
        requiresConsent: Boolean(a.requiresConsent),
        consentGranted: Boolean(a.consentGranted)
      })),
      enabled: p.enabled
    });
  };

  const top = recommendations[activeIndex] || recommendations[0];

  return (
    <div className="relative rounded-2xl bg-gradient-to-r from-[#1E1917] via-[#191716] to-[#141211] border border-[#3D332F] p-6 sm:p-8 shadow-card overflow-hidden">
      <div className="absolute top-0 right-0 w-96 h-full bg-radial-peach-orb opacity-40 pointer-events-none" />

      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 max-w-xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2B211E] border border-[#523C35] text-[11px] font-mono text-[#EAB7A4]">
              <Sparkles className="w-3.5 h-3.5" />
              PATTERN-BASED SUGGESTIONS
            </span>
            <span className="text-xs text-[#A49B97]">
              {trackingEnabled
                ? `${observationCount} metadata observation(s) analyzed`
                : 'Activity tracking disabled in Settings'}
            </span>
            {recommendations.length > 1 && (
              <div className="flex items-center gap-1 ml-1 bg-[#141211] border border-[#2E2724] rounded-lg px-1.5 py-0.5 text-[10px] font-mono text-[#A49B97]">
                <button
                  onClick={() => setActiveIndex((i) => (i - 1 + recommendations.length) % recommendations.length)}
                  className="hover:text-[#F5F0ED] p-0.5"
                  aria-label="Previous recommendation"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span>{activeIndex + 1}/{recommendations.length}</span>
                <button
                  onClick={() => setActiveIndex((i) => (i + 1) % recommendations.length)}
                  className="hover:text-[#F5F0ED] p-0.5"
                  aria-label="Next recommendation"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <p className="text-xs text-[#A49B97]">Analyzing recent workspace patterns...</p>
          ) : !trackingEnabled ? (
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[#F5F0ED]">Activity pattern learning is paused</h3>
              <p className="text-xs text-[#A49B97]">
                Enable Activity Tracking in Settings if you want TriggerX to suggest automations from recurring app launches.
              </p>
            </div>
          ) : !top ? (
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[#F5F0ED]">Learning your recurring workflows</h3>
              <p className="text-xs text-[#A49B97]">
                As the Desktop Agent observes recurring app combinations or daily habits (metadata only, no private content), personalized workflow suggestions will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <h3 className="text-xl font-bold text-[#F5F0ED] tracking-tight">{top.title}</h3>
              <p className="text-xs sm:text-sm text-[#A49B97] leading-relaxed">{top.description}</p>
              <div className="text-[11px] font-mono text-[#EAB7A4] flex flex-wrap items-center gap-3">
                <span>Confidence: {Math.round(top.confidence * 100)}%</span>
                <span>•</span>
                <span>Observed {top.occurrences}x</span>
                {top.estimatedMinutesSavedPerWeek ? (
                  <>
                    <span>•</span>
                    <span className="text-[#5BA878]">~{top.estimatedMinutesSavedPerWeek} min/wk saved</span>
                  </>
                ) : null}
              </div>
              {top.explanationFactors && top.explanationFactors.length > 0 && (
                <div className="space-y-0.5 text-[11px] text-[#A49B97]">
                  {top.explanationFactors.map((factor, idx) => (
                    <div key={idx}>• {factor}</div>
                  ))}
                </div>
              )}
              {methodology && (
                <p className="text-[10px] text-[#6A625E] flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3 shrink-0" />
                  <span>{methodology}</span>
                </p>
              )}
            </div>
          )}
        </div>

        {top && (
          <div className="space-y-3 lg:w-[390px] shrink-0">
            <div className="text-xs font-mono uppercase text-[#A49B97] tracking-wider">
              Proposed Actions ({top.proposedAutomation.actions.length}):
            </div>
            <div className="space-y-2">
              {top.proposedAutomation.actions.slice(0, 4).map((act, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#121111]/90 border border-[#2E2724] text-xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#EAB7A4] shrink-0" />
                  <span className="font-medium text-[#F5F0ED] shrink-0">{mapBackendActionType(act.type)}:</span>
                  <span className="text-[#A49B97] truncate">{act.target}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                disabled={busyId === top.id}
                onClick={() => void handleAccept(top)}
                icon={<ArrowRight className="w-4 h-4 stroke-[2.5]" />}
                iconPosition="right"
                className="flex-1 justify-center shadow-peach-glow-subtle font-semibold"
              >
                {busyId === top.id ? 'Creating...' : 'Approve & Create'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busyId === top.id}
                onClick={() => handleCustomize(top)}
                icon={<Edit3 className="w-3.5 h-3.5" />}
                title="Customize in workflow builder"
              >
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busyId === top.id}
                onClick={() => void handleDismiss(top)}
                icon={<X className="w-3.5 h-3.5" />}
                title="Dismiss suggestion"
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
