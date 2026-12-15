# TriggerX — System Architecture

## 1. High-Level Overview

TriggerX is composed of four tightly integrated layers:

```
┌──────────────────────────────────────────────────────────────────────────┐
│                     React 19 + Vite Dashboard (Web / Electron)           │
│  Overview · Automations · Activity · AI Assistant · Insights · Devices   │
└───────────────┬─────────────────────────────────────────┬────────────────┘
                │ HTTPS / REST (JWT Cookie)               │ Socket.IO
┌───────────────▼─────────────────────────────────────────▼────────────────┐
│                  Node.js + Express + Socket.IO Backend                   │
│  • Auth & Rate Limiting   • Execution Engine (Conditions/Retries/Pause)  │
│  • AI Compiler & Diff     • Pattern Engine (Metadata Co-occurrence)      │
│  • Cron & Calendar Sched  • Cross-Device Sync & Audit Log                │
└───────────────┬─────────────────────────────────────────┬────────────────┘
                │ Mongoose ODM                            │ Socket.IO Bridge
┌───────────────▼────────────────┐          ┌─────────────▼────────────────┐
│            MongoDB             │          │    Desktop OS Agent Daemon   │
│  Users, Automations, Devices,  │          │  (desktop-agent/src/index.js)│
│  Executions, Activities, Logs, │          │  • Win32/PowerShell Sensors  │
│  Observations, Recommendations │          │  • OS App/URL/Docker/Focus   │
└────────────────────────────────┘          │  • Offline Rule Cache & Queue│
                                            └──────────────────────────────┘
```

## 2. Core Components

### A. Frontend (`src/`)
- **State & Realtime Sync (`src/context/AutomationContext.tsx`)**: Maintains live automations, execution statuses, devices, notifications, and global pause state via REST + Socket.IO (`execution.updated`, `notification.created`, `device.status`, `device.telemetry`, `system.emergency_stop`, `system.pause_changed`).
- **Typed API Layer (`src/lib/api.ts`)**: Normalizes triggers/actions between backend snake_case enums and human-readable UI labels.
- **Pages**:
  - `Overview.tsx`: Live KPIs, real-data `AutomationChart`, `AutomationList`, `RecentActivity`, and pattern-based `AISuggestion`.
  - `AutomationsPage.tsx`: Filterable grid/list manager + `CreateAutomationModal.tsx` (16 trigger types, conditions, delays, retries, `onError`, consent gates).
  - `AssistantPage.tsx`: Real backend AI NLP compiler & modifier (`/api/ai/interpret`, `/api/ai/apply`) with schema validation and sensitive-action consent checkboxes.
  - `InsightsPage.tsx`: Real MongoDB aggregation charts (`7d`/`30d`/`90d`), measured average latency, and transparent time-saved calculations.
  - `DevicesPage.tsx`: Desktop Agent pairing tokens, live OS telemetry, and machine-local `appPaths` configuration.
  - `SettingsPage.tsx`: Global Pause, Emergency Stop, OS permissions, activity tracking privacy controls, calendar event manager, Web Push, and Security Audit Logs.

### B. Backend (`backend/src/`)
- **Execution Engine (`services/executionEngine.js`)**:
  - Enforces `globalPaused`, `enabled`, `cooldownSeconds`, and `activeKey` concurrency locking.
  - Evaluates workflow `conditions` and per-action `condition` via `services/conditionEvaluator.js`.
  - Executes steps sequentially with `delayMs`, `retryCount`, `onError` (`stop`/`continue`), `if_condition` branching, and `AbortController` cancellation.
  - Bridges OS actions to online Desktop Agents via `services/agentBridge.js`.
- **Scheduler (`services/scheduler.js`)**:
  - Runs `node-cron` jobs for `time_based` automations in each user's configured IANA timezone.
  - Evaluates `calendar_approaching` events every minute against `UserSettings.calendarEvents`.
- **AI & Pattern Engines (`services/aiService.js`, `services/patternService.js`)**:
  - `aiService.js` compiles natural-language creation & modification prompts into validated automation payloads (using optional Gemini/OpenAI keys or built-in deterministic NLP fallback).
  - `patternService.js` analyzes privacy-conscious `ActivityObservation` metadata (10-minute co-occurrence windows, hour-of-day clustering, frequency) to propose automations.

### C. Desktop OS Integration Agent (`desktop-agent/`) & Electron Shell (`electron/`)
- Runs independently of the browser tab as a background Node.js daemon (or bundled inside Electron with tray + `contextIsolation: true` preload).
- Authenticates via scoped `X-TriggerX-Agent-Token` + `X-TriggerX-Device-Id` (SHA-256 hashed in MongoDB `Device`).
- Caches synced rules locally in `~/.triggerx/rules-cache.json` and records offline executions in `~/.triggerx/offline-queue.json` for automatic synchronization when connectivity returns.

## 3. Security Model
- **Authentication**: `bcrypt` (cost 12) password hashing, `HS256` JWT in `HttpOnly`, `SameSite=Lax` cookie, plus scoped SHA-256 device tokens for Desktop Agents.
- **Injection & SSRF Protection**: Zero `shell: true` command execution; `shell_command` requires both allowlisted prefixes (`ALLOWED_SHELL_COMMAND_PREFIXES`) and explicit `consentGranted`; `http_request` blocks private/loopback IP ranges; search queries escape regex metacharacters.
- **User Control**: Global Pause, Emergency Stop, per-permission toggles (`processControl`, `docker`, `shellExecution`, `fileSystem`, `network`, `calendar`), and immutable `AuditLog` entries.
