# TriggerX — REST & Realtime API Documentation

**Base URL:** `http://localhost:5001/api`  
**Authentication:** `HttpOnly` JWT Cookie (`triggerx_session`), `Authorization: Bearer <JWT>`, or Desktop Agent headers (`X-TriggerX-Device-Id` + `X-TriggerX-Agent-Token`).

---

## 1. Health & Auth
- `GET /api/health` — Returns API status, MongoDB connectivity, and uptime.
- `POST /api/auth/signup` — Create account (`fullName`, `email`, `password`, `confirmPassword`).
- `POST /api/auth/login` — Authenticate and set session cookie.
- `GET /api/auth/me` — Return current authenticated user.
- `POST /api/auth/logout` — Clear session cookie and revoke current token `jti`.
- `POST /api/auth/logout-all` — Increment user `tokenVersion` to invalidate all active web JWT sessions.

## 2. Automations & Executions
- `GET /api/automations` — List user automations (`search`, `enabled`, `triggerType`, `category`, `page`, `limit`).
- `GET /api/automations/:id` — Get single automation.
- `POST /api/automations` — Create automation (supports 17 trigger types, `conditions[]`, `conditionGroups[]`, `priority`, `cooldownSeconds`, `estimatedMinutesSaved`, `deviceId`, `deviceRoutingMode`, and 15 action types with `delayMs`, `retryCount`, `onError`, `consentGranted`).
- `PATCH /api/automations/:id` — Update automation (increments `syncVersion`).
- `DELETE /api/automations/:id` — Delete automation (preserves activity logs).
- `POST /api/automations/:id/run` — Queue manual execution (`202 Accepted`).
- `GET /api/executions/stats` — Aggregated run counts, average duration (`avgDurationMs`), and success rate.
- `GET /api/executions/:id` — Inspect live execution status, `actionResults`, and `logs`.
- `POST /api/executions/:id/cancel` — Cancel pending or running execution.

## 3. Triggers & Webhooks
- `POST /api/triggers/events` — Submit browser or Desktop Agent OS trigger event (`triggerType`, `eventId`, `deviceId`, `event`). Auth via session cookie or Agent Token headers.
- `POST /api/webhooks/automations/:id` — Secret-authenticated inbound webhook (`X-TriggerX-Webhook-Secret`, `X-Webhook-Event-Id`).

## 4. AI Natural Language Automation
- `POST /api/ai/interpret` — Body: `{ prompt }`. Parses natural-language creation or modification requests into a schema-validated `proposedAutomation`, `intent` (`create` | `edit`), `changes[]`, `requiresApproval`, and `sensitiveActions[]`.
- `POST /api/ai/apply` — Body: `{ intent, targetAutomationId, proposedAutomation, approveSensitiveActions }`. Enforces explicit `403 CONSENT_REQUIRED` if sensitive actions are unapproved, then saves/updates the automation in MongoDB.

## 5. Pattern Detection & Recommendations
- `GET /api/patterns/recommendations` — Analyzes `ActivityObservation` metadata and returns pending recommendations (`sequence`, `time_habit`, `frequent_app`).
- `POST /api/patterns/observations` — Record metadata-only activity observation (`eventType`, `appName`, `category`).
- `POST /api/patterns/recommendations/:id/accept` — Creates the recommended automation and marks it `accepted`.
- `POST /api/patterns/recommendations/:id/dismiss` — Dismisses a recommendation.
- `DELETE /api/patterns/history` — Clears all activity observations and pending recommendations for the user.

## 6. Analytics & Activity
- `GET /api/analytics?range=7d|30d|90d` — Returns real time-series execution counts, average latency, transparent estimated time saved, and top automations leaderboard.
- `GET /api/activity` / `GET /api/activity/:id` — Paginated audit history and step traces.

## 7. Devices & Cross-Device Synchronization
- `GET /api/devices` — List registered devices and live telemetry.
- `POST /api/devices/register` — Register a desktop device and issue a one-time `agentToken`.
- `POST /api/devices/pairing-code` — Generate a single-use, 5-minute 6-digit pairing code (HMAC-hashed at rest).
- `POST /api/devices/claim-code` — Exchange a 6-digit pairing code for device credentials (rate-limited).
- `PATCH /api/devices/:deviceId` — Update device name or machine-local `appPaths`.
- `POST /api/devices/:deviceId/revoke` — Revoke device token and disconnect active Socket.IO agent sessions.
- `POST /api/devices/:deviceId/rotate-token` — Issue a fresh `agentToken` and force reconnection.
- `DELETE /api/devices/:deviceId` — Unpair and remove device.
- `POST /api/devices/:deviceId/sync` — Synchronizes automations/settings and ingests offline queued executions (`offlineExecutions[]`) and `ruleUpdates[]` with `syncVersion` conflict detection.
- `POST /api/devices/:deviceId/action-result` — HTTP fallback to resolve pending OS action dispatches.

## 8. System Controls, Integrations, Contact, Security Audit & Calendar
- `GET /api/system/integrations` — Safe readiness status for Email, AI provider, and Web Push (exposes zero secrets).
- `POST /api/system/email/test` — Send a rate-limited verification test email (requires `permissions.emailSending === true`).
- `POST /api/system/contact` — Persist a landing-page inquiry in `ContactMessage`.
- `POST /api/system/emergency-stop` — Sets `globalPaused=true`, aborts all active executions, notifies Desktop Agents, and writes an `AuditLog`.
- `POST /api/system/pause` — Body: `{ paused: boolean }`. Toggles global execution pause.
- `GET /api/system/audit-logs` — List recent security & control `AuditLog` entries.
- `GET /api/system/calendar` — Fetch user's calendar events and ICS feed URL.
- `POST /api/system/calendar/events` — Add a calendar event (`title`, `startTime`, `meetingUrl`, `tags`).
- `DELETE /api/system/calendar/events/:eventId` — Remove a calendar event.
- `POST /api/system/calendar/sync-ics` — Import `.ics` feed text or URL.

## 9. Notifications, Push & Settings
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`, `DELETE /api/notifications/:id`, `DELETE /api/notifications`
- `GET /api/push/config`, `POST /api/push/subscriptions`, `DELETE /api/push/subscriptions`
- `GET /api/settings`, `PATCH /api/settings`
