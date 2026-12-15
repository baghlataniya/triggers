# TriggerX Windows User Guide (`v1.0.0`)

## 1. Installing TriggerX on Windows
1. Double-click **`TriggerX-Setup-1.0.0.exe`**.
2. Select an installation path (per-user install, no administrator prompt required unless installing to a system directory) and complete setup.
3. Launch **TriggerX** from the Desktop shortcut or Windows Start Menu.

## 2. First-Time Setup & Pairing
1. **Configure Backend Server URL (Optional, Before Login):** On the Sign In / Sign Up screen inside the TriggerX desktop app, click **Configure Server URL** if connecting to a remote TriggerX server (defaults to `http://localhost:5001/api` locally). The URL persists across restarts in `%APPDATA%\TriggerX\runtime-config.json`.
2. **Create or Sign In to Your Account:** Sign up with your email and a strong 12+ character password (or sign in if returning).
3. **Pair This PC (1-Click or 6-Digit Pairing Code):**
   - Go to **Devices & Connected Apps**.
   - Click **1-Click Pair This PC** on the local desktop card, **OR** click **Generate 6-Digit Pairing Code** (single-use, expires in 5 minutes) and submit it in the **Pair via 6-Digit Code** control.
   - TriggerX registers your machine, encrypts your device token with Windows DPAPI (`CurrentUser`), and connects immediately.
4. **Configure App Paths & Permissions:**
   - Open **Devices -> Configure App Paths** to review auto-discovered apps (`VS Code`, `Chrome`, `IntelliJ IDEA`, `Postman`, `Docker Desktop`, etc.) or add custom `.exe` paths.
   - Open **Settings** to review **Desktop OS Integration**, **Execution Permissions** (Docker control, process control, shell allowlist, authorized email sending), and **Notification Preferences**.
   - Optionally toggle **Start TriggerX with Windows** (off by default).

## 3. Background Mode & System Tray
- Closing the TriggerX window minimizes it to the **Windows System Tray** so background triggers (`Application opened`, `Battery threshold`, `Wi-Fi connected`, schedules) continue running silently.
- Right-click the TriggerX tray icon to:
  - Inspect connection status (`Online & Synced` / `Paired (Offline)` / `Not Paired`).
  - **Pause / Resume Background Monitoring** without closing the app.
  - Toggle **Start with Windows**.
  - **Open Logs Folder** (`%APPDATA%\TriggerX\logs`).
  - **Quit TriggerX** cleanly (stops both dashboard and background OS agent).

## 4. Creating & Running Your First Automation
- Open **AI Assistant** and describe your workflow in plain English, for example:
  *"Whenever I open VS Code, show a notification 'Workspace Ready' and open Chrome."*
- Click **Review & Confirm Actions** -> **Approve & Activate**.
- Open VS Code on Windows (or click **Run** on the Automations page) and check **Execution Activity** and the **Notification Center** bell for live confirmation.

## 5. Upgrading & Uninstalling
- **Upgrade:** Run a newer `TriggerX-Setup-<version>.exe`; your user data and paired config in `%APPDATA%\TriggerX` are preserved.
- **Uninstall:** Open Windows **Settings -> Apps -> Installed apps -> TriggerX -> Uninstall** (or run the uninstaller in your install folder). To remove local agent config/logs afterward, delete `%APPDATA%\TriggerX`.
