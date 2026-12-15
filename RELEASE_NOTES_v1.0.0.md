# TriggerX v1.0.0 Release Notes

**Release Date:** 2026-12-07

## Highlights (Phases 1–7 Complete)
- **Windows Desktop Installer (`TriggerX-Setup-1.0.0.exe`):** Packaged Electron + embedded Node.js runtime (`desktop-agent/`) via NSIS with Start Menu/Desktop shortcuts, uninstaller, single-instance lock, crash auto-recovery, custom app icon (`electron/icon.ico`), and Windows user-data storage (`%APPDATA%\TriggerX`).
- **1-Click Device Pairing & DPAPI Credential Protection:** Seamless local pairing between the dashboard and background agent over IPC (`http://127.0.0.1:5055` / Electron Preload bridge), encrypting tokens at rest with Windows DPAPI (`CurrentUser`) and redacting sensitive tokens from logs.
- **System Tray & User-Controlled Autostart:** Live tray status menu with **Pause/Resume Monitoring**, **Open Logs Folder**, **Quit**, and opt-in **Start with Windows** toggle.
- **Production Backend Hardening:** Startup environment validation (`backend/src/config/env.js`), strict production CORS & reverse-proxy cookie support, `/api/health` & `/api/ready` probes, rate limiting on auth/AI/webhook/device/trigger endpoints, and structured error logging.
- **Phases 2–6 Capabilities Included:** Intelligent workflow engine (triggers, AND/OR conditions, schedules, retries, limits), multi-turn context-aware AI assistant, deterministic behavioral pattern learning, multi-device cloud sync with `syncVersion` conflict handling, analytics with failure breakdown/latency charts, and preference-aware Notification Center.
