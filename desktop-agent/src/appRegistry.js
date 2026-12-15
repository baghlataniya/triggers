import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const BROWSER_EXECUTABLES = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'iexplore']);
const IGNORED_SYSTEM_BINS = new Set([
  'cmd', 'powershell', 'pwsh', 'conhost', 'rundll32', 'msiexec', 'regsvr32', 'wscript', 'cscript',
  'unins000', 'uninstall', 'setup', 'updater', 'update', 'squirrel'
]);

const CATALOG_CACHE_TTL_MS = 180_000;
const dynamicCatalog = new Map(); // id -> entry
let lastCatalogScanAt = 0;
let activeScanPromise = null;

export const KNOWN_APPS = [
  {
    name: 'VS Code',
    category: 'IDE',
    processNames: ['code', 'code - insiders'],
    commands: ['code'],
    windowsCandidates: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env.ProgramFiles || '', 'Microsoft VS Code', 'Code.exe')
    ]
  },
  {
    name: 'IntelliJ IDEA',
    category: 'IDE',
    processNames: ['idea64', 'idea'],
    commands: ['idea64', 'idea'],
    windowsCandidates: [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'IntelliJ IDEA Community Edition', 'bin', 'idea64.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'IntelliJ IDEA Ultimate', 'bin', 'idea64.exe'),
      path.join(process.env.ProgramFiles || '', 'JetBrains', 'IntelliJ IDEA Community Edition', 'bin', 'idea64.exe')
    ]
  },
  {
    name: 'Chrome',
    category: 'Browser',
    processNames: ['chrome'],
    commands: ['chrome', 'google-chrome'],
    windowsCandidates: [
      path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]
  },
  {
    name: 'Edge',
    category: 'Browser',
    processNames: ['msedge'],
    commands: ['msedge'],
    windowsCandidates: [
      path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.ProgramFiles || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    ]
  },
  {
    name: 'Postman',
    category: 'API',
    processNames: ['postman'],
    commands: ['postman'],
    windowsCandidates: [
      path.join(process.env.LOCALAPPDATA || '', 'Postman', 'Postman.exe')
    ]
  },
  {
    name: 'Docker Desktop',
    category: 'Containers',
    processNames: ['docker desktop', 'com.docker.backend'],
    commands: ['docker'],
    windowsCandidates: [
      path.join(process.env.ProgramFiles || '', 'Docker', 'Docker', 'Docker Desktop.exe')
    ]
  },
  {
    name: 'Slack',
    category: 'Communication',
    processNames: ['slack'],
    commands: ['slack'],
    windowsCandidates: [
      path.join(process.env.LOCALAPPDATA || '', 'slack', 'slack.exe')
    ]
  },
  {
    name: 'Zoom',
    category: 'Meeting',
    processNames: ['zoom'],
    commands: ['zoom'],
    windowsCandidates: [
      path.join(process.env.APPDATA || '', 'Zoom', 'bin', 'Zoom.exe')
    ]
  },
  {
    name: 'Microsoft Teams',
    category: 'Meeting',
    processNames: ['ms-teams', 'teams'],
    commands: ['ms-teams'],
    windowsCandidates: [
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Teams', 'current', 'Teams.exe')
    ]
  },
  {
    name: 'Notepad',
    category: 'Utility',
    processNames: ['notepad'],
    commands: ['notepad'],
    windowsCandidates: [
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe')
    ]
  },
  {
    name: 'Windows Terminal',
    category: 'Terminal',
    processNames: ['windowsterminal', 'wt'],
    commands: ['wt'],
    windowsCandidates: []
  }
];

const pathProbeCache = new Map();
const PATH_PROBE_TTL_MS = 120_000;

function findOnPath(cmd) {
  const key = String(cmd || '').trim().toLowerCase();
  if (!key) return null;
  const cached = pathProbeCache.get(key);
  if (cached && Date.now() - cached.at < PATH_PROBE_TTL_MS) {
    return cached.path;
  }
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(checker, [cmd], { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || null;
    pathProbeCache.set(key, { path: first, at: Date.now() });
    return first;
  } catch {
    pathProbeCache.set(key, { path: null, at: Date.now() });
    return null;
  }
}

function normalizeToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\.exe$/i, '')
    .replace(/\b\d+(?:\.\d+){1,4}\b/g, ' ')
    .replace(/\b(?:x64|x86|64-?bit|32-?bit|en-?us)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildDynamicAliases(displayName, executableName, extra = []) {
  const aliases = new Set();
  const add = (v) => {
    const clean = String(v || '').trim().toLowerCase();
    if (clean && clean.length >= 2) aliases.add(clean);
  };

  add(displayName);
  add(executableName);
  const stripped = normalizeToken(displayName);
  add(stripped);

  // Strip common generic suffixes ("Media Player", "Desktop", "IDE", "Browser") as natural aliases
  const withoutSuffix = stripped
    .replace(/\s+(?:media\s+player|desktop|client|browser|app|application|viewer|editor)$/i, '')
    .trim();
  if (withoutSuffix.length >= 3) add(withoutSuffix);

  // Strip leading vendor prefix ("Microsoft Word" -> "Word", "Adobe Acrobat" -> "Acrobat")
  const withoutVendor = stripped.replace(/^(?:microsoft|google|adobe|jetbrains|mozilla|videoLAN)\s+/i, '').trim();
  if (withoutVendor.length >= 3) add(withoutVendor);

  const compactExe = String(executableName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (compactExe.length >= 3) add(compactExe);

  for (const item of extra || []) add(item);
  return [...aliases].slice(0, 16);
}

function inferCategory(displayName, exeName, exePath = '') {
  const known = KNOWN_APPS.find(
    (a) => a.name.toLowerCase() === String(displayName || '').toLowerCase() || a.processNames.includes(exeName)
  );
  if (known) return known.category;
  if (BROWSER_EXECUTABLES.has(exeName)) return 'Browser';
  const hay = `${displayName} ${exeName} ${exePath}`.toLowerCase();
  if (/\b(code|studio|ide|arduino|git|mysql|mongo|compass|compiler|codeblocks|python|jupyter|packettracer|postman)\b/.test(hay)) return 'Engineering';
  if (/\b(excel|word|powerpoint|onenote|office|libreoffice|notion|obsidian|acrobat)\b/.test(hay)) return 'Productivity';
  if (/\b(spotify|vlc|itunes|music|media|player|audacity|obs)\b/.test(hay)) return 'Media';
  if (/\b(discord|slack|teams|zoom|telegram|whatsapp|signal)\b/.test(hay)) return 'Communication';
  return 'General';
}

function shouldIgnoreDiscoveredExe(displayName, exePath) {
  const lowerName = String(displayName || '').toLowerCase();
  const base = path.basename(String(exePath || ''), '.exe').toLowerCase();
  if (!base || IGNORED_SYSTEM_BINS.has(base)) return true;
  if (/\b(uninstall|uninstaller|update|updater|helper|redistributable|crashpad|elevate|installer|driver|sdk|runtime)\b/i.test(`${lowerName} ${base}`)) {
    return true;
  }
  return false;
}

function upsertCatalogEntry(raw = {}) {
  const exePath = raw.executablePath && fs.existsSync(raw.executablePath) ? path.resolve(raw.executablePath) : String(raw.executablePath || '').trim();
  const exeName = normalizeToken(
    raw.executableName || (exePath ? path.basename(exePath, path.extname(exePath)) : raw.displayName)
  ).replace(/[^a-z0-9._ -]/g, '');
  const displayName = String(raw.displayName || exeName || '').trim();
  if (!displayName) return null;

  const id = (exeName || normalizeToken(displayName)).replace(/\s+/g, '-');
  const existing = dynamicCatalog.get(id);

  const mergedAliases = buildDynamicAliases(
    displayName,
    exeName,
    [...(existing?.aliases || []), ...(raw.aliases || []), existing?.displayName]
  );

  // Prefer cleaner non-version-suffixed display name over version-suffixed registry name
  let preferredDisplay = displayName;
  if (existing) {
    const existingHasVersion = /\b\d+\.\d+/.test(existing.displayName);
    const incomingHasVersion = /\b\d+\.\d+/.test(displayName);
    if (existing.source === 'user-configured' || (incomingHasVersion && !existingHasVersion)) {
      preferredDisplay = existing.displayName;
    } else if (raw.source === 'start-menu' && existing.source === 'registry') {
      preferredDisplay = displayName;
    } else if (existing.displayName.length >= 2 && existing.source !== 'running-process' && raw.source === 'running-process') {
      preferredDisplay = existing.displayName;
    }
  }

  const nextEntry = {
    id,
    displayName: preferredDisplay,
    executableName: exeName,
    executablePath: exePath || existing?.executablePath || '',
    aliases: mergedAliases,
    category: raw.category || existing?.category || inferCategory(preferredDisplay, exeName, exePath),
    source: existing?.source === 'user-configured' ? 'user-configured' : (raw.source || existing?.source || 'auto-discovered'),
    pid: Number.isInteger(raw.pid) ? raw.pid : (existing?.pid ?? null),
    windowTitle: raw.windowTitle !== undefined ? String(raw.windowTitle || '') : (existing?.windowTitle || ''),
    isRunning: raw.isRunning !== undefined ? Boolean(raw.isRunning) : Boolean(existing?.isRunning),
    isBrowser: BROWSER_EXECUTABLES.has(exeName),
    lastDetectedAt: raw.lastDetectedAt || new Date().toISOString()
  };

  dynamicCatalog.set(id, nextEntry);
  return nextEntry;
}

const WIN_DISCOVERY_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$results = [System.Collections.Generic.List[object]]::new()

# 1. Registry App Paths
foreach ($root in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*')) {
  Get-ItemProperty $root | ForEach-Object {
    $raw = [string]$_.'(default)'
    if (-not $raw) { return }
    $exe = $raw.Trim().Trim('"')
    if ($exe -and $exe.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $exe)) {
      $results.Add([PSCustomObject]@{
        displayName = [System.IO.Path]::GetFileNameWithoutExtension($_.PSChildName)
        executablePath = $exe
        source = 'app-paths'
      })
    }
  }
}

# 2. Registry Uninstall entries
foreach ($rp in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')) {
  Get-ItemProperty $rp | Where-Object { $_.DisplayName -and ($_.DisplayIcon -or $_.InstallLocation) } | ForEach-Object {
    $dn = [string]$_.DisplayName
    $exe = ''
    $icon = [string]$_.DisplayIcon
    if ($icon) {
      $cand = ($icon -split ',')[0].Trim().Trim('"')
      if ($cand.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $cand)) { $exe = $cand }
    }
    if (-not $exe -and $_.InstallLocation -and (Test-Path $_.InstallLocation)) {
      $found = Get-ChildItem -Path $_.InstallLocation -Filter '*.exe' -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'unins|setup|update|helper|crash' } | Select-Object -First 1
      if ($found) { $exe = $found.FullName }
    }
    if ($exe) {
      $results.Add([PSCustomObject]@{
        displayName = $dn
        executablePath = $exe
        source = 'registry'
      })
    }
  }
}

# 3. Start Menu shortcuts (.lnk) including Electron Update.exe --processStart shortcuts
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs")) {
  if (-not (Test-Path $dir)) { continue }
  Get-ChildItem -Path $dir -Filter '*.lnk' -Recurse | ForEach-Object {
    try {
      $sc = $ws.CreateShortcut($_.FullName)
      $tp = [string]$sc.TargetPath
      $args = [string]$sc.Arguments
      if ($tp -and $tp -match 'Update\\.exe$' -and $args -match '--processStart\\s+"?([^"\\s]+\\.exe)"?') {
        $baseDir = Split-Path -Path $tp -Parent
        $realExe = Get-ChildItem -Path $baseDir -Filter $Matches[1] -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($realExe) { $tp = $realExe.FullName }
      }
      if ($tp -and $tp.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $tp)) {
        $results.Add([PSCustomObject]@{
          displayName = $_.BaseName
          executablePath = $tp
          source = 'start-menu'
        })
      }
    } catch {}
  }
}

$results | ConvertTo-Json -Depth 3 -Compress
`.trim();

const ENCODED_WIN_DISCOVERY = Buffer.from(WIN_DISCOVERY_SCRIPT, 'utf16le').toString('base64');

export function mergeLiveProcessesIntoCatalog(liveProcesses = [], customAppPaths = {}) {
  for (const app of KNOWN_APPS) {
    const resolved = resolveKnownOrPathApp(app.name, customAppPaths);
    upsertCatalogEntry({
      displayName: app.name,
      executableName: app.processNames[0],
      executablePath: resolved?.executable || '',
      aliases: [...app.processNames, ...app.commands],
      category: app.category,
      source: resolved?.source || 'auto-discovered',
      isRunning: false
    });
  }

  for (const [k, v] of Object.entries(customAppPaths || {})) {
    if (k && v && typeof v === 'string') {
      upsertCatalogEntry({
        displayName: k.trim(),
        executablePath: v.trim(),
        source: 'user-configured'
      });
    }
  }

  // Mark currently running processes
  const runningKeys = new Set();
  const nowIso = new Date().toISOString();
  for (const proc of liveProcesses || []) {
    if (!proc?.processName) continue;
    const exeName = normalizeToken(proc.processName);
    if (!exeName) continue;
    const exePath = proc.executablePath && fs.existsSync(proc.executablePath) ? proc.executablePath : '';
    const displayName = String(proc.productName || proc.displayName || proc.processName).trim();
    const entry = upsertCatalogEntry({
      displayName,
      executableName: exeName,
      executablePath: exePath,
      pid: Number.isInteger(proc.pid) ? proc.pid : null,
      windowTitle: String(proc.windowTitle || ''),
      isRunning: true,
      source: 'running-process',
      lastDetectedAt: nowIso
    });
    if (entry) runningKeys.add(entry.id);
  }

  for (const entry of dynamicCatalog.values()) {
    if (!runningKeys.has(entry.id)) {
      entry.isRunning = false;
      entry.pid = null;
    }
  }
}

export async function refreshApplicationCatalog(customAppPaths = {}, liveProcesses = []) {
  const now = Date.now();
  if (activeScanPromise) return activeScanPromise;
  if (now - lastCatalogScanAt < CATALOG_CACHE_TTL_MS && dynamicCatalog.size > 0) {
    mergeLiveProcessesIntoCatalog(liveProcesses, customAppPaths);
    return [...dynamicCatalog.values()];
  }

  activeScanPromise = (async () => {
    mergeLiveProcessesIntoCatalog(liveProcesses, customAppPaths);
    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', ENCODED_WIN_DISCOVERY],
          { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }
        );
        const trimmed = String(stdout || '').trim();
        if (trimmed) {
          const parsed = JSON.parse(trimmed);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          for (const item of list) {
            if (!item?.displayName || !item?.executablePath) continue;
            if (shouldIgnoreDiscoveredExe(item.displayName, item.executablePath)) continue;
            upsertCatalogEntry({
              displayName: item.displayName,
              executablePath: item.executablePath,
              source: item.source || 'registry'
            });
          }
        }
      } catch {
        // Preserve already-discovered known/custom/running apps if Windows scan fails
      }
    }
    mergeLiveProcessesIntoCatalog(liveProcesses, customAppPaths);
    lastCatalogScanAt = Date.now();
    return [...dynamicCatalog.values()];
  })();

  try {
    return await activeScanPromise;
  } finally {
    activeScanPromise = null;
  }
}

export function discoverApplicationCatalog(customAppPaths = {}, liveProcesses = []) {
  mergeLiveProcessesIntoCatalog(liveProcesses, customAppPaths);
  return [...dynamicCatalog.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function resolveKnownOrPathApp(targetName, customAppPaths = {}) {
  const clean = String(targetName || '').trim();
  if (!clean) return null;

  for (const [key, configuredPath] of Object.entries(customAppPaths || {})) {
    if (key.toLowerCase() === clean.toLowerCase() && configuredPath && fs.existsSync(configuredPath)) {
      return { executable: configuredPath, source: 'user-configured' };
    }
  }

  if ((clean.includes('\\') || clean.includes('/') || clean.endsWith('.exe')) && fs.existsSync(clean)) {
    return { executable: clean, source: 'direct-path' };
  }

  const known = KNOWN_APPS.find(
    (app) =>
      app.name.toLowerCase() === clean.toLowerCase() ||
      app.processNames.includes(clean.toLowerCase()) ||
      app.commands.includes(clean.toLowerCase())
  );

  if (known) {
    if (process.platform === 'win32') {
      for (const candidate of known.windowsCandidates) {
        if (candidate && fs.existsSync(candidate)) {
          return { executable: candidate, source: 'auto-discovered' };
        }
      }
    }
    for (const cmd of known.commands) {
      const onPath = findOnPath(cmd);
      if (onPath) return { executable: onPath, source: 'system-path' };
    }
  }

  return null;
}

export function classifyProcess(processName, windowTitle = '', executablePath = '', productName = '') {
  const procRaw = String(processName || '').trim();
  const procLower = normalizeToken(procRaw);
  const titleLower = String(windowTitle || '').toLowerCase();
  const exePathLower = String(executablePath || '').trim().toLowerCase();

  // Detect browser-hosted meeting tabs by window title cleanly
  if (BROWSER_EXECUTABLES.has(procLower)) {
    if (titleLower.includes('meet -') || titleLower.includes('google meet')) {
      return { canonicalKey: 'google-meet', appName: 'Google Meet', displayName: 'Google Meet', executableName: procLower, executablePath, category: 'Meeting', isMeeting: true, isBrowser: true };
    }
    if (titleLower.includes('zoom meeting')) {
      return { canonicalKey: 'zoom', appName: 'Zoom', displayName: 'Zoom', executableName: procLower, executablePath, category: 'Meeting', isMeeting: true, isBrowser: true };
    }
    if (titleLower.includes('microsoft teams')) {
      return { canonicalKey: 'microsoft-teams', appName: 'Microsoft Teams', displayName: 'Microsoft Teams', executableName: procLower, executablePath, category: 'Meeting', isMeeting: true, isBrowser: true };
    }
  }

  // Match dynamically discovered catalog by exact executablePath first (handles custom/unusual paths & renamed display names)
  let catalogMatch = null;
  if (exePathLower) {
    for (const entry of dynamicCatalog.values()) {
      if (entry.executablePath && entry.executablePath.toLowerCase() === exePathLower) {
        catalogMatch = entry;
        break;
      }
    }
  }
  if (!catalogMatch && procLower) {
    for (const entry of dynamicCatalog.values()) {
      if (entry.executableName === procLower) {
        catalogMatch = entry;
        break;
      }
    }
  }
  if (catalogMatch) {
    return {
      canonicalKey: catalogMatch.id,
      appName: catalogMatch.displayName,
      displayName: catalogMatch.displayName,
      executableName: catalogMatch.executableName || procLower,
      executablePath: executablePath || catalogMatch.executablePath || '',
      aliases: catalogMatch.aliases || [],
      category: catalogMatch.category || 'General',
      source: catalogMatch.source,
      isMeeting: catalogMatch.category === 'Meeting',
      isBrowser: Boolean(catalogMatch.isBrowser || BROWSER_EXECUTABLES.has(procLower))
    };
  }

  for (const app of KNOWN_APPS) {
    if (app.processNames.some((p) => procLower === p || procLower.startsWith(p))) {
      return {
        canonicalKey: app.processNames[0],
        appName: app.name,
        displayName: app.name,
        executableName: procLower,
        executablePath,
        aliases: [...app.processNames, ...app.commands],
        category: app.category,
        isMeeting: app.category === 'Meeting',
        isBrowser: BROWSER_EXECUTABLES.has(procLower)
      };
    }
  }

  const fallbackName = String(productName || procRaw).trim() || procRaw;
  return {
    canonicalKey: procLower || fallbackName.toLowerCase(),
    appName: fallbackName,
    displayName: fallbackName,
    executableName: procLower,
    executablePath,
    aliases: buildDynamicAliases(fallbackName, procLower),
    category: inferCategory(fallbackName, procLower, executablePath),
    isMeeting: false,
    isBrowser: BROWSER_EXECUTABLES.has(procLower)
  };
}

export function resolveApplicationExecutable(targetName, customAppPaths = {}) {
  const clean = String(targetName || '').trim();
  if (!clean) return null;

  const knownOrDirect = resolveKnownOrPathApp(clean, customAppPaths);
  if (knownOrDirect) return knownOrDirect;

  // Dynamic catalog lookup across displayName, executableName, and aliases
  const lower = normalizeToken(clean);
  if (dynamicCatalog.size === 0) {
    mergeLiveProcessesIntoCatalog([], customAppPaths);
  }
  for (const entry of dynamicCatalog.values()) {
    if (!entry.executablePath || !fs.existsSync(entry.executablePath)) continue;
    if (
      entry.displayName.toLowerCase() === clean.toLowerCase() ||
      normalizeToken(entry.displayName) === lower ||
      entry.executableName === lower
    ) {
      return { executable: entry.executablePath, source: entry.source || 'dynamic-catalog' };
    }
  }
  for (const entry of dynamicCatalog.values()) {
    if (!entry.executablePath || !fs.existsSync(entry.executablePath)) continue;
    if ((entry.aliases || []).some((a) => a === clean.toLowerCase() || a === lower)) {
      return { executable: entry.executablePath, source: entry.source || 'dynamic-catalog' };
    }
  }

  // Fallback safe PATH check only for simple alphanumeric binary names
  if (/^[A-Za-z0-9._-]+$/.test(clean)) {
    const onPath = findOnPath(clean);
    if (onPath) return { executable: onPath, source: 'system-path' };
  }

  return null;
}

export function discoverInstalledApps(customAppPaths = {}) {
  mergeLiveProcessesIntoCatalog([], customAppPaths);
  const discovered = {};
  for (const entry of dynamicCatalog.values()) {
    if (entry.executablePath && fs.existsSync(entry.executablePath)) {
      discovered[entry.displayName] = entry.executablePath;
    } else if (KNOWN_APPS.some((k) => k.name === entry.displayName)) {
      discovered[entry.displayName] = null;
    }
  }
  return discovered;
}
