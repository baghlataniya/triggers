import React, { useCallback, useEffect, useState } from 'react';
import {
  MonitorSmartphone,
  Plus,
  Trash2,
  Battery,
  Wifi,
  Activity,
  Terminal,
  Copy,
  Check,
  Save,
  Pencil,
  RotateCw,
  ShieldOff,
  X,
  Link2,
  Pause,
  Play,
  FolderOpen,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  Server,
  Clock
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useAutomations } from '../context/AutomationContext';
import { api, formatRelativeTime, getApiBaseUrl } from '../lib/api';
import { getRealtimeSocket } from '../lib/realtime';
import {
  getLocalAgentStatus,
  isElectronDesktop,
  openDesktopLogsFolder,
  pairLocalAgent,
  pairLocalAgentWithCode,
  toggleLocalAgentPause
} from '../lib/desktopBridge';
import { LocalAgentStatus } from '../types';

const DEFAULT_APP_KEYS = ['VS Code', 'IntelliJ IDEA', 'Chrome', 'Postman', 'Docker Desktop', 'Slack', 'Zoom'];

export const DevicesPage: React.FC = () => {
  const { devices, activities, refreshDevices, showToast } = useAutomations();
  const [newDeviceName, setNewDeviceName] = useState('My Windows Workstation');
  const [newDeviceId, setNewDeviceId] = useState(`win-${Math.random().toString(36).slice(2, 8)}`);
  const [issuedToken, setIssuedToken] = useState<{ deviceId: string; agentToken: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [pathDrafts, setPathDrafts] = useState<Record<string, string>>({});
  const [savingPaths, setSavingPaths] = useState(false);
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [localAgent, setLocalAgent] = useState<LocalAgentStatus | null>(null);
  const [isOneClickPairing, setIsOneClickPairing] = useState(false);
  const [pairingLabel, setPairingLabel] = useState('Second Windows Laptop');
  const [generatedCode, setGeneratedCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [codeRemainingSec, setCodeRemainingSec] = useState(0);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [claimCodeInput, setClaimCodeInput] = useState('');
  const [claimingCode, setClaimingCode] = useState(false);
  const [diagnostics, setDiagnostics] = useState<{
    checkedAt: string;
    apiReachable: boolean;
    apiLatencyMs: number | null;
    database: string;
    wsConnected: boolean;
    aiMode: string;
  }>({
    checkedAt: '',
    apiReachable: false,
    apiLatencyMs: null,
    database: 'checking',
    wsConnected: false,
    aiMode: 'checking'
  });
  const [checkingDiagnostics, setCheckingDiagnostics] = useState(false);

  const probeLocalAgent = useCallback(async () => {
    const status = await getLocalAgentStatus();
    setLocalAgent(status);
  }, []);

  const runDiagnosticsProbe = useCallback(async () => {
    setCheckingDiagnostics(true);
    const t0 = performance.now();
    try {
      const [healthRes, integrationRes] = await Promise.allSettled([
        api.getHealth(),
        api.getIntegrationStatus()
      ]);
      const latency = Math.round(performance.now() - t0);
      const sock = getRealtimeSocket();
      setDiagnostics({
        checkedAt: new Date().toLocaleTimeString(),
        apiReachable: healthRes.status === 'fulfilled',
        apiLatencyMs: healthRes.status === 'fulfilled' ? latency : null,
        database: healthRes.status === 'fulfilled' ? healthRes.value.database : 'unreachable',
        wsConnected: Boolean(sock?.connected),
        aiMode: integrationRes.status === 'fulfilled'
          ? integrationRes.value.ai?.activeMode || 'unknown'
          : 'unknown'
      });
    } finally {
      setCheckingDiagnostics(false);
    }
  }, []);

  useEffect(() => {
    void probeLocalAgent();
    void runDiagnosticsProbe();
    const timer = setInterval(() => {
      void probeLocalAgent();
    }, 5000);
    return () => clearInterval(timer);
  }, [probeLocalAgent, runDiagnosticsProbe]);

  useEffect(() => {
    if (!generatedCode) {
      setCodeRemainingSec(0);
      return;
    }
    const updateCountdown = () => {
      const secs = Math.max(0, Math.floor((new Date(generatedCode.expiresAt).getTime() - Date.now()) / 1000));
      setCodeRemainingSec(secs);
      if (secs === 0) setGeneratedCode(null);
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, [generatedCode]);

  const handleGeneratePairingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingCode(true);
    try {
      const res = await api.createPairingCode(pairingLabel.trim() || undefined);
      setGeneratedCode({ code: res.code, expiresAt: res.expiresAt });
      showToast('6-digit single-use pairing code generated (valid for 5 minutes).', 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not generate pairing code.', 'error');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleClaimPairingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = claimCodeInput.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(clean)) {
      showToast('Enter a valid 6-digit pairing code.', 'warning');
      return;
    }
    setClaimingCode(true);
    try {
      const res = await pairLocalAgentWithCode({
        code: clean,
        apiUrl: getApiBaseUrl(),
        deviceName: localAgent?.deviceName
      });
      if (!res.success) {
        throw new Error(res.error || 'Could not pair using this code.');
      }
      setClaimCodeInput('');
      await Promise.all([refreshDevices(), probeLocalAgent()]);
      showToast(`Paired "${res.data?.deviceName || 'This PC'}" securely via 6-digit code.`, 'success');
    } catch (err: any) {
      showToast(err.message || '6-digit code pairing failed.', 'error');
    } finally {
      setClaimingCode(false);
    }
  };

  const handleOneClickPair = async () => {
    if (!localAgent) return;
    setIsOneClickPairing(true);
    try {
      const reg = await api.registerDevice({
        deviceId: localAgent.deviceId,
        name: localAgent.deviceName || 'Windows Workstation',
        platform: localAgent.platform || 'win32',
        appPaths: localAgent.discoveredApps || {}
      });
      const paired = await pairLocalAgent({
        deviceId: reg.device.deviceId,
        deviceName: reg.device.name,
        agentToken: reg.agentToken,
        apiUrl: getApiBaseUrl()
      });
      if (!paired.success) {
        throw new Error(paired.error || 'Could not deliver pairing credentials to the local Desktop Agent.');
      }
      setIssuedToken(null);
      await Promise.all([refreshDevices(), probeLocalAgent()]);
      showToast(`Paired "${reg.device.name}" securely. Credentials stored in protected local configuration.`, 'success');
    } catch (err: any) {
      showToast(err.message || '1-click desktop pairing failed.', 'error');
    } finally {
      setIsOneClickPairing(false);
    }
  };

  const handleToggleLocalMonitorPause = async () => {
    if (!localAgent) return;
    const res = await toggleLocalAgentPause(!localAgent.monitorPaused);
    if (res.success) {
      await probeLocalAgent();
      showToast(res.data?.monitorPaused ? 'Paused local OS monitoring.' : 'Resumed local OS monitoring.', 'info');
    } else {
      showToast(res.error || 'Could not toggle desktop monitoring.', 'error');
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeviceId.trim() || !newDeviceName.trim()) return;
    try {
      const res = await api.registerDevice({
        deviceId: newDeviceId.trim(),
        name: newDeviceName.trim(),
        platform: 'win32'
      });
      setIssuedToken({ deviceId: res.device.deviceId, agentToken: res.agentToken });
      setNewDeviceId(`win-${Math.random().toString(36).slice(2, 8)}`);
      await refreshDevices();
      showToast(`Registered device "${res.device.name}". Copy the pairing token below.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Device registration failed.', 'error');
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    try {
      await api.deleteDevice(deviceId);
      await refreshDevices();
      showToast(`Removed device ${deviceId}.`, 'info');
    } catch (err: any) {
      showToast(err.message || 'Could not remove device.', 'error');
    }
  };

  const handleSaveRename = async (e: React.FormEvent, deviceId: string) => {
    e.preventDefault();
    if (!renameDraft.trim()) return;
    setBusyDeviceId(deviceId);
    try {
      const updated = await api.updateDevice(deviceId, { name: renameDraft.trim() });
      await refreshDevices();
      setRenamingDeviceId(null);
      showToast(`Renamed device to "${updated.name}".`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not rename device.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRotateToken = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    try {
      const res = await api.rotateDeviceToken(deviceId);
      if (localAgent && localAgent.deviceId === deviceId) {
        const pushRes = await pairLocalAgent({
          deviceId: res.device.deviceId,
          deviceName: res.device.name,
          agentToken: res.agentToken,
          apiUrl: getApiBaseUrl()
        });
        if (pushRes.success) {
          setIssuedToken(null);
          await Promise.all([refreshDevices(), probeLocalAgent()]);
          showToast(`Rotated token and reconnected "${res.device.name}" automatically.`, 'success');
          return;
        }
      }
      setIssuedToken({ deviceId: res.device.deviceId, agentToken: res.agentToken });
      await refreshDevices();
      showToast(`Issued fresh pairing token for "${res.device.name}". Reconnect agent with the new token.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not rotate device token.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string, deviceName: string) => {
    if (!window.confirm(`Revoke access for "${deviceName}" (${deviceId})? Active agent sockets will be disconnected.`)) {
      return;
    }
    setBusyDeviceId(deviceId);
    try {
      await api.revokeDevice(deviceId);
      await refreshDevices();
      showToast(`Revoked device "${deviceName}". Use Reconnect / Rotate Token to re-authorize it.`, 'warning');
    } catch (err: any) {
      showToast(err.message || 'Could not revoke device.', 'error');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const openPathEditor = (deviceId: string, existing: Record<string, string> = {}) => {
    const merged: Record<string, string> = {};
    for (const app of DEFAULT_APP_KEYS) {
      merged[app] = existing[app] || '';
    }
    for (const [k, v] of Object.entries(existing)) {
      merged[k] = v;
    }
    setPathDrafts(merged);
    setEditingDeviceId(deviceId);
  };

  const handleSavePaths = async (deviceId: string) => {
    setSavingPaths(true);
    try {
      const cleanPaths: Record<string, string> = {};
      for (const [k, v] of Object.entries(pathDrafts)) {
        if (v.trim()) cleanPaths[k] = v.trim();
      }
      await api.updateDevice(deviceId, { appPaths: cleanPaths });
      await refreshDevices();
      setEditingDeviceId(null);
      showToast('Device application paths saved.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not save application paths.', 'error');
    } finally {
      setSavingPaths(false);
    }
  };

  const copyCommand = () => {
    if (!issuedToken) return;
    const cmd = `$env:TRIGGERX_API_URL="${getApiBaseUrl()}"\n$env:TRIGGERX_DEVICE_ID="${issuedToken.deviceId}"\n$env:TRIGGERX_AGENT_TOKEN="${issuedToken.agentToken}"\nnpm run agent:start`;
    void navigator.clipboard.writeText(cmd);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const localRegisteredDevice = localAgent
    ? devices.find((d) => d.deviceId === localAgent.deviceId)
    : undefined;

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#302A28]">
        <div>
          <h2 className="font-editorial-heading text-2xl sm:text-3xl font-bold text-[#F5F0ED] tracking-tight">
            Devices & Connected Apps
          </h2>
          <p className="text-xs text-[#A49B97] mt-1">
            Cross-device synchronization, live Desktop Agent telemetry, and machine-local application paths
          </p>
        </div>
      </div>

      {/* Deployment & Connectivity Diagnostics Panel (Real Live Checks) */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-5 shadow-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-[#EAB7A4]" />
            <h3 className="text-sm font-semibold text-[#F5F0ED]">System & Cloud Readiness Diagnostics</h3>
            {diagnostics.checkedAt && (
              <span className="text-[11px] font-mono text-[#6A625E]">Checked {diagnostics.checkedAt}</span>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={checkingDiagnostics}
            onClick={() => void runDiagnosticsProbe()}
            icon={<RefreshCw className={`w-3 h-3 ${checkingDiagnostics ? 'animate-spin' : ''}`} />}
          >
            {checkingDiagnostics ? 'Checking...' : 'Re-check'}
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs font-mono">
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">Backend API</span>
            <span className={`mt-0.5 block font-semibold ${diagnostics.apiReachable ? 'text-[#5BA878]' : 'text-[#E06D6D]'}`}>
              {diagnostics.apiReachable ? `Online (${diagnostics.apiLatencyMs ?? 0}ms)` : 'Unreachable'}
            </span>
          </div>
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">Database</span>
            <span className={`mt-0.5 block font-semibold ${diagnostics.database === 'connected' ? 'text-[#5BA878]' : 'text-[#D99B43]'}`}>
              {diagnostics.database}
            </span>
          </div>
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">WebSocket</span>
            <span className={`mt-0.5 block font-semibold ${diagnostics.wsConnected ? 'text-[#5BA878]' : 'text-[#D99B43]'}`}>
              {diagnostics.wsConnected ? 'Live Connected' : 'Disconnected'}
            </span>
          </div>
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">AI Provider</span>
            <span className="mt-0.5 block font-semibold text-[#F5F0ED] truncate">
              {diagnostics.aiMode === 'external_llm' ? 'External LLM' : diagnostics.aiMode === 'deterministic_fallback' ? 'Deterministic NLP' : diagnostics.aiMode}
            </span>
          </div>
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">Local Agent IPC</span>
            <span className={`mt-0.5 block font-semibold ${localAgent ? 'text-[#5BA878]' : 'text-[#A49B97]'}`}>
              {localAgent ? (localAgent.paired ? 'Paired' : 'Ready') : 'Not Running'}
            </span>
          </div>
          <div className="bg-[#121111] border border-[#2A2422] rounded-xl p-3">
            <span className="text-[10px] text-[#A49B97] uppercase block">Offline Queue</span>
            <span className="mt-0.5 block font-semibold text-[#F5F0ED]">
              {localAgent ? `${localAgent.offlineQueueLength ?? 0} pending` : 'N/A'}
            </span>
            {localRegisteredDevice?.lastSyncAt && (
              <span className="text-[10px] text-[#6A625E] block truncate">
                Sync: {formatRelativeTime(localRegisteredDevice.lastSyncAt)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Local Desktop Agent 1-Click Pairing Card */}
      <div className="bg-[#191716] border border-[#3D332F] rounded-2xl p-6 shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#251E1C] border border-[#543D36] flex items-center justify-center text-[#EAB7A4] shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#F5F0ED]">This Windows PC — Desktop Agent</h3>
                {localAgent ? (
                  <Badge variant={localAgent.connectedToBackend ? 'active' : 'warning'} size="xs" dot={true}>
                    {localAgent.connectedToBackend ? 'Connected & Synced' : localAgent.paired ? 'Paired (Connecting...)' : 'Ready to Pair'}
                  </Badge>
                ) : (
                  <Badge variant="paused" size="xs" dot={true}>Agent Offline / Not Detected</Badge>
                )}
              </div>
              <p className="text-xs text-[#A49B97] mt-1">
                {localAgent
                  ? `Device "${localAgent.deviceName}" (${localAgent.deviceId}) · ${Object.keys(localAgent.discoveredApps || {}).length} app(s) auto-discovered · Server: ${localAgent.apiUrl}`
                  : 'Launch the TriggerX Desktop app or run "npm run agent:start" to enable 1-click or 6-digit pairing.'}
              </p>
              {localAgent?.stateDir && (
                <p className="text-[11px] font-mono text-[#6A625E] mt-0.5 truncate">
                  Protected State Dir: {localAgent.stateDir}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {localAgent && isElectronDesktop() && (!localAgent.paired || !localAgent.connectedToBackend) && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isOneClickPairing}
                onClick={() => void handleOneClickPair()}
                icon={<Link2 className="w-3.5 h-3.5" />}
                iconPosition="left"
              >
                {isOneClickPairing ? 'Pairing...' : localAgent.paired ? 'Re-Pair This PC' : '1-Click Pair This PC'}
              </Button>
            )}
            {localAgent && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleToggleLocalMonitorPause()}
                icon={localAgent.monitorPaused ? <Play className="w-3.5 h-3.5 text-[#5BA878]" /> : <Pause className="w-3.5 h-3.5 text-[#D99B43]" />}
                iconPosition="left"
              >
                {localAgent.monitorPaused ? 'Resume Monitoring' : 'Pause Monitoring'}
              </Button>
            )}
            {isElectronDesktop() && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openDesktopLogsFolder()}
                icon={<FolderOpen className="w-3.5 h-3.5" />}
                iconPosition="left"
              >
                Open Logs
              </Button>
            )}
          </div>
        </div>

        {isElectronDesktop() && (
          <form onSubmit={(e) => void handleClaimPairingCode(e)} className="pt-3 border-t border-[#282321] flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex-1 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#EAB7A4] shrink-0" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={7}
                value={claimCodeInput}
                onChange={(e) => setClaimCodeInput(e.target.value)}
                placeholder="Or enter 6-digit pairing code from another device (e.g. 482910)"
                className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
              />
            </div>
            <Button type="submit" variant="outline" size="sm" disabled={claimingCode}>
              {claimingCode ? 'Verifying...' : 'Pair with 6-Digit Code'}
            </Button>
          </form>
        )}
      </div>

      {/* 6-Digit Cross-Device Pairing Code Generator */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 shadow-card space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#F5F0ED]">6-Digit Cross-Device Pairing Code</h3>
            <p className="text-xs text-[#A49B97]">
              Pair a second Windows laptop without copying tokens — single-use code expires automatically in 5 minutes
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleGeneratePairingCode(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={pairingLabel}
            onChange={(e) => setPairingLabel(e.target.value)}
            placeholder="Label for new device (e.g. Laptop B)"
            className="sm:col-span-2 px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={generatingCode}
            icon={<KeyRound className="w-3.5 h-3.5" />}
            iconPosition="left"
            className="justify-center font-semibold"
          >
            {generatingCode ? 'Generating...' : 'Generate 6-Digit Code'}
          </Button>
        </form>

        {generatedCode && (
          <div className="p-4 rounded-xl bg-[#121111] border border-[#523A33] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#EAB7A4]">
                Enter this code in TriggerX Desktop on your second laptop
              </div>
              <div className="text-2xl font-mono font-bold tracking-[0.25em] text-[#F5F0ED] mt-1">
                {generatedCode.code.slice(0, 3)} {generatedCode.code.slice(3)}
              </div>
              <div className="text-[11px] font-mono text-[#A49B97] mt-1 flex items-center gap-1.5">
                <Clock className="w-3 h-3 text-[#D99B43]" />
                Expires in {Math.floor(codeRemainingSec / 60)}:{String(codeRemainingSec % 60).padStart(2, '0')} (single-use)
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                void navigator.clipboard.writeText(generatedCode.code);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              icon={copiedCode ? <Check className="w-3 h-3 text-[#5BA878]" /> : <Copy className="w-3 h-3" />}
            >
              {copiedCode ? 'Copied Code' : 'Copy Code'}
            </Button>
          </div>
        )}
      </div>

      {/* Pair Another / CLI Desktop Agent */}
      <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-6 shadow-card space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center text-[#EAB7A4]">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#F5F0ED]">Manual / Headless Device Pairing</h3>
            <p className="text-xs text-[#A49B97]">
              Generate a one-time pairing token when connecting a separate headless machine or CLI agent
            </p>
          </div>
        </div>

        <form onSubmit={handleRegisterDevice} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={newDeviceName}
            onChange={(e) => setNewDeviceName(e.target.value)}
            placeholder="Device name (e.g. Work Laptop)"
            className="px-3.5 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          />
          <input
            type="text"
            value={newDeviceId}
            onChange={(e) => setNewDeviceId(e.target.value)}
            placeholder="Unique Device ID"
            className="px-3.5 py-2 text-xs font-mono rounded-xl border border-[#302A28] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" />}
            iconPosition="left"
            className="justify-center font-semibold"
          >
            Generate Pairing Token
          </Button>
        </form>

        {issuedToken && (
          <div className="p-4 rounded-xl bg-[#121111] border border-[#523A33] space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#EAB7A4]">
                Pairing credentials generated (shown once — keep private)
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={copyCommand}
                icon={copiedToken ? <Check className="w-3 h-3 text-[#5BA878]" /> : <Copy className="w-3 h-3" />}
              >
                {copiedToken ? 'Copied' : 'Copy Launch Env'}
              </Button>
            </div>
            <pre className="p-2.5 rounded-lg bg-[#0A0909] border border-[#2B2523] font-mono text-[11px] text-[#F5F0ED] overflow-x-auto">
{`$env:TRIGGERX_API_URL="${getApiBaseUrl()}"
$env:TRIGGERX_DEVICE_ID="${issuedToken.deviceId}"
$env:TRIGGERX_AGENT_TOKEN="${issuedToken.agentToken}"
npm run agent:start`}
            </pre>
          </div>
        )}
      </div>

      {/* Registered Devices List */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F5F0ED]">
            Registered Devices ({devices.length})
          </h3>
          <span className="text-xs font-mono text-[#A49B97]">
            {devices.filter((d) => d.status === 'online' && !d.revoked).length} online ·{' '}
            {devices.filter((d) => d.status !== 'online' || d.revoked).length} offline
          </span>
        </div>

        {devices.length === 0 ? (
          <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-10 text-center space-y-2">
            <MonitorSmartphone className="w-7 h-7 text-[#6A625E] mx-auto" />
            <p className="text-sm font-medium text-[#F5F0ED]">No desktop devices paired yet</p>
            <p className="text-xs text-[#A49B97]">
              Generate a pairing token above and start the TriggerX Desktop Agent to enable OS-level automation.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {devices.map((dev) => (
              <div
                key={dev.deviceId}
                className="bg-[#191716] border border-[#302A28] rounded-2xl p-5 shadow-card space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#262220] pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#221F1E] border border-[#302A28] flex items-center justify-center text-[#EAB7A4]">
                      <MonitorSmartphone className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {renamingDeviceId === dev.deviceId ? (
                          <form onSubmit={(e) => void handleSaveRename(e, dev.deviceId)} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="px-2 py-0.5 text-xs rounded-lg border border-[#523A33] bg-[#121111] text-[#F5F0ED] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4]"
                              autoFocus
                            />
                            <button
                              type="submit"
                              disabled={busyDeviceId === dev.deviceId}
                              className="p-1 rounded-md bg-[#251E1C] text-[#5BA878] hover:bg-[#302A28]"
                              title="Save name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingDeviceId(null)}
                              className="p-1 rounded-md text-[#A49B97] hover:bg-[#221F1E]"
                              title="Cancel rename"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="text-sm font-semibold text-[#F5F0ED]">{dev.name}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingDeviceId(dev.deviceId);
                                setRenameDraft(dev.name);
                              }}
                              className="p-1 rounded-md text-[#6A625E] hover:text-[#EAB7A4] hover:bg-[#221F1E] transition-colors"
                              title="Rename device"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        {dev.revoked ? (
                          <Badge variant="error" size="xs" dot={true}>
                            revoked
                          </Badge>
                        ) : (
                          <Badge variant={dev.status === 'online' ? 'active' : 'paused'} size="xs" dot={true}>
                            {dev.status}
                          </Badge>
                        )}
                        <span className="text-[10px] font-mono text-[#A49B97] px-2 py-0.5 rounded bg-[#121111] border border-[#2B2523]">
                          {dev.platform}
                        </span>
                        {dev.agentVersion && (
                          <span className="text-[10px] font-mono text-[#A49B97] px-2 py-0.5 rounded bg-[#121111] border border-[#2B2523]">
                            v{dev.agentVersion}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[#6A625E] mt-0.5">
                        ID: {dev.deviceId}
                        {dev.hostname ? ` · Host: ${dev.hostname}` : ''}
                        {' · '}Last seen: {formatRelativeTime(dev.lastSeenAt)}
                        {dev.lastSyncAt ? ` · Synced: ${formatRelativeTime(dev.lastSyncAt)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busyDeviceId === dev.deviceId}
                      onClick={() => void handleRotateToken(dev.deviceId)}
                      icon={<RotateCw className="w-3 h-3" />}
                    >
                      {dev.revoked ? 'Reconnect' : 'Rotate Token'}
                    </Button>
                    {!dev.revoked && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busyDeviceId === dev.deviceId}
                        onClick={() => void handleRevokeDevice(dev.deviceId, dev.name)}
                        icon={<ShieldOff className="w-3 h-3 text-[#D99B43]" />}
                      >
                        Revoke
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        editingDeviceId === dev.deviceId
                          ? setEditingDeviceId(null)
                          : openPathEditor(dev.deviceId, dev.appPaths || {})
                      }
                    >
                      {editingDeviceId === dev.deviceId ? 'Close App Paths' : 'Configure App Paths'}
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDevice(dev.deviceId)}
                      className="p-1.5 rounded-lg text-[#6A625E] hover:text-[#E06D6D] hover:bg-[#2B1616] transition-colors"
                      title="Remove device"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Real OS Telemetry */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
                  <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
                    <span className="text-[10px] text-[#A49B97] flex items-center gap-1 uppercase">
                      <Battery className="w-3 h-3 text-[#EAB7A4]" /> Battery
                    </span>
                    <span className="text-[#F5F0ED] block mt-0.5">
                      {dev.telemetry?.batteryPercent !== null && dev.telemetry?.batteryPercent !== undefined
                        ? `${dev.telemetry.batteryPercent}% (${dev.telemetry.isCharging ? 'AC' : 'Bat'})`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
                    <span className="text-[10px] text-[#A49B97] flex items-center gap-1 uppercase">
                      <Wifi className="w-3 h-3 text-[#5BA878]" /> Network
                    </span>
                    <span className="text-[#F5F0ED] truncate block mt-0.5">
                      {dev.telemetry?.wifiSsid || (dev.telemetry?.networkOnline ? 'Online' : 'Offline')}
                    </span>
                  </div>
                  <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
                    <span className="text-[10px] text-[#A49B97] flex items-center gap-1 uppercase">
                      <Activity className="w-3 h-3 text-[#EAB7A4]" /> Active App
                    </span>
                    <span className="text-[#F5F0ED] truncate block mt-0.5">
                      {dev.telemetry?.activeApp || 'Idle / None'}
                    </span>
                  </div>
                  <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
                    <span className="text-[10px] text-[#A49B97] block uppercase">Docker</span>
                    <span className={`block mt-0.5 ${dev.telemetry?.dockerRunning ? 'text-[#5BA878]' : 'text-[#A49B97]'}`}>
                      {dev.telemetry?.dockerRunning ? 'Running' : 'Stopped'}
                    </span>
                  </div>
                  <div className="bg-[#121111] p-3 rounded-xl border border-[#2A2422]">
                    <span className="text-[10px] text-[#A49B97] block uppercase">PID / RSS</span>
                    <span className="text-[#F5F0ED] block mt-0.5">
                      {dev.telemetry?.pid ? `#${dev.telemetry.pid} · ${dev.telemetry.memoryRssMb ?? 0}MB` : 'Offline'}
                    </span>
                  </div>
                </div>

                {/* Recent Device Activity & Catalog Info */}
                {(() => {
                  const recentForDevice = activities.filter((act) => act.deviceId === dev.deviceId).slice(0, 3);
                  if (recentForDevice.length === 0 && !dev.discoveredAppsCatalog?.length) return null;
                  return (
                    <div className="pt-2 border-t border-[#24201E] space-y-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#A49B97]">
                        <span className="font-semibold text-[#F5F0ED]">
                          Recent Device Activity
                        </span>
                        {dev.discoveredAppsCatalog && dev.discoveredAppsCatalog.length > 0 && (
                          <span className="font-mono text-[#6A625E]">
                            {dev.discoveredAppsCatalog.length} discovered app(s) indexed
                          </span>
                        )}
                      </div>
                      {recentForDevice.length > 0 && (
                        <div className="space-y-1">
                          {recentForDevice.map((act) => (
                            <div
                              key={act.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#121111] border border-[#262220] font-mono"
                            >
                              <span className="truncate text-[#F5F0ED]">
                                <span
                                  className={`inline-block w-1.5 h-1.5 rounded-full mr-2 ${
                                    act.status === 'success'
                                      ? 'bg-[#5BA878]'
                                      : act.status === 'error'
                                        ? 'bg-[#E06D6D]'
                                        : 'bg-[#D99B43]'
                                  }`}
                                />
                                {act.automationName}
                              </span>
                              <span className="text-[#6A625E] shrink-0">{act.timestamp}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Machine-local App Path Configuration */}
                {editingDeviceId === dev.deviceId && (
                  <div className="p-4 rounded-xl bg-[#121111] border border-[#302A28] space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-semibold text-[#F5F0ED]">
                          Machine-Local Application Executable Paths
                        </h4>
                        <p className="text-[11px] text-[#A49B97]">
                          Leave blank to use TriggerX automatic Windows/macOS/Linux path discovery.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="xs"
                        disabled={savingPaths}
                        onClick={() => void handleSavePaths(dev.deviceId)}
                        icon={<Save className="w-3 h-3" />}
                      >
                        {savingPaths ? 'Saving...' : 'Save Paths'}
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {Object.entries(pathDrafts).map(([appName, appPath]) => (
                        <div key={appName} className="space-y-1">
                          <label className="text-[10px] font-mono text-[#A49B97] block">{appName}</label>
                          <input
                            type="text"
                            value={appPath}
                            onChange={(e) => setPathDrafts((prev) => ({ ...prev, [appName]: e.target.value }))}
                            placeholder={`Auto-discover ${appName}`}
                            className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-[#302A28] bg-[#191716] text-[#F5F0ED]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default DevicesPage;
