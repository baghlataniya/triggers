import { EventEmitter } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { classifyProcess, mergeLiveProcessesIntoCatalog } from './appRegistry.js';

const execFileAsync = promisify(execFile);

// Compiled ONCE inside a persistent PowerShell worker; reads one command line per snapshot.
const WIN_WORKER_INIT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class TriggerXWinApi {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
}
"@

function Get-TriggerXSnapshot {
  $ps = [System.Windows.Forms.SystemInformation]::PowerStatus
  $hasBattery = (($ps.BatteryChargeStatus -band [System.Windows.Forms.BatteryChargeStatus]::NoSystemBattery) -eq 0) -and ($ps.BatteryLifePercent -le 1.0)
  $batteryPercent = $null
  $isCharging = $null
  if ($hasBattery) {
    $batteryPercent = [Math]::Min(100, [Math]::Max(0, [Math]::Round($ps.BatteryLifePercent * 100)))
    $isCharging = ($ps.PowerLineStatus -eq [System.Windows.Forms.PowerLineStatus]::Online)
  }

  $fgHwnd = [TriggerXWinApi]::GetForegroundWindow()
  $fgObj = $null
  if ($fgHwnd -ne [IntPtr]::Zero) {
    $fgPid = [uint32]0
    [void][TriggerXWinApi]::GetWindowThreadProcessId($fgHwnd, [ref]$fgPid)
    $sb = New-Object System.Text.StringBuilder 512
    [void][TriggerXWinApi]::GetWindowText($fgHwnd, $sb, $sb.Capacity)
    $fgTitle = $sb.ToString()
    $fgProc = $null
    if ($fgPid -gt 0) {
      $fgProc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue | Select-Object -First 1 ProcessName, MainWindowTitle
    }
    if ($fgProc -or $fgTitle) {
      $fgObj = @{
        processName = if ($fgProc) { $fgProc.ProcessName } else { '' }
        windowTitle = if ($fgTitle) { $fgTitle } elseif ($fgProc) { $fgProc.MainWindowTitle } else { '' }
      }
    }
  }

  $lii = New-Object TriggerXWinApi+LASTINPUTINFO
  $lii.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($lii)
  [void][TriggerXWinApi]::GetLastInputInfo([ref]$lii)
  $tickNow = [uint32]([Environment]::TickCount -band 0xFFFFFFFF)
  $idleMs = [uint32]($tickNow - $lii.dwTime)
  $idleSec = [Math]::Floor($idleMs / 1000)

  $allProcs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowHandle -ne [IntPtr]::Zero -or $_.ProcessName -match '^(Code|Code - Insiders|idea64|idea|pycharm64|Postman|Docker Desktop|com\.docker\.backend|Slack|Zoom|ms-teams|Teams|chrome|msedge|firefox|brave|notepad|wt|WindowsTerminal|LogonUI)$'
  }

  $grouped = @{}
  foreach ($p in $allProcs) {
    $name = $p.ProcessName
    $title = [string]$p.MainWindowTitle
    $exePath = ''
    $prodName = ''
    try { $exePath = [string]$p.Path } catch {}
    try { if ($p.MainModule) { $prodName = [string]$p.MainModule.FileVersionInfo.ProductName } } catch {}
    if (-not $grouped.ContainsKey($name)) {
      $grouped[$name] = @{
        windowTitle = $title
        pid = $p.Id
        executablePath = $exePath
        productName = $prodName
      }
    } else {
      $entry = $grouped[$name]
      if (-not $entry.executablePath -and $exePath) { $entry.executablePath = $exePath }
      if (-not $entry.productName -and $prodName) { $entry.productName = $prodName }
      if (-not [string]::IsNullOrEmpty($title)) {
        $cur = $entry.windowTitle
        if ([string]::IsNullOrEmpty($cur) -or ($title -match 'Meet|Zoom|Teams|ChatGPT|LeetCode|GitHub|Gmail')) {
          $entry.windowTitle = $title
        }
      }
    }
  }

  $procList = @()
  foreach ($k in $grouped.Keys) {
    $g = $grouped[$k]
    $procList += @{
      processName = $k
      windowTitle = $g.windowTitle
      pid = $g.pid
      executablePath = $g.executablePath
      productName = $g.productName
    }
  }

  $locked = $grouped.ContainsKey('LogonUI')

  [PSCustomObject]@{
    batteryPercent = $batteryPercent
    isCharging = $isCharging
    idleSeconds = $idleSec
    locked = $locked
    foreground = $fgObj
    processes = $procList
  } | ConvertTo-Json -Depth 4 -Compress
}

Write-Output "TRIGGERX_WORKER_READY"
while ($line = [Console]::In.ReadLine()) {
  if ($line -eq 'EXIT') { break }
  if ($line -eq 'SNAP') {
    try {
      Get-TriggerXSnapshot
    } catch {
      Write-Output '{"error":"snapshot_failed"}'
    }
  }
}
`.trim();

function encodePowerShell(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

const ENCODED_WIN_WORKER = encodePowerShell(WIN_WORKER_INIT);

async function readWifiSsid() {
  if (process.platform !== 'win32') return '';
  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      timeout: 3000,
      windowsHide: true
    });
    const stateMatch = stdout.match(/^\s*State\s*:\s*(.+)$/im);
    if (!stateMatch || !/connected/i.test(stateMatch[1])) return '';
    const ssidMatch = stdout.match(/^\s*SSID\s*:\s*(.+)$/im);
    return ssidMatch ? ssidMatch[1].trim() : '';
  } catch {
    return '';
  }
}

async function checkDockerRunning() {
  try {
    await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      timeout: 2500,
      windowsHide: true
    });
    return true;
  } catch {
    return false;
  }
}

function getNetworkOnlineStatus() {
  const interfaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs || /loopback/i.test(name)) continue;
    for (const addr of addrs) {
      if (!addr.internal && addr.family === 'IPv4') {
        return true;
      }
    }
  }
  return false;
}

export class OsMonitor extends EventEmitter {
  constructor({ pollIntervalMs = 3000, getWatchedBrowserTargets = null } = {}) {
    super();
    this.pollIntervalMs = pollIntervalMs;
    this.getWatchedBrowserTargets = typeof getWatchedBrowserTargets === 'function' ? getWatchedBrowserTargets : () => [];
    this.timer = null;
    this.polling = false;
    this.initialized = false;
    this.startupEmitted = false;
    this.previousApps = new Map();
    this.activeBrowserTabs = new Set();
    this.liveProcesses = [];
    this.previousForeground = '';
    this.previousBattery = null;
    this.previousCharging = null;
    this.previousOnline = null;
    this.previousWifiSsid = '';
    this.previousLocked = false;
    this.idleNotified = false;
    this.worker = null;
    this.workerReady = false;
    this.workerPromise = null;
    this.pendingSnapResolve = null;
    this.pendingSnapReject = null;
    this.stdoutBuffer = '';
    this.latestTelemetry = {
      batteryPercent: null,
      isCharging: null,
      networkOnline: true,
      wifiSsid: '',
      activeApp: '',
      idleSeconds: 0,
      dockerRunning: false
    };
  }

  ensureWindowsWorker() {
    if (process.platform !== 'win32') return Promise.resolve(false);
    if (this.worker && this.workerReady) return Promise.resolve(true);
    if (this.workerPromise) return this.workerPromise;

    this.workerPromise = new Promise((resolve) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', ENCODED_WIN_WORKER],
        { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
      );
      this.worker = child;
      this.workerReady = false;
      this.stdoutBuffer = '';

      const readyTimer = setTimeout(() => {
        if (!this.workerReady) {
          this.workerPromise = null;
          resolve(false);
        }
      }, 15000);

      child.stdout.on('data', (chunk) => {
        this.stdoutBuffer += chunk.toString('utf8');
        const lines = this.stdoutBuffer.split(/\r?\n/);
        this.stdoutBuffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line === 'TRIGGERX_WORKER_READY') {
            clearTimeout(readyTimer);
            this.workerReady = true;
            this.workerPromise = null;
            resolve(true);
            continue;
          }
          if (this.pendingSnapResolve) {
            const resFn = this.pendingSnapResolve;
            const rejFn = this.pendingSnapReject;
            this.pendingSnapResolve = null;
            this.pendingSnapReject = null;
            try {
              resFn(JSON.parse(line));
            } catch (err) {
              rejFn(err);
            }
          }
        }
      });

      child.on('exit', () => {
        clearTimeout(readyTimer);
        this.worker = null;
        this.workerReady = false;
        this.workerPromise = null;
        if (this.pendingSnapReject) {
          const rejFn = this.pendingSnapReject;
          this.pendingSnapResolve = null;
          this.pendingSnapReject = null;
          rejFn(new Error('Windows snapshot worker exited unexpectedly.'));
        }
        resolve(false);
      });
    });

    return this.workerPromise;
  }

  async captureWindowsSnapshot() {
    if (process.platform !== 'win32') return null;
    const ready = await this.ensureWindowsWorker();
    if (!ready || !this.worker) {
      throw new Error('Windows PowerShell sensor worker is not ready.');
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (this.pendingSnapReject) {
          this.pendingSnapResolve = null;
          this.pendingSnapReject = null;
        }
        reject(new Error('Windows snapshot timed out.'));
      }, 6000);

      this.pendingSnapResolve = (val) => {
        clearTimeout(timeout);
        resolve(val);
      };
      this.pendingSnapReject = (err) => {
        clearTimeout(timeout);
        reject(err);
      };
      this.worker.stdin.write('SNAP\n');
    });
  }

  getLiveProcesses() {
    return this.liveProcesses;
  }

  emitStartupOnce() {
    if (this.startupEmitted) return;
    this.startupEmitted = true;
    this.emit('os_event', {
      triggerType: 'system_startup',
      event: { startup: true, platform: process.platform }
    });
  }

  async pollOnce() {
    if (this.polling) return this.latestTelemetry;
    this.polling = true;

    try {
      let snapshot = null;
      if (process.platform === 'win32') {
        try {
          snapshot = await this.captureWindowsSnapshot();
        } catch (error) {
          this.emit('monitor_error', error);
          return this.latestTelemetry;
        }
        if (!snapshot) {
          return this.latestTelemetry;
        }
      }

      const [wifiSsid, dockerRunning] = await Promise.all([
        readWifiSsid(),
        checkDockerRunning()
      ]);
      const networkOnline = getNetworkOnlineStatus();

      const batteryPercent = snapshot?.batteryPercent ?? null;
      const isCharging = snapshot?.isCharging ?? null;
      const idleSeconds = snapshot?.idleSeconds ?? 0;
      const locked = Boolean(snapshot?.locked);
      const rawProcesses = Array.isArray(snapshot?.processes) ? snapshot.processes : [];
      this.liveProcesses = rawProcesses;
      mergeLiveProcessesIntoCatalog(rawProcesses);

      const fgRaw = snapshot?.foreground;
      const fgMatchProc = fgRaw?.processName
        ? rawProcesses.find((p) => String(p.processName).toLowerCase() === String(fgRaw.processName).toLowerCase())
        : null;
      const fgInfo = fgRaw?.processName || fgRaw?.windowTitle
        ? classifyProcess(fgRaw.processName || '', fgRaw.windowTitle || '', fgMatchProc?.executablePath || '', fgMatchProc?.productName || '')
        : null;

      this.latestTelemetry = {
        batteryPercent,
        isCharging,
        networkOnline,
        wifiSsid,
        activeApp: fgInfo?.appName || '',
        idleSeconds,
        dockerRunning,
        pid: process.pid,
        uptimeSec: Math.floor(process.uptime()),
        memoryRssMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10
      };

      const currentApps = new Map();
      for (const proc of rawProcesses) {
        if (!proc?.processName) continue;
        const info = classifyProcess(proc.processName, proc.windowTitle || '', proc.executablePath || '', proc.productName || '');
        const key = info.canonicalKey || info.appName.toLowerCase();
        const existing = currentApps.get(key);
        if (!existing || (!existing.windowTitle && proc.windowTitle)) {
          currentApps.set(key, {
            ...info,
            pid: Number.isInteger(proc.pid) ? proc.pid : null,
            processName: proc.processName,
            windowTitle: proc.windowTitle || '',
            executablePath: proc.executablePath || info.executablePath || ''
          });
        }
      }

      if (!this.initialized) {
        this.initialized = true;
        this.previousApps = currentApps;
        this.previousForeground = fgInfo?.appName || '';
        this.previousBattery = batteryPercent;
        this.previousCharging = isCharging;
        this.previousOnline = networkOnline;
        this.previousWifiSsid = wifiSsid;
        this.previousLocked = locked;
        return this.latestTelemetry;
      }

      // 1. Application opened & closed (deduplicated by canonical application identity)
      for (const [key, info] of currentApps.entries()) {
        if (!this.previousApps.has(key)) {
          this.emit('os_event', {
            triggerType: 'application_opened',
            event: {
              appName: info.appName,
              displayName: info.displayName || info.appName,
              processName: info.processName,
              executableName: info.executableName || '',
              executablePath: info.executablePath || '',
              pid: info.pid ?? null,
              aliases: info.aliases || [],
              windowTitle: info.windowTitle,
              category: info.category,
              source: info.source || 'os-monitor',
              isMeeting: Boolean(info.isMeeting),
              isBrowser: Boolean(info.isBrowser)
            }
          });
        }
      }

      // 1b. Non-invasive browser active-tab watcher (matches only explicitly watched rule targets, never records history)
      const nextActiveTabs = new Set();
      if (fgInfo?.isBrowser && fgRaw?.windowTitle) {
        const fgTitleLower = String(fgRaw.windowTitle).toLowerCase();
        for (const target of this.getWatchedBrowserTargets() || []) {
          const cleanTarget = String(target || '').trim();
          if (cleanTarget.length >= 2 && fgTitleLower.includes(cleanTarget.toLowerCase())) {
            nextActiveTabs.add(cleanTarget.toLowerCase());
            if (!this.activeBrowserTabs.has(cleanTarget.toLowerCase())) {
              this.emit('os_event', {
                triggerType: 'application_opened',
                event: {
                  appName: cleanTarget,
                  displayName: cleanTarget,
                  processName: fgRaw.processName || '',
                  executablePath: fgInfo.executablePath || '',
                  windowTitle: fgRaw.windowTitle,
                  category: 'Browser Web App',
                  isWebApp: true,
                  triggerKind: 'browser_tab'
                }
              });
            }
          }
        }
      }
      this.activeBrowserTabs = nextActiveTabs;

      for (const [key, info] of this.previousApps.entries()) {
        if (!currentApps.has(key)) {
          this.emit('os_event', {
            triggerType: 'application_closed',
            event: {
              appName: info.appName,
              displayName: info.displayName || info.appName,
              processName: info.processName,
              executableName: info.executableName || '',
              executablePath: info.executablePath || '',
              category: info.category
            }
          });
        }
      }

      // 2. Foreground application focus & unfocus change
      const nextFg = fgInfo?.appName || '';
      if (this.previousForeground && this.previousForeground !== nextFg) {
        this.emit('os_event', {
          triggerType: 'application_unfocused',
          event: {
            appName: this.previousForeground,
            nextAppName: nextFg
          }
        });
      }
      if (nextFg && nextFg !== this.previousForeground) {
        this.emit('os_event', {
          triggerType: 'application_focused',
          event: {
            appName: fgInfo.appName,
            processName: fgRaw?.processName || '',
            windowTitle: fgRaw?.windowTitle || '',
            category: fgInfo.category,
            isMeeting: fgInfo.isMeeting
          }
        });
      }

      // 3. Battery & charging transitions
      if (batteryPercent !== null && this.previousBattery !== null && batteryPercent !== this.previousBattery) {
        this.emit('os_event', {
          triggerType: 'battery_changed',
          event: {
            previousLevel: this.previousBattery,
            level: batteryPercent,
            isCharging: Boolean(isCharging)
          }
        });
      }
      if (batteryPercent !== null && this.previousBattery !== null && batteryPercent < this.previousBattery && isCharging === false) {
        this.emit('os_event', {
          triggerType: 'battery_threshold',
          event: {
            previousLevel: this.previousBattery,
            level: batteryPercent,
            isCharging: false
          }
        });
      }
      if (isCharging !== null && this.previousCharging !== null && isCharging !== this.previousCharging) {
        this.emit('os_event', {
          triggerType: 'battery_charging',
          event: {
            isCharging,
            level: batteryPercent
          }
        });
      }

      // 4. Network & Wi-Fi transitions (single clean emission per change)
      if (this.previousOnline !== null && networkOnline !== this.previousOnline) {
        this.emit('os_event', {
          triggerType: 'network_changed',
          event: {
            isOnline: networkOnline,
            change: 'status',
            wifiSsid
          }
        });
        if (!networkOnline) {
          this.emit('os_event', {
            triggerType: 'network_disconnected',
            event: {
              isOnline: false,
              change: 'status',
              wifiSsid: ''
            }
          });
        }
      }

      if (wifiSsid && wifiSsid !== this.previousWifiSsid) {
        this.emit('os_event', {
          triggerType: 'wifi_connected',
          event: { wifiSsid, isOnline: true }
        });
      }

      // 5. Idle threshold (emit once per idle session >= 60s)
      if (idleSeconds >= 60 && !this.idleNotified) {
        this.idleNotified = true;
        this.emit('os_event', {
          triggerType: 'user_idle',
          event: { idleSeconds }
        });
      } else if (idleSeconds < 15) {
        this.idleNotified = false;
      }

      // 6. Lock/unlock state
      if (locked !== this.previousLocked) {
        this.emit('os_event', {
          triggerType: 'system_lock',
          event: { state: locked ? 'locked' : 'unlocked' }
        });
      }

      this.previousApps = currentApps;
      this.previousForeground = nextFg;
      this.previousBattery = batteryPercent;
      this.previousCharging = isCharging;
      this.previousOnline = networkOnline;
      this.previousWifiSsid = wifiSsid;
      this.previousLocked = locked;

      return this.latestTelemetry;
    } finally {
      this.polling = false;
    }
  }

  start() {
    if (this.timer) return;
    void this.pollOnce();
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, this.pollIntervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.worker) {
      try {
        this.worker.stdin.write('EXIT\n');
        this.worker.kill();
      } catch {
        // ignore
      }
      this.worker = null;
      this.workerReady = false;
    }
  }
}
