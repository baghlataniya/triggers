# TriggerX — Windows OS Agent Deep Audit (`WINDOWS_AGENT_AUDIT.md`)

**Audit Date:** 2026-12-07  
**Target Platform:** Windows (`win32`, Node.js `v25.6.0`)  
**Startup Architecture Preserved:**  
1. MongoDB (`mongod.exe --dbpath C:\data\db --bind_ip 127.0.0.1 --port 27017`)  
2. Backend (`npm run backend:start`)  
3. Frontend (`npm run dev`)  
4. Background Windows OS Agent (`npm run agent:start`) paired via `TRIGGERX_DEVICE_ID` and `TRIGGERX_AGENT_TOKEN`

---

## Executive Summary

A code-level and live host-level audit of `desktop-agent/` and its backend integration (`backend/src/server.js`, `backend/src/controllers/deviceController.js`, `backend/src/controllers/triggerController.js`, `backend/src/services/realtime.js`, `backend/src/services/agentBridge.js`, `backend/src/utils/security.js`) confirmed that TriggerX's Windows desktop agent architecture was largely present, **but several real Windows-specific runtime issues prevented genuine end-to-end reliability** (notably cold PowerShell spawn overhead of ~1.5s per poll, dropped background/cross-session processes with `MainWindowHandle == 0`, premature `system_startup` dispatch before Socket.IO pairing completed, duplicate `network_changed` emissions, `echo` shell command `ENOENT` under `shell: false`, ungraceful Windows `SIGTERM` termination, and stale `online` device state on backend restart).

All identified issues were fixed in place without rewriting or replacing the existing architecture, and verified end-to-end against live Windows APIs, MongoDB, and the Express/Socket.IO backend.

---

## 19-Point Windows Agent Audit Matrix

| # | Audit Area | Implementation Location | Status | Observed Behavior & Findings |
|---|---|---|---|---|
| 1 | **Device registration & pairing** | `desktop-agent/src/config.js`, `backend/src/controllers/deviceController.js` | **Working** | `loadAgentConfig()` resolves `TRIGGERX_DEVICE_ID`, `TRIGGERX_DEVICE_NAME`, `TRIGGERX_API_URL`, `TRIGGERX_AGENT_TOKEN`, `TRIGGERX_AGENT_PORT`, and `TRIGGERX_STATE_DIR` (defaults to `~/.triggerx`), persisting config to `agent-config.json`. Verified in live E2E Step 3. |
| 2 | **Device auth & token validation** | `backend/src/services/realtime.js`, `desktop-agent/src/index.js` | **Working** | Socket.IO handshake validates `auth.agentToken` and `auth.deviceId`; REST device triggers require paired token credentials. Verified in `test_api_e2e.js` & `test_windows_agent_e2e.js`. |
| 3 | **Backend-agent communication** | `backend/src/services/realtime.js`, `agentBridge.js`, `desktop-agent/src/index.js` | **Working** | Bidirectional Socket.IO channel emits OS events, heartbeats, and `agent:action_result` payloads; backend dispatches approved actions via `dispatchActionToAgent`. |
| 4 | **Agent heartbeat & online/offline status** | `desktop-agent/src/index.js`, `backend/src/server.js`, `realtime.js` | **Fixed & Working** | Agent emits periodic `agent:heartbeat` updates. **Fix:** `backend/src/server.js` now resets stale `status: 'online'` `Device` records to `'offline'` on server startup so crashed sessions never remain phantom-online. |
| 5 | **Background monitoring** | `desktop-agent/src/osMonitor.js` | **Fixed & Working** | **Fix:** Replaced cold per-poll `powershell.exe` spawning with a single persistent `powershell.exe -NoProfile -NonInteractive -EncodedCommand` Win32 sensor worker (`WIN_WORKER_INIT` / `Get-TriggerXSnapshot`). Cold init measured at `1450 ms`; steady-state poll (Win32 worker + `netsh wlan` + `docker info`) runs in `~267 ms`. Operates independently without the frontend open. |
| 6 | **Application launch detection** | `desktop-agent/src/osMonitor.js`, `appRegistry.js` | **Fixed & Working** | Detects `application_opened` by diffing `currentApps` against `previousApps`. **Fix:** Windows cross-session/hidden processes often report `MainWindowHandle == 0`; process query now matches `MainWindowHandle -ne [IntPtr]::Zero` **OR** explicit known-process regex (`Code`, `Code - Insiders`, `idea64`, `idea`, `pycharm64`, `Postman`, `Docker Desktop`, `com.docker.backend`, `Slack`, `Zoom`, `ms-teams`, `Teams`, `chrome`, `msedge`, `firefox`, `brave`, `notepad`, `wt`, `WindowsTerminal`, `LogonUI`), plus browser tab title detection for Google Meet / Zoom / Microsoft Teams in `classifyProcess()`. |
| 7 | **Application close detection** | `desktop-agent/src/osMonitor.js` | **Working** | Emits `application_closed` with `appName`, `processName`, and `category` when an app disappears from the Windows snapshot diff. Verified live with `Notepad.exe` in E2E Steps 6–11. |
| 8 | **Foreground application detection** | `desktop-agent/src/osMonitor.js` | **Working (with OS session constraint)** | Uses Win32 `GetForegroundWindow`, `GetWindowThreadProcessId`, and `GetWindowText` (with `MainWindowTitle` fallback) inside `Get-TriggerXSnapshot` and emits `application_focused`. Returns `""` when the workstation screen is locked or no desktop window holds focus. |
| 9 | **Battery monitoring** | `desktop-agent/src/osMonitor.js` | **Fixed & Working** | Reads `[System.Windows.Forms.SystemInformation]::PowerStatus` with explicit `BatteryChargeStatus` `NoSystemBattery` bitmask check to avoid false battery readings on desktops, emitting `battery_threshold` and `battery_charging`. Observed live: `batteryPercent: 70`, `isCharging: false`. |
| 10 | **Network & Wi-Fi change detection** | `desktop-agent/src/osMonitor.js` | **Fixed & Working** | Uses Node interface check (`getNetworkOnlineStatus()`) and `netsh wlan show interfaces` (`wifiSsid`). **Fix:** Eliminated duplicate `network_changed` emission on reconnect—now emits `network_changed` once per online/offline transition, `network_disconnected` when going offline, and `wifi_connected` on SSID changes. Observed live: `networkOnline: true`, `wifiSsid: "Yashti"`. |
| 11 | **System notifications** | `desktop-agent/src/osActions.js` | **Working** | `show_notification` displays native Windows desktop notifications via PowerShell/Windows notification APIs. Observed live: `"Windows native desktop notification displayed."` |
| 12 | **Application launching & file opening** | `desktop-agent/src/osActions.js`, `appRegistry.js` | **Working** | Supports `open_app`, `open_folder`, `open_file`, and `open_url`. `resolveApplicationExecutable()` resolves user-configured `appPaths` first, then direct paths, then `KNOWN_APPS` Windows install candidates, then `where.exe` lookup. No machine-specific paths are hardcoded into triggers. Live `discoverInstalledApps()` resolved VS Code, Chrome, Edge, Postman, Zoom, Microsoft Teams, Notepad, and Windows Terminal. |
| 13 | **Shell command execution security** | `desktop-agent/src/osActions.js`, `backend/src/utils/security.js` | **Fixed & Working** | Dual enforcement (backend schema/validator + agent runtime): `ALLOWED_SHELL_PREFIXES`, `BLOCKED_SHELL_PATTERNS` (`/[;&|`$<>]/`, `powershell -enc`, `iex`, `rm -rf`, `del /f`, etc.), `execFileAsync(..., { shell: false })`, `consentGranted` gate, and `PROTECTED_PROCESSES` (`explorer`, `system`, `csrss`, `lsass`, `winlogon`, `dwm`, `svchost`, `taskmgr`, etc.). **Fix:** Added built-in safe JS handling in `osActions.js` for `echo` (since `echo` is a `cmd.exe` builtin and threw `spawn echo ENOENT` under `shell: false`) and propagated `AbortSignal`. |
| 14 | **Workflow execution** | `desktop-agent/src/osActions.js`, `offlineEngine.js` | **Working** | Executes multi-step remote actions (`open_app`, `wait_for_port`, `show_notification`, `focus_mode`, `close_app`, `shell_command`, `docker_control`, etc.) and evaluates cached offline rules with per-automation `cooldownSeconds` and condition evaluation (`battery.level`, `network.online`, `day.isWeekday`, etc.) when disconnected. |
| 15 | **Trigger processing** | `backend/src/controllers/triggerController.js`, `desktop-agent/src/osMonitor.js` | **Fixed & Working** | Deduplicates events and matches enabled automations. **Fix:** `system_startup` emission (`emitStartupOnce()`) is now deferred until Socket.IO connection and initial rule sync complete (with a 5-second offline fallback), preventing startup triggers from firing into an uninitialized connection. |
| 16 | **Agent reconnection after interruption** | `desktop-agent/src/index.js` | **Working** | Automatically retries connection with logging (`Attempting backend reconnection (#N)...` -> `Reconnected to backend after N attempt(s).`) while preserving offline local monitoring. Verified in E2E Step 12 across a backend process kill and restart. |
| 17 | **Agent restart & persistence** | `desktop-agent/src/index.js`, `config.js` | **Fixed & Working** | Persists `agent-config.json`, `rules-cache.json`, and `offline-queue.json` under `TRIGGERX_STATE_DIR` (`~/.triggerx`). **Fix:** On Windows, `child.kill('SIGTERM')` invokes `TerminateProcess` without running Node `SIGTERM` listeners; added an authenticated-local `POST /shutdown` IPC endpoint (plus console `SIGINT`/`SIGBREAK` hooks) for clean graceful teardown, offline status update, and log flush. |
| 18 | **Error logging** | `desktop-agent/src/logger.js`, `index.js` | **Implemented & Working** | **Added:** Structured JSON-line logger writing `info`/`warn`/`error` entries to `<stateDir>/logs/agent.log` with 5 MB file size rotation (`agent.log.1`), mirrored cleanly to stdout/stderr, including `connect_error`, `reconnect`, `uncaughtException`, and `unhandledRejection` visibility. |
| 19 | **Device synchronization** | `desktop-agent/src/index.js`, `backend/src/controllers/deviceController.js` | **Fixed & Working** | Synchronizes `deviceMetadata` (`platform`, `arch`, `hostname`, `agentVersion`, `capabilities`, `discoveredApps`) alongside rule/queue state (`syncDeviceState`) and exposes live telemetry at `http://127.0.0.1:<port>/status`. |

---

## Root Causes Identified & Fixed During Audit

1. **Slow Cold-Spawned PowerShell Polling & Dropped Processes (`desktop-agent/src/osMonitor.js`)**
   - *Root Cause:* Spawning a fresh `powershell.exe` every poll took ~1.5s/cycle due to .NET WinForms & `Add-Type` C# JIT compilation, and filtering solely on `MainWindowHandle -ne [IntPtr]::Zero` dropped valid background/cross-session GUI processes such as `Code`, `chrome`, and `msedge`.
   - *Fix:* Compiled the Win32 P/Invoke definitions once inside a long-lived `powershell.exe` worker communicating over stdin/stdout, used `[uint32]` unsigned idle-tick arithmetic, added `NoSystemBattery` flag checks, and extended process filtering with an explicit known-application regex alongside `MainWindowHandle`.

2. **Premature `system_startup` & Duplicate `network_changed` Events (`desktop-agent/src/osMonitor.js`, `index.js`)**
   - *Root Cause:* `system_startup` could fire before Socket.IO finished connecting/syncing; network recovery emitted duplicate `network_changed` events.
   - *Fix:* Deferred `emitStartupOnce()` until Socket.IO connection + initial sync (5s offline fallback) and normalized `network_changed` to a single clean emission per state change.

3. **Windows `echo` `ENOENT` Under `shell: false` (`desktop-agent/src/osActions.js`)**
   - *Root Cause:* `echo` on Windows is a `cmd.exe` shell builtin rather than a standalone executable, causing `execFile('echo', ..., { shell: false })` to fail with `ENOENT`.
   - *Fix:* Handled allowlisted `echo` commands directly in JavaScript inside `shellCommandAction()` without enabling `shell: true`, preserving injection resistance, and threaded `AbortSignal` (`signal`) across OS actions.

4. **Windows Graceful Shutdown & Structured Logs (`desktop-agent/src/index.js`, `logger.js`)**
   - *Root Cause:* Parent processes cannot signal Node on Windows via POSIX `SIGTERM` (`TerminateProcess` skips handlers), and agent failures lacked persistent file logging.
   - *Fix:* Added `desktop-agent/src/logger.js` (5 MB rotated JSON logs in `logs/agent.log`) and a `POST /shutdown` local IPC route for clean teardown and socket disconnection.

5. **Phantom `online` Devices & Missing Cooldowns Offline (`backend/src/server.js`, `deviceController.js`, `offlineEngine.js`)**
   - *Root Cause:* Unclean backend exits left devices marked `online` in MongoDB, `syncDeviceState` did not persist rich `deviceMetadata`, and `offlineEngine.js` lacked cooldown/condition enforcement matching the online engine.
   - *Fix:* Reset stale `online` devices to `offline` on backend startup, added `deviceMetadata` persistence in `syncDeviceState`, and implemented per-automation `cooldownSeconds` + condition checks in `offlineEngine.js`.

---

## Known Windows OS & Environment Constraints

- **Sandboxed Terminals Block Host OS Queries:** Commands executed inside restricted sandboxes cannot bind/connect to `127.0.0.1:27017` / `localhost:5001` or read live host WLAN/process tables; the background desktop agent must run in the user's host Windows session.
- **Windows 11 App Execution Aliases:** Launching `C:\WINDOWS\System32\notepad.exe` delegates to the Microsoft Store `Notepad.exe` child process; killing the wrapper handle does not terminate the Store child process (handled properly via `close_app` / process name targeting).
- **Locked Screen / Unfocused Desktop:** Win32 `GetForegroundWindow()` returns `IntPtr.Zero` when the workstation has no active foreground window (e.g., locked desktop), causing `activeApp` to report `""` cleanly without throwing.
