import { LocalAgentStatus } from '../types';

const LOCAL_AGENT_URL = 'http://127.0.0.1:5055';

export function isElectronDesktop(): boolean {
  return Boolean(typeof window !== 'undefined' && window.triggerxDesktop?.isDesktopApp);
}

export async function getLocalAgentStatus(): Promise<LocalAgentStatus | null> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    try {
      const res = await window.triggerxDesktop.getAgentStatus();
      if (res?.success && res.data) return res.data;
    } catch {
      return null;
    }
    return null;
  }

  try {
    const resp = await fetch(`${LOCAL_AGENT_URL}/status`, {
      signal: AbortSignal.timeout(1500)
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    return json?.success && json.data ? json.data : null;
  } catch {
    return null;
  }
}

export async function pairLocalAgent(payload: {
  deviceId: string;
  deviceName?: string;
  agentToken: string;
  apiUrl: string;
}): Promise<{ success: boolean; error?: string }> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    return window.triggerxDesktop.pairAgent(payload);
  }

  return {
    success: false,
    error: 'Local agent pairing is protected by Electron IPC HMAC signing. Run the TriggerX Desktop app to pair this PC.'
  };
}

export async function pairLocalAgentWithCode(payload: {
  code: string;
  apiUrl?: string;
  deviceName?: string;
}): Promise<{ success: boolean; data?: { paired: boolean; deviceId: string; deviceName: string; apiUrl: string }; error?: string }> {
  if (typeof window !== 'undefined' && window.triggerxDesktop?.pairAgentWithCode) {
    return window.triggerxDesktop.pairAgentWithCode(payload);
  }

  return {
    success: false,
    error: 'Pairing with a 6-digit code requires the TriggerX Desktop Electron app on the target PC.'
  };
}

export async function unpairLocalAgent(): Promise<{ success: boolean; error?: string }> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    return window.triggerxDesktop.unpairAgent();
  }

  return {
    success: false,
    error: 'Unpairing the local agent requires the TriggerX Desktop app.'
  };
}

export async function toggleLocalAgentPause(paused?: boolean): Promise<{ success: boolean; data?: { monitorPaused: boolean }; error?: string }> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    return window.triggerxDesktop.togglePause(paused);
  }

  return {
    success: false,
    error: 'Toggling local monitor pause requires the TriggerX Desktop app.'
  };
}

export async function getDesktopAutoLaunch(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    try {
      const res = await window.triggerxDesktop.getAutoLaunch();
      return Boolean(res?.openAtLogin);
    } catch {
      return false;
    }
  }
  return false;
}

export async function setDesktopAutoLaunch(enable: boolean): Promise<boolean> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    const res = await window.triggerxDesktop.setAutoLaunch(enable);
    return Boolean(res?.openAtLogin);
  }
  return false;
}

export async function openDesktopLogsFolder(): Promise<void> {
  if (typeof window !== 'undefined' && window.triggerxDesktop) {
    await window.triggerxDesktop.openLogsFolder();
  }
}
