# TriggerX — Prioritized Implementation Roadmap

This roadmap transforms the audited Phase 2 web application into a production-quality, OS-integrated desktop automation assistant while preserving the existing React + Express + MongoDB architecture and Niva obsidian/warm-peach design system.

---

## Priority 0 — Environment, Cleanup & Core Engine Foundation
1. Clean up duplicate/dead code (`WebPushSubscription.js`, unused imports/lint warnings, regex escaping in search queries, rate limiting).
2. Extend `UserSettings` & `User` security model:
   - Global **Automation Pause** switch & **Emergency Stop** endpoint (`POST /api/system/emergency-stop` & `POST /api/system/resume`).
   - Action allowlists, sensitive-action consent tracking, and `AuditLog` persistence.
3. Upgrade `Automation` schema & `executionEngine.js`:
   - Support expanded trigger types: `time_based`, `application_opened`, `application_closed`, `application_focused`, `battery_threshold`, `battery_charging`, `network_changed`, `network_disconnected`, `wifi_connected`, `calendar_approaching`, `system_startup`, `user_idle`, `system_lock`, `manual`, `webhook`, `custom_event`.
   - Support trigger `priority`, `cooldownSeconds`, `lastTriggeredAt`, `errorState`.
   - Support condition evaluation (`conditions[]` with `equals`, `not_equals`, `contains`, `greater_than`, `less_than`, `is_present`, `regex`).
   - Support workflow action steps: `open_url`, `open_app`, `close_app`, `open_folder`, `open_file`, `focus_mode`, `show_notification`, `send_email`, `http_request`, `docker_control`, `wait_for_port`, `delay`, `shell_command` (strictly allowlisted + consent-gated), and conditional `if_condition` / `else` branching + safe `retryCount` / `retryDelayMs`.

## Priority 1 — Real Windows OS Integration Layer & Desktop Agent
1. Create `desktop-agent/` (standalone background Node.js OS daemon with WebSocket/HTTP bridge to the Express backend + local IPC/control API, and optional system-tray / Electron desktop launcher):
   - **OS Sensors (Event-Driven + Adaptive Watchers)**:
     - Running process watcher (`application_opened`, `application_closed`) & foreground window watcher (`application_focused`, meeting detection for Zoom/Teams/Google Meet/Webex, IDE detection for VS Code/IntelliJ/PyCharm).
     - Battery & charging state monitor (`SystemInformation.PowerStatus` on Windows, `upower`/`/sys/class/power_supply` on Linux, `pmset` on macOS).
     - Network & Wi-Fi SSID monitor (`netsh wlan show interfaces` + `os.networkInterfaces()`).
     - User idle monitor (`GetLastInputInfo` Win32 API) and lock/unlock monitor (`LogonUI.exe` / session state).
     - Calendar ICS / local event monitor (`calendar_approaching`) & system startup event (`system_startup`).
   - **OS Action Executors (Real Execution, No Shell Injection)**:
     - Configurable App Registry with auto-discovery (VS Code, IntelliJ IDEA, Chrome, Edge, Postman, Docker Desktop, Slack, Zoom) + user-defined overrides.
     - Real `open_app`, `close_app` (consent-gated), `open_url`, `open_folder`, `open_file`.
     - Real `docker_control` (check Docker daemon, start Docker Desktop, start/stop containers, health check) & `wait_for_port`.
     - Real `focus_mode` (Windows Focus Assist / power-saver or DND state + in-app mute).
     - Real `show_notification` (native Windows Toast / `NotifyIcon` balloon in addition to in-app + Web Push).
     - Strictly allowlisted & consent-gated `shell_command`.
   - **Offline Queue & Resilience**:
     - Cache active automations locally so local triggers continue executing even when internet/backend is temporarily offline, then sync execution logs when reconnected.
2. Add Electron Desktop Wrapper (`electron/`) for packaging TriggerX as a real desktop application with background tray icon, auto-launch support, and secure `contextIsolation` preload IPC bridge.

## Priority 2 — Backend Device Sync, AI Assistant, Pattern Engine & Analytics
1. **Device Registration & Cross-Device Sync (`Device.js`, `deviceController.js`)**:
   - Register desktop/browser devices with unique device IDs, OS metadata, last heartbeat, capabilities, and machine-local app path overrides.
   - Sync automations across devices with `updatedAt` version/conflict metadata and offline queue reconciliation.
   - Real-time agent telemetry dispatched to frontend (replacing fake `/tmp/triggerx.sock` / `#8491`).
2. **Real AI Natural Language Automation (`aiService.js`, `aiController.js`)**:
   - Structured JSON parser & modifier supporting:
     - Optional OpenAI / Gemini API key (`OPENAI_API_KEY` / `GEMINI_API_KEY`) with strict JSON schema output.
     - Built-in deterministic NLP + intent/entity compiler fallback (works offline/without external API key!) handling natural language creation AND editing (`"Change the battery threshold to 15%"`, `"Don't open Postman anymore"`, `"Disable my interview automation"`, `"Only run this automation on weekdays"`).
   - Server-side schema validation, action allowlist verification, sensitive-action approval flags, and human-readable diff/preview before saving.
3. **Personalized Pattern-Detection Engine (`patternService.js`, `ActivityObservation.js`)**:
   - Privacy-conscious metadata-only tracking (app name, category, timestamp — never window contents/keystrokes/passwords).
   - Frequency, co-occurrence (e.g., VS Code + Chrome + Postman opened within 5 minutes), and time-of-day clustering to generate real recommendations.
   - User controls to toggle tracking on/off and delete all observed activity history.
4. **Real Analytics & Execution Telemetry (`analyticsController.js`)**:
   - MongoDB aggregation pipeline computing 7d/30d/90d daily/weekly time-series runs, success vs failure counts, real average latency (`durationMs`), most-used automations, and transparent estimated time saved.
5. **Calendar & Connected Apps Integration (`integrationController.js`)**:
   - Local `.ics` calendar feed / manual & URL-based ICS calendar sync for upcoming meetings/interviews (`calendar_approaching`), Docker status, and configurable desktop app paths.

## Priority 3 — Frontend Completion & Removal of All Mock Data
1. Remove hardcoded `mockData.ts` chart dependencies; wire `AutomationChart.tsx` and `InsightsPage.tsx` to real `/api/analytics` endpoints.
2. Replace fake `Sidebar.tsx` and `SettingsPage.tsx` daemon telemetry with live Desktop Agent status, device list, Emergency Stop / Global Pause bar in `Topbar.tsx` / `Sidebar.tsx`.
3. Upgrade `CreateAutomationModal.tsx` with full trigger types, condition builder, delays, retries, error handling (`stop` vs `continue`), and permission indicators.
4. Upgrade `AssistantPage.tsx` to call `/api/ai/interpret` and `/api/ai/apply` with real previews, sensitive-action consent checkboxes, and natural-language editing of existing automations.
5. Upgrade `AISuggestion.tsx` to show live recommendations from `/api/patterns/recommendations` with Accept / Dismiss and tracking privacy link.
6. Add Connected Apps & Devices management UI (or tab/page `/devices` and `/integrations`) and Security Audit Log viewer in Settings.

## Priority 4 — End-to-End Testing, Verification & Documentation
1. Expand automated test suite covering backend API, execution engine (conditions, retries, branching, cooldowns, emergency stop), AI NLP create/edit, pattern detection, device sync, and real OS integration checks.
2. Verify `npm run build`, `npm run lint`, backend E2E suite, desktop agent tests, and all 8 acceptance scenarios.
3. Produce complete documentation: `README.md`, `PROJECT_AUDIT.md`, `IMPLEMENTATION_ROADMAP.md`, `ARCHITECTURE.md`, `OS_INTEGRATION.md`, `API_DOCUMENTATION.md`, `TEST_REPORT.md`, `.env.example`.
