const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('triggerxDesktop', {
  isDesktopApp: true,
  getAgentStatus: () => ipcRenderer.invoke('triggerx:get-agent-status'),
  pairAgent: (payload) => ipcRenderer.invoke('triggerx:pair-agent', payload),
  pairAgentWithCode: (payload) => ipcRenderer.invoke('triggerx:pair-agent-code', payload),
  unpairAgent: () => ipcRenderer.invoke('triggerx:unpair-agent'),
  togglePause: (paused) => ipcRenderer.invoke('triggerx:toggle-pause', paused),
  getAutoLaunch: () => ipcRenderer.invoke('triggerx:get-auto-launch'),
  setAutoLaunch: (enable) => ipcRenderer.invoke('triggerx:set-auto-launch', enable),
  openLogsFolder: () => ipcRenderer.invoke('triggerx:open-logs-folder'),
  getSessionToken: () => ipcRenderer.invoke('triggerx:get-session-token'),
  setSessionToken: (token) => ipcRenderer.invoke('triggerx:set-session-token', token),
  clearSessionToken: () => ipcRenderer.invoke('triggerx:clear-session-token'),
  getServerUrl: () => ipcRenderer.invoke('triggerx:get-server-url'),
  setServerUrl: (apiUrl) => ipcRenderer.invoke('triggerx:set-server-url', apiUrl)
});
