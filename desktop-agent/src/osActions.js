import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { KNOWN_APPS, resolveApplicationExecutable } from './appRegistry.js';

const execFileAsync = promisify(execFile);

const PROTECTED_PROCESSES = new Set([
  'system',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'winlogon',
  'dwm',
  'explorer',
  'svchost',
  'taskmgr'
]);

const ALLOWED_SHELL_PREFIXES = [
  'docker ps',
  'docker start ',
  'docker stop ',
  'docker compose up',
  'docker compose down',
  'docker-compose up',
  'docker-compose down',
  'git status',
  'npm run ',
  'mvn ',
  'gradle ',
  'code ',
  'echo '
];

const BLOCKED_SHELL_PATTERNS = [
  /[;&|`$<>]/,
  /\b(rm\s+-rf|del\s+\/f|format\s+|mkfs|shutdown|restart-computer|stop-computer|reg\s+delete|netsh\s+advfirewall|powershell\s+-enc|invoke-expression|iex\b)/i
];

let focusModeActive = false;

export function getFocusModeState() {
  return focusModeActive;
}

function checkAborted(signal) {
  if (signal?.aborted) {
    throw new Error('Action cancelled.');
  }
}

export async function showNativeNotification({ title, message }, signal) {
  checkAborted(signal);
  if (process.platform === 'win32') {
    const safeTitle = String(title || 'TriggerX').replace(/'/g, "''").slice(0, 120);
    const safeMsg = String(message || '').replace(/'/g, "''").slice(0, 400);
    const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = [System.Drawing.SystemIcons]::Information
$notify.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
$notify.BalloonTipTitle = '${safeTitle}'
$notify.BalloonTipText = '${safeMsg}'
$notify.Visible = $true
$notify.ShowBalloonTip(4000)
Start-Sleep -Milliseconds 1200
$notify.Dispose()
`.trim();
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      timeout: 8000,
      windowsHide: true,
      signal
    });
    return 'Windows native desktop notification displayed.';
  }

  return `Desktop notification logged: ${title}`;
}

async function openUrlAction(target, signal, configuration = {}) {
  checkAborted(signal);
  const rawInput = String(target || configuration?.url || '').trim();
  if (!rawInput || /[\r\n\0]/.test(rawInput)) {
    throw new Error('A valid HTTP or HTTPS URL is required.');
  }
  const url = new URL(rawInput);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only http:// and https:// URLs can be opened.');
  }
  const host = url.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === '100.100.100.200') {
    throw new Error('Blocked metadata service URL.');
  }
  const safeUrl = url.toString();

  if (process.platform === 'win32') {
    const scheme = url.protocol.replace(':', '');
    const b64Url = Buffer.from(safeUrl, 'utf8').toString('base64');
    const script = `
$ErrorActionPreference = 'Stop'
try {
  $raw = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Url}'))
  $uri = $null
  if (-not [Uri]::TryCreate($raw, [System.UriKind]::Absolute, [ref]$uri) -or ($uri.Scheme -ne 'http' -and $uri.Scheme -ne 'https')) {
    throw "Invalid HTTP/HTTPS URL: $raw"
  }
  $progId = $null
  $handlerProc = $null
  try {
    $uc = Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${scheme}\\UserChoice" -ErrorAction SilentlyContinue
    if ($uc -and $uc.ProgId) {
      $progId = [string]$uc.ProgId
      $cmdKey = Get-ItemProperty -Path "Registry::HKEY_CLASSES_ROOT\\$progId\\shell\\open\\command" -ErrorAction SilentlyContinue
      if ($cmdKey -and $cmdKey.'(default)') {
        $cmdRaw = [string]$cmdKey.'(default)'
        if ($cmdRaw -match '^"([^"]+)"' -or $cmdRaw -match '^([^\\s]+)') {
          $handlerProc = [System.IO.Path]::GetFileNameWithoutExtension($Matches[1])
        }
      }
    }
  } catch {}

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $uri.AbsoluteUri
  $psi.UseShellExecute = $true
  $psi.Verb = 'open'
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Normal
  $psi.ErrorDialog = $false
  $proc = [System.Diagnostics.Process]::Start($psi)

  $names = @('chrome','msedge','firefox','brave','opera','vivaldi','iexplore')
  if ($handlerProc -and ($names -notcontains $handlerProc)) { $names += $handlerProc }

  if ($null -ne $proc) {
    $procName = $proc.ProcessName
    $procId = $proc.Id
    try { $null = $proc.WaitForInputIdle(1500) } catch {}
    if ($proc.HasExited) {
      $code = $proc.ExitCode
      $liveSame = Get-Process -Name $procName -ErrorAction SilentlyContinue
      # Chromium browsers return exit code 21 (PROCESS_NOTIFIED) when handing off URL to an existing browser session
      $isChromiumHandoff = ($code -eq 21) -and ($null -ne $liveSame)
      if ($code -ne 0 -and -not $isChromiumHandoff) {
        throw "Browser launch ($procName) exited with code $code."
      }
      if (-not $liveSame) {
        Start-Sleep -Milliseconds 250
        $liveAny = Get-Process -Name $names -ErrorAction SilentlyContinue
        if (-not $liveAny) {
          throw "Browser launcher ($procName) exited (code=$code) and no browser process remained active."
        }
      }
      Write-Output "handoff=$procName;code=$code;progId=$progId"
    } else {
      Write-Output "pid=$procId;name=$procName;progId=$progId"
    }
  } else {
    Start-Sleep -Milliseconds 350
    $browsers = Get-Process -Name $names -ErrorAction SilentlyContinue
    if (-not $browsers) {
      throw "Shell open returned no browser process and no active browser window was detected (ProgId=$progId)."
    }
    Write-Output "delegated=$($browsers[0].ProcessName);count=$($browsers.Count);progId=$progId"
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
  exit 1
}
`.trim();
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    let stdout = '';
    try {
      const execRes = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        {
          timeout: 12000,
          windowsHide: true,
          signal
        }
      );
      stdout = execRes.stdout;
    } catch (err) {
      const stderrText = String(err?.stderr || '').trim();
      throw new Error(stderrText || err.message || `Failed to launch URL ${safeUrl}`);
    }
    const launchMeta = String(stdout || '').trim();
    if (!launchMeta) {
      throw new Error('Windows browser launch did not return launch confirmation.');
    }
    return `Opened URL in default browser: ${safeUrl} (${launchMeta})`;
  } else if (process.platform === 'darwin') {
    await execFileAsync('open', [safeUrl], { timeout: 8000, signal });
  } else {
    await execFileAsync('xdg-open', [safeUrl], { timeout: 8000, signal });
  }
  return `Opened URL in default browser: ${safeUrl}`;
}

function spawnAndVerifyLaunch(binary, args = [], label = binary, knownHandoffNames = []) {
  return new Promise((resolve, reject) => {
    const ext = path.extname(String(binary || '')).toLowerCase();
    const isWindowsScript = process.platform === 'win32' && (ext === '.cmd' || ext === '.bat');
    const spawnCmd = isWindowsScript ? (process.env.ComSpec || 'cmd.exe') : binary;
    const spawnArgs = isWindowsScript ? ['/d', '/c', binary, ...args] : args;

    let settled = false;
    let exited = false;
    let exitCode = null;
    let child;

    try {
      child = spawn(spawnCmd, spawnArgs, {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: isWindowsScript
      });
    } catch (err) {
      reject(new Error(`Failed to launch "${label}": ${err.message}`));
      return;
    }

    const cleanupTimer = (timer) => {
      if (timer) clearTimeout(timer);
    };

    let verifyTimer = null;

    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanupTimer(verifyTimer);
      reject(new Error(`Failed to launch "${label}": ${err.message}`));
    });

    child.once('exit', (code) => {
      exited = true;
      exitCode = code;
      if (!settled && code !== 0 && code !== null) {
        // Code 21 is Chromium/Electron single-instance handoff to an existing running window
        if (code === 21 && knownHandoffNames.length > 0) {
          settled = true;
          cleanupTimer(verifyTimer);
          resolve({ pid: child.pid || 0, handedOff: true });
          return;
        }
        settled = true;
        cleanupTimer(verifyTimer);
        reject(new Error(`"${label}" exited immediately with status code ${code}.`));
      }
    });

    child.once('spawn', () => {
      verifyTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          child.unref();
        } catch {
          // ignore unref error if already exited cleanly
        }
        if (exited && exitCode !== 0 && exitCode !== null) {
          reject(new Error(`"${label}" exited immediately with status code ${exitCode}.`));
          return;
        }
        resolve({ pid: child.pid || 0, handedOff: exited });
      }, 220);
    });
  });
}

async function openAppAction(target, configuration = {}, appPaths = {}, signal) {
  checkAborted(signal);
  const resolved = resolveApplicationExecutable(target, appPaths);
  if (!resolved) {
    throw new Error(`Application "${target}" was not found on this machine. Configure its executable path in Devices & Connected Apps.`);
  }

  const args = [];
  if (configuration.projectPath && fs.existsSync(String(configuration.projectPath))) {
    args.push(String(configuration.projectPath));
  } else if (Array.isArray(configuration.args)) {
    args.push(...configuration.args.map(String));
  }

  const launchInfo = await spawnAndVerifyLaunch(
    resolved.executable,
    args,
    target,
    [path.basename(resolved.executable, path.extname(resolved.executable))]
  );

  const meta = launchInfo.handedOff ? 'handoff' : `pid=${launchInfo.pid}`;
  return `Launched "${target}" (${resolved.executable}, source=${resolved.source}, ${meta}).`;
}

async function closeAppAction(target, consentGranted, signal) {
  checkAborted(signal);
  if (!consentGranted) {
    throw new Error('Closing an application requires explicit user consent.');
  }
  const clean = String(target || '').trim().replace(/\.exe$/i, '');
  if (!clean || !/^[A-Za-z0-9 ._()-]{1,80}$/.test(clean)) {
    throw new Error('Invalid application name for close_app.');
  }
  if (PROTECTED_PROCESSES.has(clean.toLowerCase())) {
    throw new Error(`Refusing to terminate protected system process "${clean}".`);
  }

  if (process.platform === 'win32') {
    await execFileAsync('taskkill.exe', ['/IM', `${clean}.exe`], { timeout: 5000, windowsHide: true, signal });
    return `Requested graceful termination of ${clean}.exe.`;
  }
  await execFileAsync('pkill', ['-f', clean], { timeout: 5000, signal });
  return `Requested termination of ${clean}.`;
}

const BLOCKED_OPEN_FILE_EXTS = new Set([
  '.bat', '.cmd', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.hta', '.msi', '.reg', '.scr', '.dll', '.sys'
]);

function resolveUserPathTarget(rawTarget) {
  let text = String(rawTarget || '').trim();
  const home = os.homedir();
  if (/^%USERPROFILE%(?:[\\/].*)?$/i.test(text)) {
    text = text.replace(/^%USERPROFILE%/i, home);
  } else if (/^~(?:[\\/].*)?$/.test(text)) {
    text = path.join(home, text.slice(1));
  } else if (/^(downloads|documents|desktop|pictures|music|videos)$/i.test(text)) {
    const folderName = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
    text = path.join(home, folderName);
  }
  return path.resolve(text);
}

async function openPathAction(target, expectDirectory, signal) {
  checkAborted(signal);
  const resolvedPath = resolveUserPathTarget(target);
  const normalizedLower = resolvedPath.toLowerCase();
  const winDir = (process.env.WINDIR || 'C:\\Windows').toLowerCase();
  if (
    normalizedLower.startsWith(`${winDir}\\system32`) ||
    normalizedLower.startsWith(`${winDir}\\syswow64`) ||
    normalizedLower.endsWith('agent-config.json') ||
    path.basename(normalizedLower).startsWith('.env')
  ) {
    throw new Error(`Refusing to open protected system or credential path: ${resolvedPath}`);
  }
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Path does not exist: ${resolvedPath}`);
  }
  const stat = fs.statSync(resolvedPath);
  if (expectDirectory && !stat.isDirectory()) {
    throw new Error(`Expected a directory path, got file: ${resolvedPath}`);
  }
  if (!expectDirectory && BLOCKED_OPEN_FILE_EXTS.has(path.extname(normalizedLower))) {
    throw new Error(`Refusing to open executable script extension directly via open_file: ${path.extname(resolvedPath)}`);
  }

  if (process.platform === 'win32') {
    await spawnAndVerifyLaunch('explorer.exe', [resolvedPath], resolvedPath);
  } else if (process.platform === 'darwin') {
    await execFileAsync('open', [resolvedPath], { timeout: 5000, signal });
  } else {
    await execFileAsync('xdg-open', [resolvedPath], { timeout: 5000, signal });
  }
  return `Opened ${expectDirectory ? 'folder' : 'file'}: ${resolvedPath}`;
}

async function focusModeAction(target, signal) {
  checkAborted(signal);
  const mode = String(target || '').toLowerCase();
  if (mode.includes('off') || mode.includes('disable')) {
    focusModeActive = false;
    if (process.platform === 'win32') {
      await execFileAsync('powercfg', ['/setactive', '381b4222-f694-41f0-9685-ff5bb260df2e'], {
        timeout: 3000,
        windowsHide: true,
        signal
      }).catch(() => {});
    }
    return 'TriggerX Focus Mode disabled.';
  }

  focusModeActive = true;
  if ((mode.includes('eco') || mode.includes('power') || mode.includes('battery')) && process.platform === 'win32') {
    try {
      await execFileAsync('powercfg', ['/setactive', 'a1841308-3541-4fab-bc81-f71556f20b4a'], {
        timeout: 3000,
        windowsHide: true,
        signal
      });
      return 'Windows Power Saver plan & TriggerX Focus Mode activated.';
    } catch {
      return 'TriggerX Focus Mode activated (Windows Power Saver GUID unavailable on this power profile).';
    }
  }

  return `Focus Mode active (${target || 'Do Not Disturb'}). Non-critical TriggerX alerts suppressed.`;
}

async function dockerControlAction(target, configuration = {}, appPaths = {}, consentGranted = false, signal) {
  checkAborted(signal);
  if (!consentGranted) {
    throw new Error('Docker control requires explicit user consent.');
  }
  const operation = String(configuration.operation || 'ensure_running');
  const containerName = String(configuration.containerName || target || '').trim();

  const isExplicitContainerOp = operation === 'start_container' || operation === 'stop_container';
  if (operation === 'ensure_running' || (!isExplicitContainerOp && target.toLowerCase() === 'docker desktop')) {
    try {
      await execFileAsync('docker', ['info'], { timeout: 4000, windowsHide: true, signal });
      return 'Docker daemon is already running.';
    } catch {
      checkAborted(signal);
      const launched = await openAppAction('Docker Desktop', {}, appPaths, signal);
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline) {
        checkAborted(signal);
        try {
          await execFileAsync('docker', ['info'], { timeout: 3000, windowsHide: true, signal });
          return `${launched} Docker daemon is now ready.`;
        } catch {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      throw new Error('Launched Docker Desktop, but Docker daemon did not become ready within 25s.');
    }
  }

  if (!/^[A-Za-z0-9._-]+$/.test(containerName)) {
    throw new Error(`Invalid Docker container name: "${containerName}".`);
  }

  if (operation === 'stop_container') {
    await execFileAsync('docker', ['stop', containerName], { timeout: 20000, windowsHide: true, signal });
    return `Stopped Docker container "${containerName}".`;
  }

  await execFileAsync('docker', ['start', containerName], { timeout: 20000, windowsHide: true, signal });
  return `Started Docker container "${containerName}".`;
}

async function waitForPortAction(target, configuration = {}, signal) {
  const rawTarget = String(target || '').trim();
  let host = '127.0.0.1';
  let port = Number(configuration.port || 3306);
  if (/^\d+$/.test(rawTarget)) {
    port = Number(rawTarget);
  } else if (rawTarget.includes(':')) {
    const idx = rawTarget.lastIndexOf(':');
    host = rawTarget.slice(0, idx).trim() || '127.0.0.1';
    port = Number(rawTarget.slice(idx + 1).trim() || configuration.port || 3306);
  } else if (rawTarget) {
    host = rawTarget;
  }
  const timeoutMs = Math.min(60000, Math.max(1000, Number(configuration.timeoutMs) || 20000));

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port target "${target}". Expected host:port (e.g. 127.0.0.1:3306).`);
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    checkAborted(signal);
    const ok = await new Promise((resolve) => {
      const socket = net.connect({ host, port, timeout: 1500 }, () => {
        socket.end();
        resolve(true);
      });
      socket.on('error', () => resolve(false));
      socket.on('timeout', () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (ok) return `Service at ${host}:${port} is reachable and ready.`;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${host}:${port} after ${timeoutMs}ms.`);
}

async function shellCommandAction(target, consentGranted, signal) {
  checkAborted(signal);
  if (!consentGranted) {
    throw new Error('Shell command execution requires explicit user consent.');
  }
  const cmd = String(target || '').trim();
  if (!cmd || BLOCKED_SHELL_PATTERNS.some((p) => p.test(cmd))) {
    throw new Error('Shell command blocked by security policy.');
  }
  const lower = cmd.toLowerCase();
  if (!ALLOWED_SHELL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    throw new Error('Shell command is not in the TriggerX allowlist.');
  }

  const parts = cmd.match(/"[^"]+"|'[^']+'|\S+/g) || [];
  const binary = parts[0];
  const args = parts.slice(1).map((arg) => arg.replace(/^["']|["']$/g, ''));

  if (binary.toLowerCase() === 'echo') {
    return `Allowlisted echo output: ${args.join(' ')}`;
  }

  const { stdout } = await execFileAsync(binary, args, {
    timeout: 15000,
    shell: false,
    windowsHide: true,
    signal
  });
  return `Allowlisted command "${binary}" completed.${stdout ? ` Output: ${stdout.trim().slice(0, 200)}` : ''}`;
}

async function checkAppRunningAction(target, signal) {
  checkAborted(signal);
  const cleanTarget = String(target || '').trim().replace(/\.exe$/i, '');
  if (!cleanTarget) {
    throw new Error('Application or process name is required for check_app_running.');
  }

  const lower = cleanTarget.toLowerCase();
  const known = KNOWN_APPS.find(
    (app) =>
      app.name.toLowerCase() === lower ||
      app.processNames.includes(lower) ||
      app.commands.includes(lower)
  );
  const candidateProcs = known ? known.processNames : [lower];

  let matchedProcs = [];
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      timeout: 5000,
      windowsHide: true,
      signal
    });
    const lines = String(stdout || '').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^"([^"]+)"/);
      if (!m) continue;
      const proc = m[1].replace(/\.exe$/i, '').toLowerCase();
      if (candidateProcs.some((c) => proc === c || proc.startsWith(c))) {
        matchedProcs.push(m[1]);
      }
    }
  } else {
    try {
      const { stdout } = await execFileAsync('ps', ['-A', '-o', 'comm='], { timeout: 4000, signal });
      const lines = String(stdout || '').split(/\r?\n/);
      for (const line of lines) {
        const proc = path.basename(line.trim()).toLowerCase();
        if (proc && candidateProcs.some((c) => proc === c || proc.startsWith(c))) {
          matchedProcs.push(proc);
        }
      }
    } catch {
      matchedProcs = [];
    }
  }

  const isRunning = matchedProcs.length > 0;
  return {
    result: isRunning
      ? `Application "${cleanTarget}" is running (${matchedProcs.length} process(es): ${[...new Set(matchedProcs)].join(', ')}).`
      : `Application "${cleanTarget}" is NOT currently running.`,
    data: {
      appName: cleanTarget,
      isRunning,
      processCount: matchedProcs.length,
      processes: [...new Set(matchedProcs)]
    }
  };
}

export async function executeOsActionDetailed({ action, appPaths = {}, signal }) {
  if (action.type === 'check_app_running') {
    return checkAppRunningAction(action.target, signal);
  }
  const result = await executeOsAction({ action, appPaths, signal });
  return { result, data: {} };
}

export async function executeOsAction({ action, appPaths = {}, signal }) {
  switch (action.type) {
    case 'check_app_running':
      return (await checkAppRunningAction(action.target, signal)).result;
    case 'open_url':
      return openUrlAction(action.target, signal, action.configuration || {});
    case 'open_app':
      return openAppAction(action.target, action.configuration || {}, appPaths, signal);
    case 'close_app':
      return closeAppAction(action.target, Boolean(action.consentGranted), signal);
    case 'open_folder':
      return openPathAction(action.target, true, signal);
    case 'open_file':
      return openPathAction(action.target, false, signal);
    case 'focus_mode':
      return focusModeAction(action.target, signal);
    case 'docker_control':
      return dockerControlAction(action.target, action.configuration || {}, appPaths, Boolean(action.consentGranted), signal);
    case 'wait_for_port':
      return waitForPortAction(action.target, action.configuration || {}, signal);
    case 'shell_command':
      return shellCommandAction(action.target, Boolean(action.consentGranted), signal);
    case 'show_notification':
      return showNativeNotification({ title: action.label || 'TriggerX', message: action.target }, signal);
    default:
      throw new Error(`Desktop agent does not support action type "${action.type}".`);
  }
}
