# TriggerX — AI-Powered Context-Aware Desktop Automation Assistant

**Release `v1.0.0`** — Full-stack desktop automation suite combining a **React 19 + TypeScript + Vite** dashboard, an **Electron Windows Desktop Shell + System Tray**, a **Node.js Windows OS Integration Agent (`desktop-agent/`)**, and a **Node.js + Express + MongoDB + Socket.IO** backend engine.

---

## Architecture Overview

```
TriggerX-project/
├── electron/                 # Windows Desktop App Shell (Tray, Single-Instance, Auto-Launch, Preload IPC)
├── desktop-agent/            # Node.js OS Daemon (Win32 Sensors, Safe Actions, DPAPI Storage, Offline Queue)
├── src/                      # React 19 Frontend Dashboard (Overview, Automations, Insights, Activity, Assistant, Devices, Settings)
├── backend/                  # Express + Mongoose + Socket.IO + Cron API, AI Assistant & Pattern Learning Engine
├── WINDOWS_USER_GUIDE.md     # End-user Windows installation, pairing & troubleshooting guide
├── RELEASE_NOTES_v1.0.0.md   # v1.0.0 release summary and verification scope
└── package.json              # Root scripts + electron-builder Windows NSIS packaging config
```

### Runtime Flow
1. **Desktop Shell (`electron/main.cjs`)**: Enforces single instance (`app.requestSingleInstanceLock`), embeds a local UI loopback server for built `dist/` assets, spawns `desktop-agent/src/index.js` via Electron's built-in Node runtime (`ELECTRON_RUN_AS_NODE=1`), provides system tray controls (Status, Pause/Resume, Start with Windows, Open Logs), and auto-recovers crashed agent processes.
2. **Desktop Agent (`desktop-agent/`)**: Monitors Windows process open/close/foreground changes, battery, network/Wi-Fi SSID, and idle time (`osMonitor.js`); executes allowlisted OS actions (`osActions.js`); persists DPAPI-encrypted device tokens on Windows (`%APPDATA%\TriggerX\agent-config.json`); and writes redacted logs to `%APPDATA%\TriggerX\logs\agent.log`.
3. **Backend (`backend/`)**: Validates startup environment (`src/config/env.js`), enforces JWT cookie + hashed agent token authentication (`requireAuth.js`), isolates multi-tenant MongoDB data per `userId`, compiles natural language rules (`aiService.js`), learns behavioral patterns (`patternService.js`), and routes cross-device triggers/actions over Socket.IO.

---

## Windows Desktop Installation (End Users)

1. Run the installer **`TriggerX-Setup-1.0.0.exe`** (from `release/`).
2. Choose an installation folder (or keep the default user-level directory) and finish installation.
3. Launch **TriggerX** from the Start Menu or Desktop shortcut.
4. *(Optional, before login)* Click **Configure Server URL** on the Sign In / Sign Up screen to point the app to a remote TriggerX backend (or keep the default local URL `http://localhost:5001/api`).
5. **Sign up / Sign in** on the dashboard.
6. Open **Devices & Connected Apps** and pair your PC using either **1-Click Pair This PC** (local) or a short-lived **6-Digit Pairing Code** (`POST /api/devices/pairing-code`). Your pairing token and session credentials are encrypted using Windows DPAPI / Electron `safeStorage` and stored in `%APPDATA%\TriggerX\`.
7. Optional: Enable **Start TriggerX with Windows** in **Settings** or from the TriggerX system tray icon.

---

## Development Setup & Manual Run

### Prerequisites
- **Node.js** `v18+` (verified on `v25.6.0`) and **npm** `v9+`
- **MongoDB** `v6+` (local `127.0.0.1:27017` or MongoDB Atlas SRV URI)
- **Windows 10/11** for native Win32 process/foreground/battery/Wi-Fi monitoring, DPAPI storage, and NSIS packaging

### Install & Configure
```powershell
npm install
npm --prefix backend install
npm --prefix desktop-agent install
copy backend\.env.example backend\.env
copy .env.example .env
```
Edit `backend\.env` and generate a 32+ byte `JWT_SECRET`:
```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Run All Services Locally
1. **MongoDB:**
   ```powershell
   & "C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe" --dbpath C:\data\db --bind_ip 127.0.0.1 --port 27017
   ```
2. **Backend API:** `npm run backend:start`
3. **Frontend Dashboard:** `npm run dev`
4. **Desktop App (Electron + Agent):** `npm run desktop:dev` *(or standalone agent via `npm run agent:start`)*

### Run Verification Suites
```powershell
# TypeScript build + Vite bundle + Oxlint
npm run build
npm run lint

# Backend unit & integration tests (requires local MongoDB on 127.0.0.1:27017)
node backend/test_automation_engine_unit.js
$env:PORT="5092"; node backend/test_automation_engine_e2e.js
$env:PORT="5093"; node backend/test_api_e2e.js
$env:PORT="5093"; node backend/test_phase3_e2e.js
$env:PORT="5094"; node backend/test_windows_agent_e2e.js
node backend/test_email_action.js
node backend/test_p0_p1_p2_e2e.js
```

---

## Release & Windows Installer Build

```powershell
# Build unpacked Windows directory (quick verification)
npm run desktop:dir

# Build distributable Windows NSIS installer (release/TriggerX-Setup-1.0.0.exe)
npm run desktop:build
```
The installer excludes all `.env` files, database files, and credentials; users configure their server URL before login and pair securely on first launch.

---

## Environment Configuration Reference

### Frontend (`.env`)
| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:5001/api` | Default API base URL (overridable at runtime before login in Electron & Settings) |

### Backend (`backend/.env`)
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `5001` | Express + Socket.IO listen port |
| `NODE_ENV` | Yes (prod) | `development` | Set to `production` for hardened CORS, secure cookies, and structured JSON error logs |
| `MONGODB_URI` | **Yes** | — | MongoDB connection string (`mongodb://127.0.0.1:27017/triggerx` or `mongodb+srv://...`) |
| `MONGODB_CONNECT_TIMEOUT_MS` | No | `15000` | MongoDB connection/socket selection timeout in ms |
| `JWT_SECRET` | **Yes** | — | 32+ byte random signing secret (placeholder values rejected on boot) |
| `JWT_EXPIRES_IN` | No | `1d` | JWT session duration |
| `CLIENT_URL` | **Yes (prod)** | `http://localhost:5173` | Primary allowed frontend origin |
| `CORS_ORIGINS` | No | — | Comma-separated additional allowed HTTPS origins (wildcard `*` rejected in prod) |
| `ALLOW_VERCEL_PREVIEWS` | No | `false` | Set `true` only if `*.vercel.app` preview URLs should be allowed in CORS |
| `TRUST_PROXY` | Recommended | `false` | Set `true` behind Render, Railway, Nginx, Caddy, or Cloudflare so `req.ip` & cookies stay accurate |
| `COOKIE_SECURE` | No | `true` in prod | Override cookie `Secure` flag (`true`/`false`) |
| `COOKIE_SAME_SITE` | No | `lax` | Cookie `SameSite` policy (`lax`, `strict`, `none` for cross-origin HTTPS) |
| `EMAIL_PROVIDER` | No | `auto` | Email provider mode (`auto` \| `resend` \| `sendgrid` \| `smtp`) |
| `EMAIL_FROM` | If sending email | — | Verified sender address (`TriggerX <alerts@yourdomain.com>`) |
| `EMAIL_MAX_PER_MINUTE` | No | `20` | Per-user outbound email throttle per minute |
| `RESEND_API_KEY` | If Resend | — | Resend API key (kept strictly server-side) |
| `SENDGRID_API_KEY` | If SendGrid | — | SendGrid API key (kept strictly server-side) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | If SMTP | `587` / `false` | Standard SMTP server credentials (kept strictly server-side) |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | No | — | Optional LLM API keys (`GEMINI_MODEL`, `OPENAI_MODEL`); built-in NLP compiler works offline/keyless |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | No | — | Optional Web Push keys for browser push notifications |

---

## Troubleshooting

- **Desktop Agent shows Offline / Not Detected:** Ensure TriggerX was not exited from the system tray. Open the tray menu -> check status, or click **Open Logs Folder** (`%APPDATA%\TriggerX\logs\agent.log`). Verify local IPC port `5055` is not blocked by security software.
- **Wrong / Unreachable Backend Server URL:** Use **Configure Server URL** on the Login page (or **Settings -> Desktop OS Integration Agent -> Apply Server URL**) and test with `GET /api/health`.
- **Targeted workflow fails with "device offline" or "revoked":** Target device is disconnected or its token was revoked. Open **Devices & Connected Apps** -> generate a **6-Digit Pairing Code** or click **1-Click Pair This PC** / **Rotate Token**.
- **App won't launch (`Application not found`):** Open **Devices & Connected Apps -> Configure App Paths** and set the full `.exe` path (e.g., `C:\Users\<you>\AppData\Local\Programs\Microsoft VS Code\Code.exe`).
- **Send Email fails (`EMAIL_PERMISSION_DISABLED` / `EMAIL_NOT_CONFIGURED`):** Enable **Authorized Outbound Email Sending** under **Settings -> Privacy & OS Execution Permissions**, click **Save Changes**, grant explicit step consent on the action, and ensure `EMAIL_FROM` + provider credentials are set in `backend/.env`.
- **Sensitive action blocked (`consent required` / `command blocked`):** Approve sensitive action consent in the automation editor, enable the required permission under **Settings -> Privacy & OS Execution Permissions**, and ensure shell commands match the allowlist.
- **MongoDB connection failure at startup:** Ensure `mongod` is running locally (`127.0.0.1:27017`) or verify `MONGODB_URI` & network access list if using Atlas. Check `GET /api/ready` for live DB readiness.
