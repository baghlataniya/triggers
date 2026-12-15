import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Bot,
  Send,
  Zap,
  User,
  CheckCircle2,
  Edit3,
  ShieldAlert,
  Sparkles,
  Play,
  AlertTriangle,
  Wrench,
  RotateCcw,
  Trash2
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useAutomations } from '../context/AutomationContext';
import { api, mapBackendActionType, mapBackendTriggerToCategory, computeTriggerDetail } from '../lib/api';
import { AiDirectActionResult, AiInterpretResult } from '../types';

interface DirectExecutionState {
  status: 'running' | 'awaiting_confirmation' | 'success' | 'failed';
  commandName: string;
  durationMs?: number;
  deviceId?: string | null;
  error?: string | null;
  actionResults: AiDirectActionResult[];
}

interface Message {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  interpretation?: AiInterpretResult;
  directExecution?: DirectExecutionState;
  applied?: boolean;
  appliedAutomationId?: string;
  manageCompleted?: string;
}

export const AssistantPage: React.FC = () => {
  const location = useLocation();
  const {
    openCreateModal,
    refreshData,
    runAutomation,
    retryExecution,
    executionStatuses,
    runningAutomationIds,
    showToast
  } = useAutomations();

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'm1',
      sender: 'assistant',
      text: "Hello! I'm your TriggerX AI Workflow Architect. Describe workflows to create, refine drafts across follow-ups ('also open Postman'), manage existing automations (list, explain, pause, resume, delete, run), or diagnose recent execution failures."
    }
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [approvals, setApprovals] = useState<Record<string, boolean>>({});
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [activeProposal, setActiveProposal] = useState<AiInterpretResult['proposedAutomation']>(null);
  const [lastReferencedId, setLastReferencedId] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    externalLlmConfigured: boolean;
    activeMode: string;
    limitationNote: string | null;
  } | null>(null);

  useEffect(() => {
    void api.getAiStatus().then(setAiStatus).catch(() => {});
  }, []);

  useEffect(() => {
    const initial = (location.state as { initialPrompt?: string } | null)?.initialPrompt;
    if (initial && typeof initial === 'string') {
      setInput(initial);
    }
  }, [location.state]);

  const samplePrompts = [
    'Whenever I open IntelliJ IDEA, check if Docker Desktop is running, open Postman, and notify me.',
    'When my battery drops below 20% and unplugged, notify me and enable power saver.',
    'Every weekday at 9 AM, open VS Code and Chrome.',
    'List my automations',
    'Why did my last workflow fail?'
  ];

  const handleResetContext = () => {
    setActiveProposal(null);
    setLastReferencedId(null);
    setMessages([
      {
        id: 'm-reset',
        sender: 'assistant',
        text: 'Conversation context cleared. What workflow would you like to build, inspect, or troubleshoot?'
      }
    ]);
  };

  const runDirectCommand = async (
    msgId: string,
    interp: AiInterpretResult,
    approveSensitiveActions: boolean
  ) => {
    const actions = interp.actions || [];
    if (actions.length === 0) return;

    setMessages((prev) => prev.map((m) => (
      m.id === msgId
        ? {
            ...m,
            directExecution: {
              status: 'running',
              commandName: interp.commandName || 'Direct Command',
              error: null,
              actionResults: actions.map((a) => ({
                type: a.type,
                target: a.target,
                label: a.label,
                status: 'running'
              }))
            }
          }
        : m
    )));

    try {
      const execRes = await api.executeAiCommand({
        actions,
        commandName: interp.commandName || 'Direct Command',
        approveSensitiveActions
      });

      setMessages((prev) => prev.map((m) => (
        m.id === msgId
          ? {
              ...m,
              directExecution: {
                status: execRes.status,
                commandName: execRes.commandName,
                durationMs: execRes.durationMs,
                deviceId: execRes.deviceId,
                error: execRes.error,
                actionResults: execRes.actionResults
              }
            }
          : m
      )));

      if (execRes.status === 'success') {
        showToast(`${execRes.commandName} executed.`, 'success');
      } else {
        showToast(execRes.error || 'Direct command failed.', 'error');
      }
      await refreshData();
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to execute direct command.';
      setMessages((prev) => prev.map((m) => (
        m.id === msgId
          ? {
              ...m,
              directExecution: {
                status: 'failed',
                commandName: interp.commandName || 'Direct Command',
                error: errMsg,
                actionResults: actions.map((a) => ({
                  type: a.type,
                  target: a.target,
                  label: a.label,
                  status: 'failed',
                  error: errMsg
                }))
              }
            }
          : m
      )));
      showToast(errMsg, 'error');
    }
  };

  const handleSend = async (textToSend?: string) => {
    const query = (textToSend ?? input).trim();
    if (!query || isTyping) return;

    const userMsg: Message = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: query
    };

    const nextHistory = [...messages, userMsg].slice(-10).map((m) => ({
      sender: m.sender,
      text: m.text
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInput('');
    setIsTyping(true);

    try {
      const interpretation = await api.interpretAiPrompt({
        prompt: query,
        conversationHistory: nextHistory,
        activeProposal,
        lastReferencedId
      });

      if (interpretation.providerStatus) {
        setAiStatus(interpretation.providerStatus);
      }

      if (interpretation.intent === 'create' || interpretation.intent === 'clarify') {
        setActiveProposal(interpretation.proposedAutomation || null);
      } else if (interpretation.intent === 'execute_now') {
        setActiveProposal(null);
      }
      if (interpretation.targetAutomationId) {
        setLastReferencedId(interpretation.targetAutomationId);
      }

      const botMsgId = `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const actionsList = interpretation.actions || [];
      const initialDirectState: DirectExecutionState | undefined =
        interpretation.intent === 'execute_now'
          ? {
              status: interpretation.requiresApproval ? 'awaiting_confirmation' : 'running',
              commandName: interpretation.commandName || 'Direct Command',
              error: null,
              actionResults: actionsList.map((a) => ({
                type: a.type,
                target: a.target,
                label: a.label,
                status: interpretation.requiresApproval ? 'pending' : 'running'
              }))
            }
          : undefined;

      const botMsg: Message = {
        id: botMsgId,
        sender: 'assistant',
        text: interpretation.summary,
        interpretation,
        ...(initialDirectState ? { directExecution: initialDirectState } : {})
      };
      setMessages((prev) => [...prev, botMsg]);

      if (interpretation.intent === 'execute_now' && !interpretation.requiresApproval) {
        void runDirectCommand(botMsgId, interpretation, false);
      }
    } catch (err: any) {
      const errMsg: Message = {
        id: `err-${Date.now()}`,
        sender: 'assistant',
        text: err.message || 'Could not interpret your request. Try phrasing the trigger and desired actions explicitly.'
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleCustomizeInBuilder = (interp: AiInterpretResult) => {
    const wf = interp.proposedAutomation;
    if (!wf) return;
    openCreateModal({
      name: wf.name,
      description: wf.description,
      category: wf.category,
      triggerType: mapBackendTriggerToCategory(wf.trigger.type),
      triggerConfig: wf.trigger.configuration || {},
      conditionLogic: wf.conditionLogic || 'AND',
      conditions: wf.conditions || [],
      deviceId: wf.deviceId ?? null,
      actions: wf.actions.map((a, idx) => ({
        id: `ai-act-${idx}`,
        type: mapBackendActionType(a.type),
        target: a.target,
        label: a.label || '',
        requiresConsent: Boolean(a.requiresConsent),
        consentGranted: Boolean(a.consentGranted),
        configuration: a.configuration || {}
      })),
      enabled: wf.enabled
    });
  };

  const handleApplyProposal = async (msgId: string, interp: AiInterpretResult) => {
    if (!interp.proposedAutomation) return;
    const errors = interp.validationErrors || [];
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }
    const approved = Boolean(approvals[msgId]);
    if (interp.requiresApproval && !approved) {
      showToast('Please check the consent box to approve sensitive OS/Docker actions first.', 'warning');
      return;
    }

    setApplyingId(msgId);
    try {
      const saved = await api.applyAiProposal({
        intent: interp.intent === 'edit' ? 'edit' : 'create',
        targetAutomationId: interp.targetAutomationId,
        proposedAutomation: interp.proposedAutomation,
        approveSensitiveActions: approved
      });
      setActiveProposal(null);
      setLastReferencedId(saved.id);
      setMessages((prev) => prev.map((m) => (
        m.id === msgId ? { ...m, applied: true, appliedAutomationId: saved.id } : m
      )));
      await refreshData();
      showToast(
        interp.intent === 'edit'
          ? `Updated "${saved.name}" in MongoDB.`
          : `Created and saved "${saved.name}" in MongoDB.`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to apply automation.', 'error');
    } finally {
      setApplyingId(null);
    }
  };

  const handleExecuteManage = async (msgId: string, interp: AiInterpretResult) => {
    const approved = Boolean(approvals[msgId]);
    if (interp.requiresConfirmation && !approved) {
      showToast('Please check the confirmation box before proceeding.', 'warning');
      return;
    }

    setApplyingId(msgId);
    try {
      const res = await api.applyAiProposal({
        intent: 'manage',
        manageAction: interp.manageAction,
        targetAutomationId: interp.targetAutomationId,
        approveSensitiveActions: approved
      });
      setMessages((prev) => prev.map((m) => (
        m.id === msgId ? { ...m, manageCompleted: `Completed "${res.action}" on ${interp.targetAutomationName || 'automation'}.` } : m
      )));
      await refreshData();
      showToast(`Action "${res.action}" completed.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Management command failed.', 'error');
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto h-[calc(100vh-120px)] flex flex-col pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302A28] shrink-0">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-editorial-heading text-2xl font-bold text-[#F5F0ED] tracking-tight">
              AI Assistant
            </h2>
            <span className="text-[10px] font-mono text-[#5BA878] px-2.5 py-0.5 rounded-full bg-[#142318] border border-[#22442C]">
              {aiStatus?.externalLlmConfigured ? `LLM (${aiStatus.activeMode})` : 'Deterministic Schema Compiler'}
            </span>
          </div>
          <p className="text-xs text-[#A49B97] mt-0.5">
            Context-aware multi-turn workflow architect, lifecycle assistant &amp; failure diagnostics
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeProposal && (
            <span className="text-[11px] font-mono text-[#EAB7A4] bg-[#251E1C] px-2.5 py-1 rounded-lg border border-[#523A33]">
              Draft Active: {activeProposal.name}
            </span>
          )}
          <Button variant="ghost" size="xs" onClick={handleResetContext} icon={<RotateCcw className="w-3 h-3" />}>
            New Thread
          </Button>
        </div>
      </div>

      {aiStatus?.limitationNote && (
        <div className="shrink-0 flex items-center gap-2 text-[11px] text-[#D99B43] bg-[#221B14] border border-[#473521] px-3 py-2 rounded-xl">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{aiStatus.limitationNote}</span>
        </div>
      )}

      <div className="space-y-1.5 shrink-0">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#6A625E] block">
          Try Natural Language Commands:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {samplePrompts.map((prompt) => (
            <button
              key={prompt}
              onClick={() => void handleSend(prompt)}
              className="text-xs px-3 py-1.5 rounded-xl bg-[#191716] border border-[#302A28] hover:border-[#EAB7A4]/50 text-[#F5F0ED] hover:text-[#EAB7A4] transition-all shadow-soft text-left"
            >
              "{prompt}"
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 bg-[#191716] border border-[#302A28] rounded-2xl p-4 sm:p-6 shadow-card overflow-y-auto space-y-5">
        {messages.map((msg) => {
          const interp = msg.interpretation;
          const wf = interp?.proposedAutomation;
          const savedId = msg.appliedAutomationId;
          const isRunningSaved = savedId ? runningAutomationIds.includes(savedId) : false;
          const savedExecStatus = savedId ? executionStatuses[savedId] : undefined;

          return (
            <div
              key={msg.id}
              className={`flex items-start gap-3.5 ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
                  msg.sender === 'user'
                    ? 'bg-[#EAB7A4] text-[#0A0909]'
                    : 'bg-[#221F1E] border border-[#3A3330] text-[#EAB7A4]'
                }`}
              >
                {msg.sender === 'user' ? <User className="w-4 h-4 stroke-[2.5]" /> : <Bot className="w-4 h-4" />}
              </div>

              <div
                className={`max-w-xl text-xs sm:text-sm rounded-2xl p-4 leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-[#EAB7A4] text-[#0A0909] font-medium'
                    : 'bg-[#121111] border border-[#302A28] text-[#F5F0ED]'
                }`}
              >
                <p>{msg.text}</p>

                {/* Clarification Request Card */}
                {interp?.intent === 'clarify' && interp.missingInputs && interp.missingInputs.length > 0 && (
                  <div className="mt-3 p-3 rounded-xl bg-[#1C1814] border border-[#523C24] space-y-1.5 text-xs text-[#F2B66D]">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Reply in chat to complete this workflow:</span>
                    </div>
                    {interp.missingInputs.map((m) => (
                      <div key={m.key}>• {m.question}</div>
                    ))}
                  </div>
                )}

                {/* List Automations Card */}
                {interp?.intent === 'list' && interp.listedAutomations && (
                  <div className="mt-3 space-y-1.5">
                    {interp.listedAutomations.length === 0 ? (
                      <div className="text-xs text-[#A49B97]">No automations saved yet.</div>
                    ) : (
                      interp.listedAutomations.map((aut) => (
                        <div key={aut.id} className="flex items-center justify-between gap-2 bg-[#191716] border border-[#2B2523] rounded-lg px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold text-[#F5F0ED] truncate block">{aut.name}</span>
                            <span className="text-[10px] font-mono text-[#A49B97]">{aut.triggerType} · {aut.actionsCount} step(s)</span>
                          </div>
                          <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                            aut.enabled && !aut.paused ? 'bg-[#142318] text-[#5BA878]' : 'bg-[#221F1E] text-[#A49B97]'
                          }`}>
                            {aut.enabled && !aut.paused ? 'Active' : 'Paused'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Explain Workflow Card */}
                {interp?.intent === 'explain' && interp.explainedAutomation && (
                  <div className="mt-3 p-3.5 rounded-xl bg-[#191716] border border-[#302A28] space-y-2 text-xs">
                    <div className="font-semibold text-[#EAB7A4]">{interp.explainedAutomation.name}</div>
                    <div className="text-[#A49B97]">
                      Trigger: <span className="font-mono text-[#F5F0ED]">{interp.explainedAutomation.trigger.type}</span>
                    </div>
                    <div className="space-y-1">
                      {interp.explainedAutomation.actions.map((act, i) => (
                        <div key={i} className="bg-[#121111] px-2.5 py-1.5 rounded border border-[#262220]">
                          {i + 1}. {mapBackendActionType(act.type)} → <span className="font-mono text-[#A49B97]">{act.target}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Diagnostics Card */}
                {interp?.intent === 'diagnose' && interp.diagnosticReport && (
                  <div className="mt-3 p-3.5 rounded-xl bg-[#191716] border border-[#302A28] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5 text-[#EAB7A4]">
                        <Wrench className="w-3.5 h-3.5" />
                        Live Execution Diagnostics
                      </span>
                      <span className="text-[10px] font-mono text-[#A49B97]">
                        Device: {interp.diagnosticReport.deviceStatus}
                      </span>
                    </div>
                    {interp.diagnosticReport.hasFailure && (
                      <>
                        <div className="p-2.5 rounded-lg bg-[#2B1616] border border-[#5C2929] text-[#F28B8B]">
                          {interp.diagnosticReport.error}
                        </div>
                        <div className="space-y-1">
                          <span className="text-[10px] font-mono uppercase text-[#A49B97] block">Suggested Fixes</span>
                          {interp.diagnosticReport.suggestedFixes.map((fix, idx) => (
                            <div key={idx} className="text-[#F5F0ED]">• {fix}</div>
                          ))}
                        </div>
                        {interp.diagnosticReport.executionId && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => void retryExecution(interp.diagnosticReport!.executionId!)}
                            icon={<RotateCcw className="w-3 h-3 text-[#EAB7A4]" />}
                            iconPosition="left"
                          >
                            Retry Failed Execution
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Manage Confirmation Card */}
                {interp?.intent === 'manage' && (
                  <div className="mt-3 p-3.5 rounded-xl bg-[#191716] border border-[#3A3330] space-y-3 text-xs">
                    <div className="font-semibold text-[#EAB7A4] flex items-center gap-1.5">
                      {interp.manageAction === 'delete' ? <Trash2 className="w-3.5 h-3.5 text-[#E06D6D]" /> : <Play className="w-3.5 h-3.5" />}
                      <span className="capitalize">{interp.manageAction} Automation: {interp.targetAutomationName}</span>
                    </div>
                    {msg.manageCompleted ? (
                      <div className="flex items-center gap-2 text-[#5BA878] bg-[#142318] border border-[#24422B] px-3 py-2 rounded-lg">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{msg.manageCompleted}</span>
                      </div>
                    ) : (
                      <>
                        {interp.requiresConfirmation && (
                          <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#221B14] border border-[#523C24] text-[#F2B66D] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(approvals[msg.id])}
                              onChange={(e) => setApprovals((prev) => ({ ...prev, [msg.id]: e.target.checked }))}
                              className="accent-[#EAB7A4]"
                            />
                            <span>I confirm "{interp.manageAction}" on "{interp.targetAutomationName}".</span>
                          </label>
                        )}
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={applyingId === msg.id}
                          onClick={() => void handleExecuteManage(msg.id, interp)}
                          className="w-full justify-center shadow-peach-glow-subtle font-semibold"
                        >
                          {applyingId === msg.id ? 'Executing...' : `Confirm & ${interp.manageAction}`}
                        </Button>
                      </>
                    )}
                  </div>
                )}

                {/* Direct Command Execution Card */}
                {interp?.intent === 'execute_now' && msg.directExecution && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="mt-3 bg-[#191716] border border-[#3A3330] rounded-xl p-4 space-y-3 shadow-modal text-[#F5F0ED]"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-[#2B2523] pb-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-[#EAB7A4] block">
                          Direct Command · {interp.provider}
                        </span>
                        <span className="font-semibold text-sm text-[#F5F0ED] tracking-tight block">
                          {msg.directExecution.commandName}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border shrink-0 ${
                          msg.directExecution.status === 'success'
                            ? 'bg-[#142318] border-[#24422B] text-[#5BA878]'
                            : msg.directExecution.status === 'failed'
                              ? 'bg-[#2B1616] border-[#5C2929] text-[#F28B8B]'
                              : msg.directExecution.status === 'awaiting_confirmation'
                                ? 'bg-[#221B14] border-[#523C24] text-[#F2B66D]'
                                : 'bg-[#251E1C] border-[#523A33] text-[#EAB7A4]'
                        }`}
                      >
                        {msg.directExecution.status === 'running'
                          ? 'Executing...'
                          : msg.directExecution.status === 'awaiting_confirmation'
                            ? 'Confirmation Required'
                            : msg.directExecution.status === 'success'
                              ? `Executed${typeof msg.directExecution.durationMs === 'number' ? ` · ${msg.directExecution.durationMs}ms` : ''}`
                              : 'Execution Failed'}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {msg.directExecution.actionResults.map((act, idx) => (
                        <div
                          key={idx}
                          className="bg-[#121111] px-3 py-2 rounded-lg border border-[#282220] text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-4 h-4 rounded-full bg-[#221F1E] text-[10px] font-mono text-[#EAB7A4] flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <span className="font-medium text-[#F5F0ED] shrink-0">
                                {mapBackendActionType(act.type)}:
                              </span>
                              <span className="text-[#A49B97] truncate">{act.target}</span>
                            </div>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                act.status === 'success'
                                  ? 'text-[#5BA878]'
                                  : act.status === 'failed'
                                    ? 'text-[#F28B8B]'
                                    : 'text-[#EAB7A4]'
                              }`}
                            >
                              {act.status}
                            </span>
                          </div>
                          {act.result && (
                            <div className="text-[11px] font-mono text-[#5BA878] pl-6 break-all">
                              {act.result}
                            </div>
                          )}
                          {act.error && (
                            <div className="text-[11px] font-mono text-[#F28B8B] pl-6 break-all">
                              {act.error}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {msg.directExecution.status === 'failed' && msg.directExecution.error && (
                      <div className="p-2.5 rounded-lg bg-[#2B1616] border border-[#5C2929] text-xs text-[#F28B8B]">
                        {msg.directExecution.error}
                      </div>
                    )}

                    {msg.directExecution.status === 'awaiting_confirmation' && (
                      <div className="space-y-2.5">
                        <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#221B14] border border-[#523C24] text-xs text-[#F2B66D] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(approvals[msg.id])}
                            onChange={(e) => setApprovals((prev) => ({ ...prev, [msg.id]: e.target.checked }))}
                            className="mt-0.5 accent-[#EAB7A4]"
                          />
                          <span>
                            <ShieldAlert className="w-3.5 h-3.5 inline mr-1" />
                            I confirm executing this sensitive direct action ({(interp.sensitiveActions || []).map((s) => `${s.type}: ${s.target}`).join(', ')}).
                          </span>
                        </label>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={!approvals[msg.id]}
                          onClick={() => void runDirectCommand(msg.id, interp, Boolean(approvals[msg.id]))}
                          icon={<Play className="w-3.5 h-3.5 stroke-[2.5]" />}
                          iconPosition="left"
                          className="w-full justify-center shadow-peach-glow-subtle font-semibold"
                        >
                          Confirm & Execute Now
                        </Button>
                      </div>
                    )}
                  </motion.div>
                )}

                {/* Create / Edit Blueprint Card */}
                {interp && (interp.intent === 'create' || interp.intent === 'edit') && wf && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="mt-4 bg-[#191716] border border-[#3A3330] rounded-xl p-4 space-y-4 shadow-modal text-[#F5F0ED]"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-[#2B2523] pb-2.5">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-[#EAB7A4] block">
                          {interp.intent === 'edit' ? 'Proposed Modification' : 'New Automation Blueprint'} · {interp.provider}
                        </span>
                        <span className="font-semibold text-sm text-[#F5F0ED] tracking-tight block">
                          {wf.name}
                        </span>
                        <span className="text-[11px] text-[#A49B97]">{wf.description}</span>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#121111] border border-[#302A28] text-[#EAB7A4] shrink-0">
                        {wf.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>

                    {interp.changes && interp.changes.length > 0 && (
                      <div className="bg-[#141A15] border border-[#24422B] p-3 rounded-lg space-y-1 text-xs">
                        <span className="text-[10px] font-mono uppercase text-[#5BA878] block">Changes</span>
                        {interp.changes.map((c, idx) => (
                          <div key={idx} className="text-[#F5F0ED]">• {c}</div>
                        ))}
                      </div>
                    )}

                    <div className="bg-[#121111] p-3 rounded-lg border border-[#2B2523] space-y-1">
                      <span className="text-[10px] font-mono uppercase text-[#A49B97] block">
                        Trigger Criterion
                      </span>
                      <div className="font-semibold text-xs text-[#EAB7A4] flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5" />
                        <span>
                          {mapBackendTriggerToCategory(wf.trigger.type)}:{' '}
                          {computeTriggerDetail(wf.trigger.type, wf.trigger.configuration)}
                        </span>
                      </div>
                      {wf.conditions && wf.conditions.length > 0 && (
                        <div className="text-[11px] font-mono text-[#A49B97] pt-1">
                          Conditions ({wf.conditionLogic || 'AND'}):{' '}
                          {wf.conditions.map((c) => `${c.field} ${c.operator} ${c.value}`).join(', ')}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <span className="text-[10px] font-mono uppercase text-[#A49B97] block">
                        Actions Sequence ({wf.actions.length} step(s))
                      </span>
                      <div className="space-y-1.5">
                        {wf.actions.map((act, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 text-xs bg-[#141211] px-3 py-2 rounded-lg border border-[#282220]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-4 h-4 rounded-full bg-[#221F1E] text-[10px] font-mono text-[#EAB7A4] flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <span className="font-medium text-[#F5F0ED] shrink-0">
                                {mapBackendActionType(act.type)}:
                              </span>
                              <span className="text-[#A49B97] truncate">{act.target}</span>
                            </div>
                            {act.requiresConsent && (
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#2C2012] border border-[#5C411E] text-[#F2B66D] shrink-0">
                                Consent Required
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {interp.contextWarnings && interp.contextWarnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-[#221B14] border border-[#523C24] text-[11px] text-[#F2B66D]">
                        {interp.contextWarnings.join(' ')}
                      </div>
                    )}

                    {interp.validationErrors && interp.validationErrors.length > 0 && (
                      <div className="p-3 rounded-lg bg-[#2B1616] border border-[#5C2929] text-xs text-[#F28B8B]">
                        {interp.validationErrors.join(' ')}
                      </div>
                    )}

                    {interp.requiresApproval && !msg.applied && (
                      <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#221B14] border border-[#523C24] text-xs text-[#F2B66D] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(approvals[msg.id])}
                          onChange={(e) => setApprovals((prev) => ({ ...prev, [msg.id]: e.target.checked }))}
                          className="mt-0.5 accent-[#EAB7A4]"
                        />
                        <span>
                          <ShieldAlert className="w-3.5 h-3.5 inline mr-1" />
                          I approve executing sensitive actions ({(interp.sensitiveActions || []).map((s) => `${s.type}: ${s.target}`).join(', ')}).
                        </span>
                      </label>
                    )}

                    {msg.applied ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5BA878] bg-[#142318] border border-[#24422B] px-3 py-2 rounded-lg">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            Saved to MongoDB{savedExecStatus ? ` · Execution: ${savedExecStatus}` : '.'}
                          </span>
                        </div>
                        {savedId && (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={isRunningSaved}
                            onClick={() => void runAutomation(savedId)}
                            icon={<Play className="w-3 h-3 text-[#EAB7A4]" />}
                            iconPosition="left"
                          >
                            {isRunningSaved ? 'Running...' : 'Run Now'}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="pt-1 flex flex-col sm:flex-row items-center gap-2.5">
                        {interp.intent === 'create' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleCustomizeInBuilder(interp)}
                            icon={<Edit3 className="w-3.5 h-3.5" />}
                            iconPosition="left"
                            className="w-full sm:w-1/2 justify-center"
                          >
                            Customize in Builder
                          </Button>
                        )}
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={applyingId === msg.id || (interp.validationErrors?.length ?? 0) > 0}
                          onClick={() => void handleApplyProposal(msg.id, interp)}
                          icon={<CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />}
                          iconPosition="left"
                          className={`${interp.intent === 'create' ? 'w-full sm:w-1/2' : 'w-full'} justify-center shadow-peach-glow-subtle font-semibold`}
                        >
                          {applyingId === msg.id
                            ? 'Applying...'
                            : interp.intent === 'edit'
                              ? 'Apply Update'
                              : 'Approve & Save'}
                        </Button>
                      </div>
                    )}
                  </motion.div>
                )}
              </div>
            </div>
          );
        })}

        {isTyping && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] text-[#EAB7A4] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-[#121111] border border-[#302A28] px-4 py-3 rounded-2xl flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 bg-[#EAB7A4] rounded-full animate-bounce" />
              <span className="w-1.5 h-1.5 bg-[#EAB7A4] rounded-full animate-bounce [animation-delay:0.2s]" />
              <span className="w-1.5 h-1.5 bg-[#EAB7A4] rounded-full animate-bounce [animation-delay:0.4s]" />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0 bg-[#191716] border border-[#302A28] rounded-2xl p-2 focus-within:ring-1 focus-within:ring-[#EAB7A4] focus-within:border-[#EAB7A4] transition-all shadow-card">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              void handleSend();
            }
          }}
          placeholder={
            activeProposal
              ? 'Follow up: "also open Postman", "only on weekdays", "C:\\Projects\\app", or "remove last step"...'
              : 'Describe an automation, or ask to list / explain / pause / diagnose your workflows...'
          }
          className="flex-1 bg-transparent px-3 py-2 text-xs sm:text-sm text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none"
        />

        <Button
          variant="primary"
          size="md"
          disabled={!input.trim() || isTyping}
          onClick={() => void handleSend()}
          icon={<Send className="w-4 h-4" />}
          iconPosition="right"
          className="shadow-peach-glow-subtle font-semibold px-4"
        >
          Send
        </Button>
      </div>
    </div>
  );
};

export default AssistantPage;
