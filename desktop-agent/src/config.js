import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

function protectSecretDpapi(secret) {
  if (!secret || process.platform !== 'win32') return null;
  try {
    const b64Plain = Buffer.from(String(secret), 'utf8').toString('base64');
    const script = `
Add-Type -AssemblyName System.Security
$bytes = [Convert]::FromBase64String('${b64Plain}')
$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($enc)
`.trim();
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 6000, windowsHide: true, encoding: 'utf8' }
    ).trim();
    return out ? `dpapi:${out}` : null;
  } catch {
    return null;
  }
}

function unprotectSecretDpapi(value) {
  if (!value || typeof value !== 'string' || !value.startsWith('dpapi:') || process.platform !== 'win32') {
    return '';
  }
  try {
    const payload = value.slice('dpapi:'.length).trim();
    if (!/^[A-Za-z0-9+/=]+$/.test(payload)) return '';
    const script = `
Add-Type -AssemblyName System.Security
$enc = [Convert]::FromBase64String('${payload}')
$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[System.Text.Encoding]::UTF8.GetString($dec)
`.trim();
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    return execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 6000, windowsHide: true, encoding: 'utf8' }
    ).trim();
  } catch {
    return '';
  }
}

export function getStateDir() {
  const custom = process.env.TRIGGERX_STATE_DIR;
  if (custom) {
    const dir = path.resolve(custom);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  const legacyDir = path.join(os.homedir(), '.triggerx');
  if (process.platform === 'win32') {
    const appDataDir = path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'TriggerX'
    );
    const dir = fs.existsSync(path.join(legacyDir, 'agent-config.json')) && !fs.existsSync(path.join(appDataDir, 'agent-config.json'))
      ? legacyDir
      : appDataDir;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  fs.mkdirSync(legacyDir, { recursive: true });
  return legacyDir;
}

export function getLogsDir() {
  const dir = path.join(getStateDir(), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getLockFilePath() {
  return path.join(getStateDir(), 'agent.lock');
}

export function getConfigPath() {
  return path.join(getStateDir(), 'agent-config.json');
}

export function getRulesCachePath() {
  return path.join(getStateDir(), 'rules-cache.json');
}

export function getOfflineQueuePath() {
  return path.join(getStateDir(), 'offline-queue.json');
}

export function getIpcSecretPath() {
  return path.join(getStateDir(), 'ipc.secret');
}

export function loadOrCreateIpcSecret() {
  if (process.env.TRIGGERX_IPC_SECRET && process.env.TRIGGERX_IPC_SECRET.trim().length >= 16) {
    return process.env.TRIGGERX_IPC_SECRET.trim();
  }
  const secretPath = getIpcSecretPath();
  if (fs.existsSync(secretPath)) {
    try {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    } catch {
      // Fall through and regenerate secret
    }
  }
  const secret = randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, secret, { encoding: 'utf8', mode: 0o600 });
  return secret;
}

export function loadAgentConfig() {
  const configPath = getConfigPath();
  let stored = {};
  if (fs.existsSync(configPath)) {
    try {
      stored = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      stored = {};
    }
  }

  const storedToken = stored.agentTokenEncrypted
    ? unprotectSecretDpapi(stored.agentTokenEncrypted)
    : (stored.agentToken || '');

  const config = {
    deviceId: process.env.TRIGGERX_DEVICE_ID || stored.deviceId || `win-${os.hostname().toLowerCase()}-${randomUUID().slice(0, 8)}`,
    deviceName: process.env.TRIGGERX_DEVICE_NAME || stored.deviceName || `${os.hostname()} (${os.platform()})`,
    apiUrl: (process.env.TRIGGERX_API_URL || stored.apiUrl || 'http://127.0.0.1:5001/api').replace(/\/$/, ''),
    agentToken: process.env.TRIGGERX_AGENT_TOKEN || storedToken || '',
    appPaths: stored.appPaths || {},
    localPort: Number(process.env.TRIGGERX_AGENT_PORT || stored.localPort || 5055),
    monitorPaused: Boolean(stored.monitorPaused)
  };

  if (!stored.deviceId || (stored.agentToken && process.platform === 'win32' && !stored.agentTokenEncrypted)) {
    saveAgentConfig(config);
  }
  return config;
}

export function saveAgentConfig(config) {
  const configPath = getConfigPath();
  const toPersist = {
    deviceId: config.deviceId,
    deviceName: config.deviceName,
    apiUrl: config.apiUrl,
    appPaths: config.appPaths || {},
    localPort: config.localPort || 5055,
    monitorPaused: Boolean(config.monitorPaused)
  };

  if (config.agentToken) {
    const protectedToken = protectSecretDpapi(config.agentToken);
    if (protectedToken) {
      toPersist.agentTokenEncrypted = protectedToken;
    } else {
      toPersist.agentToken = config.agentToken;
    }
  }

  fs.writeFileSync(configPath, JSON.stringify(toPersist, null, 2), { encoding: 'utf8', mode: 0o600 });
}
