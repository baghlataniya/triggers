const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, safeStorage, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

app.setName('TriggerX');
app.setAppUserModelId('com.triggerx.desktop');

const AGENT_PORT = Number(process.env.TRIGGERX_AGENT_PORT || '5055');
const AGENT_BASE = `http://127.0.0.1:${AGENT_PORT}`;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

let mainWindow = null;
let tray = null;
let uiServer = null;
let agentProcess = null;
let statusPollTimer = null;
let restartCount = 0;
let lastRestartAt = 0;
let isQuitting = false;
let agentShutdownCompleted = false;
let latestAgentState = { connectedToBackend: false, paired: false, monitorPaused: false, logsDir: '' };

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getAgentEntry() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'desktop-agent', 'src', 'index.js');
  }
  return path.join(__dirname, '..', 'desktop-agent', 'src', 'index.js');
}

function getDistDir() {
  if (app.isPackaged) {
    return path.join(app.getAppPath(), 'dist');
  }
  return path.join(__dirname, '..', 'dist');
}

function getIconPath() {
  const ico = path.join(__dirname, 'icon.ico');
  const png = path.join(__dirname, 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  if (fs.existsSync(png)) return png;
  return null;
}

function getRuntimeConfigPath() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'runtime-config.json');
}

function readRuntimeServerUrl() {
  try {
    const file = getRuntimeConfigPath();
    if (!fs.existsSync(file)) return '';
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const raw = typeof parsed?.apiUrl === 'string' ? parsed.apiUrl.trim() : '';
    if (!raw) return '';
    const u = new URL(raw);
    return ['http:', 'https:'].includes(u.protocol) ? raw.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

function writeRuntimeServerUrl(apiUrl) {
  const file = getRuntimeConfigPath();
  if (!apiUrl) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return '';
  }
  const parsed = new URL(String(apiUrl).trim());
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Server URL must start with http:// or https://');
  }
  const clean = parsed.toString().replace(/\/$/, '');
  fs.writeFileSync(file, JSON.stringify({ apiUrl: clean, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
  return clean;
}

function startDesktopAgent() {
  if (agentProcess || isQuitting) return;
  const agentEntry = getAgentEntry();
  if (!fs.existsSync(agentEntry)) {
    console.error(`[Electron] Desktop agent entry not found at ${agentEntry}`);
    return;
  }

  const stateDir = path.join(app.getPath('userData'));
  const savedApiUrl = readRuntimeServerUrl();
  agentProcess = spawn(process.execPath, [agentEntry], {
    stdio: 'pipe',
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      TRIGGERX_STATE_DIR: process.env.TRIGGERX_STATE_DIR || stateDir,
      ...(savedApiUrl && !process.env.TRIGGERX_API_URL ? { TRIGGERX_API_URL: savedApiUrl } : {})
    }
  });

  agentProcess.stdout?.on('data', (d) => process.stdout.write(`[Agent] ${d}`));
  agentProcess.stderr?.on('data', (d) => process.stderr.write(`[Agent] ${d}`));
  agentProcess.on('exit', (code) => {
    agentProcess = null;
    if (!isQuitting && code !== 0) {
      const now = Date.now();
      if (now - lastRestartAt > 60_000) restartCount = 0;
      lastRestartAt = now;
      if (restartCount < 5) {
        restartCount += 1;
        setTimeout(() => startDesktopAgent(), 3000);
      }
    }
  });
}

async function stopDesktopAgentGracefully() {
  if (agentShutdownCompleted && !agentProcess) return;
  try {
    await callAgent('/shutdown', { method: 'POST' });
  } catch {
    // ignore if unreachable
  }
  if (agentProcess) {
    agentProcess.kill('SIGTERM');
  }
  agentShutdownCompleted = true;
}

function startStaticUiServer() {
  const distDir = getDistDir();
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const normalized = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, normalized === '/' ? 'index.html' : normalized);
      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        res.end(content);
      });
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });

    server.listen(4173, '127.0.0.1', () => {
      uiServer = server;
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

async function createWindow() {
  const iconFile = getIconPath();
  const startHidden = process.argv.includes('--hidden');
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    show: !startHidden,
    backgroundColor: '#0A0909',
    title: 'TriggerX — AI Automation Assistant',
    ...(iconFile ? { icon: iconFile } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const isDev = process.env.NODE_ENV === 'development' && !app.isPackaged;
  const targetUrl = isDev
    ? (process.env.TRIGGERX_UI_URL || 'http://localhost:5173')
    : await startStaticUiServer();

  await mainWindow.loadURL(targetUrl);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function readAgentIpcSecret() {
  try {
    const secretFile = path.join(app.getPath('userData'), 'ipc.secret');
    if (!fs.existsSync(secretFile)) return '';
    return fs.readFileSync(secretFile, 'utf8').trim();
  } catch {
    return '';
  }
}

async function callAgent(endpoint, options = {}) {
  try {
    const method = String(options.method || 'GET').toUpperCase();
    const bodyText = typeof options.body === 'string' ? options.body : '';
    const authHeaders = {};
    if (method !== 'GET' && method !== 'HEAD') {
      const ipcSecret = readAgentIpcSecret();
      if (ipcSecret) {
        const ts = String(Date.now());
        const nonce = crypto.randomBytes(12).toString('hex');
        const sig = crypto
          .createHmac('sha256', ipcSecret)
          .update(`${ts}.${nonce}.${method}.${endpoint}.${bodyText}`)
          .digest('hex');
        authHeaders['X-TriggerX-IPC-Timestamp'] = ts;
        authHeaders['X-TriggerX-IPC-Nonce'] = nonce;
        authHeaders['X-TriggerX-IPC-Signature'] = sig;
      }
    }

    const resp = await fetch(`${AGENT_BASE}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...(options.headers || {})
      },
      signal: AbortSignal.timeout(10000)
    });
    return await resp.json();
  } catch {
    return { success: false, error: 'Desktop agent is not responding on local IPC port.' };
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const statusLabel = !latestAgentState.paired
    ? 'Status: Not Paired (Open Devices & Apps)'
    : latestAgentState.connectedToBackend
      ? 'Status: Online & Synced'
      : 'Status: Paired (Backend Offline — Local Rules Active)';

  const openAtLogin = app.getLoginItemSettings().openAtLogin;
  const paused = Boolean(latestAgentState.monitorPaused || latestAgentState.globalPaused);

  const contextMenu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { type: 'separator' },
    { label: 'Open TriggerX Dashboard', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    {
      label: paused ? 'Resume Background Monitoring' : 'Pause Background Monitoring',
      click: async () => {
        await callAgent('/pause', { method: 'POST', body: JSON.stringify({ paused: !paused }) });
        await refreshTrayState();
      }
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: Boolean(item.checked), args: ['--hidden'] });
        rebuildTrayMenu();
      }
    },
    {
      label: 'Open Logs Folder',
      click: () => {
        const dir = latestAgentState.logsDir || path.join(app.getPath('userData'), 'logs');
        fs.mkdirSync(dir, { recursive: true });
        void shell.openPath(dir);
      }
    },
    { type: 'separator' },
    {
      label: 'Quit TriggerX (Stops Background Agent)',
      click: async () => {
        isQuitting = true;
        await stopDesktopAgentGracefully();
        app.quit();
      }
    }
  ]);

  tray.setToolTip(`TriggerX — ${statusLabel}`);
  tray.setContextMenu(contextMenu);
}

async function refreshTrayState() {
  const res = await callAgent('/status');
  if (res?.success && res.data) {
    latestAgentState = res.data;
  }
  rebuildTrayMenu();
}

function createTray() {
  const iconFile = getIconPath();
  const icon = iconFile ? nativeImage.createFromPath(iconFile) : nativeImage.createEmpty();
  tray = new Tray(icon);
  rebuildTrayMenu();
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
  statusPollTimer = setInterval(() => {
    void refreshTrayState();
  }, 5000);
}

ipcMain.handle('triggerx:get-agent-status', async () => callAgent('/status'));
ipcMain.handle('triggerx:pair-agent', async (_event, payload) =>
  callAgent('/pair', { method: 'POST', body: JSON.stringify(payload || {}) })
);
ipcMain.handle('triggerx:pair-agent-code', async (_event, payload) =>
  callAgent('/pair-code', { method: 'POST', body: JSON.stringify(payload || {}) })
);
ipcMain.handle('triggerx:unpair-agent', async () => callAgent('/unpair', { method: 'POST' }));
ipcMain.handle('triggerx:toggle-pause', async (_event, paused) => {
  const out = await callAgent('/pause', { method: 'POST', body: JSON.stringify({ paused }) });
  void refreshTrayState();
  return out;
});
ipcMain.handle('triggerx:get-auto-launch', () => ({ openAtLogin: app.getLoginItemSettings().openAtLogin }));
ipcMain.handle('triggerx:set-auto-launch', (_event, enable) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enable), args: ['--hidden'] });
  rebuildTrayMenu();
  return { openAtLogin: app.getLoginItemSettings().openAtLogin };
});
ipcMain.handle('triggerx:get-server-url', () => ({
  apiUrl: readRuntimeServerUrl()
}));
ipcMain.handle('triggerx:set-server-url', async (_event, rawUrl) => {
  try {
    const clean = writeRuntimeServerUrl(rawUrl || '');
    if (clean) {
      await callAgent('/config', { method: 'POST', body: JSON.stringify({ apiUrl: clean }) });
    }
    return { success: true, apiUrl: clean };
  } catch (err) {
    return { success: false, error: err?.message || 'Invalid server URL.' };
  }
});
ipcMain.handle('triggerx:open-logs-folder', () => {
  const dir = latestAgentState.logsDir || path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
});

function getSessionFilePath() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'session.bin');
}

ipcMain.handle('triggerx:get-session-token', () => {
  try {
    const file = getSessionFilePath();
    if (!fs.existsSync(file) || !safeStorage.isEncryptionAvailable()) return null;
    const raw = fs.readFileSync(file);
    return safeStorage.decryptString(raw) || null;
  } catch {
    return null;
  }
});

ipcMain.handle('triggerx:set-session-token', (_event, token) => {
  try {
    const file = getSessionFilePath();
    if (!token || typeof token !== 'string' || !token.trim()) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return { saved: false };
    }
    if (!safeStorage.isEncryptionAvailable()) return { saved: false };
    const encrypted = safeStorage.encryptString(token.trim());
    fs.writeFileSync(file, encrypted, { mode: 0o600 });
    return { saved: true };
  } catch {
    return { saved: false };
  }
});

ipcMain.handle('triggerx:clear-session-token', () => {
  try {
    const file = getSessionFilePath();
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore
  }
  return { cleared: true };
});

app.whenReady().then(async () => {
  startDesktopAgent();
  await createWindow();
  createTray();
  void refreshTrayState();
});

app.on('before-quit', (event) => {
  isQuitting = true;
  if (statusPollTimer) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
  try { session.defaultSession.flushStorageData(); } catch {}
  uiServer?.close();
  uiServer = null;
  if (!agentShutdownCompleted && agentProcess) {
    event.preventDefault();
    void stopDesktopAgentGracefully().finally(() => {
      app.quit();
    });
  }
});
