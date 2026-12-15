# TriggerX — Supported Triggers & Workflow Action Reference (`WORKFLOW_ACTION_REFERENCE.md`)

---

## 1. Supported Trigger Events

| Trigger Type (`Automation.trigger.type`) | Accepted Aliases | Configuration Fields | Detection Source |
|---|---|---|---|
| `application_opened` | `application-opened`, `application opened` | `appName`, `executable`, `matchMode` (`contains` \| `exact` \| `executable`) | Desktop Agent Win32 worker / API |
| `application_closed` | `application-closed`, `application closed` | `appName`, `executable`, `matchMode` | Desktop Agent Win32 worker |
| `application_focused` | `application becomes active` | `appName`, `executable`, `matchMode` | Win32 `GetForegroundWindow` + `GetWindowText` |
| `application_unfocused` | `application-unfocused` | `appName`, `executable`, `matchMode` | Win32 foreground transition |
| `battery_threshold` | `battery_low`, `battery_changed` | `batteryLevel` (`5`–`95`) | Win32 `SystemInformation.PowerStatus` |
| `battery_charging` | `battery_discharging` | `chargingState` (`any` \| `charging` \| `discharging`) | Win32 `PowerLineStatus` |
| `network_changed` | `network_connected`, `network_disconnected` | `networkState` (`any` \| `online` \| `offline`), `wifiSsid` | OS interfaces + `netsh wlan show interfaces` |
| `wifi_connected` | `wifi-connected` | `wifiSsid` / `networkName` (`*` or SSID) | Windows `netsh wlan show interfaces` |
| `time_based` | `scheduled_time` | `scheduleType` (`cron` \| `once` \| `daily` \| `weekdays` \| `weekly`), `time`, `runAt`, `weekdays`, `timezone`, `startDate`, `endDate`, `scheduleEnabled` | Backend persistent scheduler (`scheduler.js`) |
| `calendar_approaching` | `calendar_event` | `minutesBefore` (`1`–`120`), `tag` | Calendar events / ICS sync |
| `system_startup` | `system-startup` | — | Emitted after OS Agent connects & syncs |
| `user_idle` | `user-idle` | `idleSeconds` | Win32 `GetLastInputInfo` |
| `system_lock` | `lock/unlock` | `lockState` (`any` \| `locked` \| `unlocked`) | Win32 `LogonUI` session detection |
| `manual` | `manual_trigger` | `shortcut` | Dashboard API `POST /api/automations/:id/run` |
| `webhook` | `webhook_trigger` | `webhookSecret` (>= 32 chars) | `POST /api/webhooks/automations/:id` |
| `workflow_failed` | `workflow-failed` | `workflowName` (optional substring filter) | Emitted when a workflow execution fails (anti-loop depth < 2) |
| `custom_event` | `custom-event` | `eventName` | Trigger API / Socket.IO `agent:event` |

---

## 2. Supported Workflow Actions

| Action Type | Execution Location | Consent Required? | Parameters & Behavior |
|---|---|---|---|
| `open_app` | Windows Desktop Agent | No (`processControl` setting checked) | Resolves executable via user `appPaths` -> direct path -> `KNOWN_APPS` -> `where.exe`; optional `configuration.projectPath` or `args`. |
| `close_app` | Windows Desktop Agent | **Yes** (`consentGranted: true`) | Terminates target process cleanly (`taskkill.exe`); blocks protected Windows processes (`explorer`, `system`, `csrss`, `lsass`, `winlogon`, `dwm`, `svchost`, `taskmgr`, etc.). |
| `check_app_running` | Windows Desktop Agent | No | Inspects live OS process list (`tasklist.exe` / `ps`) and returns `data.isRunning`, `processCount`, and `processes[]` into `lastAction` context. |
| `open_url` | Windows Desktop Agent | No | Validates `http://` or `https://` URL and opens default browser (`rundll32.exe url.dll,FileProtocolHandler`). |
| `open_folder` | Windows Desktop Agent | No (`fileSystem` setting checked) | Verifies folder exists and opens it in File Explorer (`explorer.exe`). |
| `open_file` | Windows Desktop Agent | No (`fileSystem` setting checked) | Verifies file exists and opens with default handler. |
| `docker_control` | Windows Desktop Agent | **Yes** (`consentGranted: true`, `docker` setting) | `operation`: `ensure_running` (starts Docker Desktop & waits for `docker info`), `start_container`, `stop_container` with strict `[A-Za-z0-9._-]+` container validation. |
| `wait_for_port` | Windows Desktop Agent | No | Polls TCP socket at `host:port` (e.g. `127.0.0.1:3306`) up to `timeoutMs` (max 60s) until reachable. |
| `shell_command` | Windows Desktop Agent | **Yes** (`consentGranted: true`, `shellExecution` setting) | Validated by backend & agent allowlists (`docker ps/start/stop/compose`, `git status`, `npm run `, `mvn `, `gradle `, `code `, `echo `) and executed with `shell: false`. |
| `focus_mode` | Windows Desktop Agent | No | Enables/disables Focus Mode and Power Saver power plan (`powercfg`) on Windows when requested. |
| `show_notification` | Backend + Desktop Agent | No | Saves persistent in-app notification + pushes WebSocket event; when an online OS Agent is connected, dispatches Windows native balloon/toast notification and awaits agent confirmation. |
| `delay` | Backend Engine (or Offline Agent) | No | Abortable sleep for `0`–`300000` ms. |
| `send_email` | Backend Engine | **Yes** (`consentGranted: true` + `permissions.emailSending`) | Provider-independent (`RESEND_API_KEY`, `SENDGRID_API_KEY`, or `SMTP_*` + `EMAIL_FROM`). Supports To/CC/BCC, HTML + text, `{{user.*}}`/`{{workflow.*}}`/`{{execution.*}}`/`{{timestamp}}` template variables, and retry/offline idempotency keys. |
| `http_request` | Backend Engine | No | Public HTTPS/HTTP request (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`) with SSRF protection blocking private/loopback IPs. |
| `if_condition` | Backend Engine (or Offline Agent) | Recursive | Evaluates `configuration.condition` against live runtime context (`battery.*`, `network.*`, `docker.*`, `lastAction.*`) and runs `thenActions` or `elseActions` with recursive consent validation. |

---

## 3. Lifecycle, Execution & Trigger REST Endpoints

- **Automations:** `GET/POST /api/automations`, `GET/PATCH/DELETE /api/automations/:id`, `POST /api/automations/:id/run`, `POST /api/automations/:id/enable`, `POST /api/automations/:id/disable`, `POST /api/automations/:id/pause`, `POST /api/automations/:id/resume`, `POST /api/automations/:id/duplicate`
- **Executions:** `GET /api/executions`, `GET /api/executions/stats`, `GET /api/executions/:id`, `POST /api/executions/:id/cancel`, `POST /api/executions/:id/retry`
- **Events & Safety:** `POST /api/triggers/events` (HTTP) / Socket.IO `agent:event`, `POST /api/system/emergency-stop`, `POST /api/system/pause`
