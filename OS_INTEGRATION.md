# TriggerX — Operating System Integration Guide

TriggerX separates **cloud-synced workflow definitions** (stored in MongoDB) from **machine-local OS execution** performed by `desktop-agent/`.

---

## 1. Supported OS Capabilities (Windows Verified)

| Capability | Implementation | Status |
|---|---|---|
| Application Open / Close Detection | `desktop-agent/src/osMonitor.js` (`Get-Process` windowed & known app tracking) | **IMPLEMENTED (Windows)** |
| Foreground Active Window & Meeting Detection | Win32 `user32.dll` (`GetForegroundWindow`, `GetWindowThreadProcessId`) + browser tab title inspection for Google Meet / Zoom / Teams | **IMPLEMENTED (Windows)** |
| Battery Level & Charging State | `.NET System.Windows.Forms.SystemInformation.PowerStatus` | **IMPLEMENTED (Windows)** |
| Network Online / Offline Detection | Node `os.networkInterfaces()` non-loopback IPv4 inspection | **IMPLEMENTED (Cross-Platform)** |
| Wi-Fi SSID Detection | `netsh wlan show interfaces` | **IMPLEMENTED (Windows w/ WLAN NIC)** |
| User Idle Detection | Win32 `user32.dll` `GetLastInputInfo` | **IMPLEMENTED (Windows)** |
| Screen Lock / Unlock Detection | `LogonUI.exe` session process detection | **IMPLEMENTED (Windows)** |
| Application Auto-Discovery & Launching | `desktop-agent/src/appRegistry.js` + `spawn(..., { shell: false })` | **IMPLEMENTED (Cross-Platform)** |
| Open URLs, Folders, Files | `rundll32 url.dll,FileProtocolHandler`, `explorer.exe`, `open`, `xdg-open` | **IMPLEMENTED (Cross-Platform)** |
| Docker Desktop & Container Control | `docker info`, `docker start/stop`, launching `Docker Desktop.exe` | **IMPLEMENTED (Requires Docker CLI)** |
| Database / Service TCP Readiness | `net.connect` polling (`wait_for_port`) | **IMPLEMENTED (Cross-Platform)** |
| Native Desktop Notifications | Windows `System.Windows.Forms.NotifyIcon` balloon tips + Browser Web Push | **IMPLEMENTED (Windows + Browser)** |
| Focus Mode & Power Saver | `powercfg /setactive` (Power Saver / Balanced) + TriggerX alert suppression | **IMPLEMENTED (Windows)** |
| Graceful App Close | `taskkill.exe /IM <app>.exe` (consent-gated; blocks protected system processes) | **IMPLEMENTED (Windows)** |
| Allowlisted Shell Commands | Prefix-allowlisted `execFile` (`shell: false`, blocked operators, consent-gated) | **IMPLEMENTED (Cross-Platform)** |
| Electron Tray & Auto-Launch | `electron/main.cjs` (`app.setLoginItemSettings`, `Tray`, `contextIsolation: true`) | **PARTIAL (Requires `npm install electron`)** |

---

## 2. Configurable Application Paths

TriggerX never hardcodes machine-specific user paths. On startup, `discoverInstalledApps()` scans:
1. User/device overrides stored in `Device.appPaths` (editable in the **Devices & Apps** page).
2. Standard Windows directories (`%LOCALAPPDATA%`, `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%SystemRoot%`).
3. System `PATH` via `where.exe` (Windows) or `which` (macOS/Linux).

Supported auto-discovered apps: `VS Code`, `IntelliJ IDEA`, `Chrome`, `Edge`, `Postman`, `Docker Desktop`, `Slack`, `Zoom`, `Microsoft Teams`, `Notepad`, `Windows Terminal`.

---

## 3. Known Platform & Sandbox Limitations

1. **Wi-Fi SSID (`netsh wlan show interfaces`)**: Returns an empty string on machines without a Wi-Fi adapter or when the Windows WLAN AutoConfig service (`wlansvc`) is not running (such as virtualized/sandboxed environments).
2. **Docker Control**: Requires Docker Desktop / Docker CLI to be installed on the host machine; if Docker is not installed, `docker_control` fails cleanly with a clear error message.
3. **macOS / Linux**: Application launching, URL/file opening, `wait_for_port`, `docker_control`, and `shell_command` are cross-platform. Process/foreground/battery/idle polling in `osMonitor.js` currently targets `win32` PowerShell/Win32 APIs; macOS (`osascript`/`pmset`) and Linux (`xdotool`/`upower`) sensors are not yet implemented.
4. **Electron Binary**: `electron/main.cjs` and `electron/preload.cjs` are included, while `electron` is not added as a mandatory dependency in `package.json` so the web + Node desktop agent runs without downloading large Electron binaries.
