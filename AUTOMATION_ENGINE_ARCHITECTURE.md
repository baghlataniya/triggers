# TriggerX Phase 2 — Intelligent Automation Engine Architecture (`AUTOMATION_ENGINE_ARCHITECTURE.md`)

---

## 1. End-to-End Event-to-Action Pipeline

TriggerX processes OS, calendar, webhook, manual, and scheduled events through one unified, database-backed pipeline without duplicate engines:

```
Windows Desktop Agent (desktop-agent/src/osMonitor.js)
  ├─ Persistent PowerShell Win32 sensor worker (GetForegroundWindow, GetWindowText, GetLastInputInfo, PowerStatus, Get-Process)
  ├─ Network & Wi-Fi monitor (os.networkInterfaces + netsh wlan show interfaces)
  ├─ Docker & Idle telemetry
  └─ Emits events over POST /api/triggers/events OR Socket.IO ("agent:event")
          │
          ▼
Central Event Processor (backend/src/services/eventProcessor.js)
  1. Authenticate & identify userId + deviceId (JWT session OR X-TriggerX-Agent-Token / Socket.IO auth)
  2. Normalize trigger aliases (battery_low/battery_changed -> battery_threshold, network_connected -> network_changed, etc.)
  3. Validate event payload safely (validateIncomingEvent)
  4. Prevent recursive trigger loops (MAX_TRIGGER_CHAIN_DEPTH = 3 & 6s recentDispatchedTargets suppression)
  5. Record TriggerEvent in MongoDB with unique compound index (userId, source, deviceId, eventId) for duplicate prevention
  6. Query matching Automation documents (enabled: true, paused: false, priority desc)
  7. Evaluate target matching (exact, executable, contains), device scope, AND/OR conditions + conditionGroups, and executionLimit (maxPerHour, maxPerDay, maxTotal)
          │
          ▼
Execution Engine (backend/src/services/executionEngine.js)
  1. Enforce globalPaused, automation.enabled, automation.paused, cooldownSeconds
  2. Create persistent Execution doc with unique activeKey lock (unless allowConcurrent: true)
  3. Execute actions sequentially sorted by order (pre-step delayMs, step-level condition, retries up to 3x, onError stop|continue)
  4. Dispatch OS-level actions to online Windows Desktop Agent (agentBridge.js -> Socket.IO "agent:execute_action")
  5. Wait for OS Agent "agent:action_result" confirmation before marking step success
  6. Persist actionResults[] (actionId, type, status, attempts, startedAt, completedAt, durationMs, result, error), logs[], Activity projection, Notification, Web Push, and realtime Socket.IO events
```

---

## 2. Core Components & Responsibilities

### A. Central Event Processing Engine ([eventProcessor.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/eventProcessor.js), [TriggerEvent.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/models/TriggerEvent.js))
- Single intake entrypoint `processTriggerEvent()` shared by HTTP (`POST /api/triggers/events` in `triggerController.js`) and Socket.IO (`agent:event` in `realtime.js`).
- **Duplicate Protection:** Unique MongoDB index `{ userId, source, deviceId, eventId }` in `TriggerEvent` + `Execution.dedupeKey` guarantee repeated deliveries never produce duplicate runs.
- **Recursive Loop Prevention:** `recordDispatchedOsTarget()` caches apps/files/URLs launched by TriggerX for 6 seconds with `chainDepth`; re-entrant self-triggers from the same automation are blocked (`status: 'loop_prevented'`) and cross-automation chains stop at `MAX_TRIGGER_CHAIN_DEPTH = 3`.

### B. Trigger & Condition Matching ([conditionEvaluator.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/conditionEvaluator.js), [Automation.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/models/Automation.js))
- **Application Matching:** Supports `matchMode: 'exact' | 'executable' | 'contains'` and optional `executable` / `processName` matching (stripping `.exe` cleanly).
- **Boolean Logic:** Top-level `conditionLogic: 'AND' | 'OR'` plus optional nested `conditionGroups` (`[{ logic: 'AND' | 'OR', conditions }]`).
- **Context Namespace:** `battery.level`, `battery.charging`, `network.online`, `network.wifiSsid`, `app.name`, `app.processName`, `app.executable`, `app.windowTitle`, `device.id`, `device.platform`, `docker.running`, `time.hour`, `time.minute`, `day.isWeekday`, `day.isWeekend`, `lastAction.status`, `lastAction.isRunning`, `settings.globalPaused`.

### C. Workflow Execution Engine & Safeguards ([executionEngine.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/executionEngine.js), [actionExecutor.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/actionExecutor.js))
- **Sequential & Dependency-Aware:** Actions run strictly in ascending `order`; action `N+1` starts only after action `N` reaches terminal status (`success`, `skipped`, or non-fatal `failed` with `onError: 'continue'`). When `onError: 'stop'` fails, downstream actions are marked `skipped`.
- **Single-Instance Concurrency Lock:** `Execution.activeKey` defaults to `automationId` unless `automation.allowConcurrent === true`.
- **Crash Recovery Without Blind Replay:** On backend bootstrap, `recoverInterruptedExecutions({ startup: true })` marks any stranded `pending` or `running` execution as `failed` (`"Execution was interrupted by a server restart."`) and clears `activeKey`, releasing locks without re-executing side-effecting OS actions.
- **Retry & Cancellation:** Eligible `failed` or `cancelled` workflows can be retried explicitly via `POST /api/executions/:id/retry` (recording `retriedFromExecutionId`), and in-flight workflows abort cleanly via `AbortController` + `agent:cancel_action`.

### D. Multi-Socket Agent Bridge ([agentBridge.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/agentBridge.js), [realtime.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/realtime.js))
- Maintains a socket pool `Map<socketId, Socket>` per `${userId}:${deviceId}` so auxiliary event sockets (`auth.executor === false`) or reconnecting sockets never orphan or prematurely mark an active daemon offline.
- Socket listeners (`agent:action_result`, `agent:event`, `agent:heartbeat`, `disconnect`) are attached synchronously before async database updates.

### E. Persistent Scheduler ([scheduler.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/backend/src/services/scheduler.js))
- Supports **one-time** (`scheduleType: 'once'`, `runAt`), **daily**, **weekdays**, **weekly**, and **5-field cron** triggers with IANA timezones, `startDate`/`endDate` windows, and `scheduleEnabled`.
- Persists `scheduleState.lastFiredAt`, `scheduleState.lastMinuteKey`, `scheduleState.nextRunAt`, and `scheduleState.completedOnce` in MongoDB so schedules survive backend restarts without duplicate firing.

### F. Offline Resilience ([offlineEngine.js](file:///c:/Users/yasht/Downloads/TriggerX-project%20(2)%20(1)/TriggerX-project/desktop-agent/src/offlineEngine.js))
- While disconnected from the backend, `desktop-agent` evaluates cached rules (`rules-cache.json`) including `conditionLogic`, `conditionGroups`, `cooldownSeconds`, and queues completed execution logs to `offline-queue.json` for idempotent sync (`offline:${deviceId}:${offlineEventId}`) on reconnect.
