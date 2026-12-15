import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Search,
  HelpCircle,
  Sparkles,
  Laptop,
  Zap,
  ShieldCheck,
  SlidersHorizontal,
  ArrowRight,
  Play
} from 'lucide-react';
import { useAutomations } from '../../context/AutomationContext';
import { Button } from '../ui/Button';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface HelpTopic {
  id: string;
  category: 'Getting Started' | 'Concepts' | 'Safety & Control' | 'Troubleshooting';
  question: string;
  answer: string;
  actionLabel?: string;
  actionRoute?: string;
}

const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'simple-vs-advanced',
    category: 'Getting Started',
    question: 'What is the difference between Simple Mode and Advanced Mode?',
    answer:
      'Simple Mode focuses on everyday workflows using plain language, guided templates, and clean summaries. Advanced Mode exposes every technical rule: AND/OR logic conditions, per-step retries, concurrency limits, cooldown timers, and raw execution telemetry. Switching modes never modifies or deletes your saved automations.'
  },
  {
    id: 'what-is-trigger',
    category: 'Concepts',
    question: 'What is a "Trigger" and an "Action"?',
    answer:
      'A Trigger is what starts your automation automatically (for example: "When I open VS Code" or "Every weekday at 9:00 AM"). An Action is what TriggerX does next (such as opening your work apps, launching URLs, muting distractions, or showing a reminder).'
  },
  {
    id: 'how-ai-builder-works',
    category: 'Getting Started',
    question: 'How does the AI Automation Assistant work?',
    answer:
      'Just type what you want in plain English, like "Every weekday at 9 AM open Slack and Chrome" or "When I open VS Code also start Docker". TriggerX previews every step so you can review, test, edit, and approve before anything runs.',
    actionLabel: 'Open AI Assistant',
    actionRoute: '/assistant'
  },
  {
    id: 'desktop-agent-needed',
    category: 'Concepts',
    question: 'Why do I need the Windows Desktop Agent running?',
    answer:
      'The Windows Desktop Agent safely runs on your PC to detect when apps open and perform local actions like launching applications or opening folders. Check the Devices & Apps page anytime to see if your computer is online.',
    actionLabel: 'Check Devices & Apps',
    actionRoute: '/devices'
  },
  {
    id: 'consent-and-safety',
    category: 'Safety & Control',
    question: 'Can TriggerX run sensitive commands without my permission?',
    answer:
      'No. Sensitive actions (such as custom shell scripts or closing apps) require explicit consent before saving, and you can press "Pause All" or "Emergency Stop" at the top of the screen at any moment.',
    actionLabel: 'Review Permissions',
    actionRoute: '/settings'
  },
  {
    id: 'app-not-opening',
    category: 'Troubleshooting',
    question: 'What should I do if an automation says an app could not be found?',
    answer:
      'Open Devices & Apps and click "Discover Apps" so TriggerX can find the exact installation path on your computer, or enter the full path (for example C:\\Program Files\\...) when editing the automation step.',
    actionLabel: 'Go to Devices & Apps',
    actionRoute: '/devices'
  },
  {
    id: 'device-offline',
    category: 'Troubleshooting',
    question: 'My automation failed with "Target device is offline". How do I fix it?',
    answer:
      'Make sure the TriggerX Desktop Agent is open on your Windows PC and connected to your account. If you work across multiple computers, check which device the automation targets in its Device setting.',
    actionLabel: 'Manage Devices',
    actionRoute: '/devices'
  }
];

const EXAMPLE_PROMPTS = [
  'Every weekday at 9:00 AM open Slack, Chrome, and VS Code',
  'When I open IntelliJ IDEA, start Docker Desktop and wait 5 seconds',
  'At 6:00 PM show a reminder to submit my daily standup notes'
];

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { uiMode, setUiMode, openCreateModal } = useAutomations();
  const [query, setQuery] = useState('');

  const filteredTopics = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return HELP_TOPICS;
    return HELP_TOPICS.filter(
      (topic) =>
        topic.question.toLowerCase().includes(trimmed) ||
        topic.answer.toLowerCase().includes(trimmed) ||
        topic.category.toLowerCase().includes(trimmed)
    );
  }, [query]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
      />

      <div className="relative z-10 w-full max-w-2xl bg-[#191716] border border-[#302A28] rounded-2xl shadow-modal overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#302A28] bg-[#141211] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#EAB7A4]/10 border border-[#EAB7A4]/25 flex items-center justify-center text-[#EAB7A4]">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F5F0ED]">
                TriggerX Quick Guide & Help
              </h3>
              <p className="text-[11px] text-[#A49B97]">
                Plain-English explanations, mode controls, and workflow examples
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#A49B97] hover:text-[#F5F0ED] p-1.5 rounded-lg hover:bg-[#191716] transition-colors"
            aria-label="Close help"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Quick Mode Switch Card */}
          <div className="rounded-xl bg-[#121111] border border-[#302A28] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F0ED]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#EAB7A4]" />
                <span>
                  Current Experience:{' '}
                  <span className="text-[#EAB7A4]">
                    {uiMode === 'simple' ? 'Simple Mode' : 'Advanced Mode'}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-[#A49B97]">
                {uiMode === 'simple'
                  ? 'Designed for everyday productivity with guided prompts and clean templates.'
                  : 'Full rule builder, AND/OR conditions, retries, concurrency limits, and raw logs.'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[#302A28] bg-[#0A0909] p-1 shrink-0">
              <button
                type="button"
                onClick={() => void setUiMode('simple')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  uiMode === 'simple'
                    ? 'bg-[#EAB7A4] text-[#0A0909]'
                    : 'text-[#A49B97] hover:text-[#F5F0ED]'
                }`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => void setUiMode('advanced')}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  uiMode === 'advanced'
                    ? 'bg-[#EAB7A4] text-[#0A0909]'
                    : 'text-[#A49B97] hover:text-[#F5F0ED]'
                }`}
              >
                Advanced
              </button>
            </div>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#A49B97] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help topics (e.g. trigger, device offline, AI, consent)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#121111] border border-[#302A28] focus:border-[#EAB7A4] text-sm text-[#F5F0ED] placeholder-[#6A625E] outline-none transition-colors"
            />
          </div>

          {/* Example prompts */}
          {!query.trim() && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F0ED]">
                <Sparkles className="w-3.5 h-3.5 text-[#EAB7A4]" />
                <span>Try describing a workflow in plain English</span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate('/assistant', { state: { initialPrompt: prompt } });
                    }}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#121111] border border-[#302A28] hover:border-[#EAB7A4]/50 text-left text-xs text-[#F5F0ED] transition-colors group"
                  >
                    <span className="truncate">&ldquo;{prompt}&rdquo;</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EAB7A4] shrink-0">
                      Try <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Searchable Topics */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#F5F0ED]">
              Frequently Asked Questions ({filteredTopics.length})
            </div>

            {filteredTopics.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#121111] border border-[#302A28] text-center text-xs text-[#A49B97]">
                No help articles matched &ldquo;{query}&rdquo;. Try searching &ldquo;trigger&rdquo;, &ldquo;device&rdquo;, or &ldquo;mode&rdquo;.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredTopics.map((topic) => (
                  <div
                    key={topic.id}
                    className="p-4 rounded-xl bg-[#121111] border border-[#302A28] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#191716] border border-[#302A28] text-[#EAB7A4]">
                        {topic.category}
                      </span>
                    </div>
                    <h4 className="text-xs sm:text-sm font-semibold text-[#F5F0ED]">
                      {topic.question}
                    </h4>
                    <p className="text-xs text-[#A49B97] leading-relaxed">
                      {topic.answer}
                    </p>
                    {topic.actionLabel && topic.actionRoute && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(topic.actionRoute!);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EAB7A4] hover:underline pt-0.5"
                      >
                        {topic.actionLabel}
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer quick actions */}
        <div className="px-6 py-3.5 border-t border-[#302A28] bg-[#141211] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-[11px] text-[#A49B97]">
            <span className="inline-flex items-center gap-1">
              <Zap className="w-3 h-3 text-[#EAB7A4]" /> Guided Templates
            </span>
            <span className="inline-flex items-center gap-1">
              <Laptop className="w-3 h-3 text-[#5BA878]" /> Windows Agent
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#EAB7A4]" /> Safe Consent
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose();
                openCreateModal();
              }}
              icon={<Play className="w-3.5 h-3.5" />}
            >
              Create automation
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
