import { randomUUID } from 'node:crypto';
import { Device } from '../models/Device.js';

const agentSockets = new Map(); // key: `${userId}:${deviceId}` -> Map<socketId, socket>
const pendingRequests = new Map(); // key: requestId -> { resolve, reject, timer }

export function registerAgentSocket(userId, deviceId, socket) {
  if (!userId || !deviceId || !socket) return;
  const key = `${userId}:${deviceId}`;
  let pool = agentSockets.get(key);
  if (!pool) {
    pool = new Map();
    agentSockets.set(key, pool);
  }
  pool.set(socket.id, socket);
}

export function unregisterAgentSocket(userId, deviceId, socketId) {
  if (!userId || !deviceId) return false;
  const key = `${userId}:${deviceId}`;
  const pool = agentSockets.get(key);
  if (!pool) return false;
  if (socketId) {
    pool.delete(socketId);
  } else {
    pool.clear();
  }
  if (pool.size === 0) {
    agentSockets.delete(key);
    return true;
  }
  for (const sock of pool.values()) {
    if (sock.connected) return false;
  }
  agentSockets.delete(key);
  return true;
}

export function listConnectedDeviceIds(userId) {
  const uid = userId?.toString();
  if (!uid) return [];
  const connected = [];
  for (const [key, pool] of agentSockets.entries()) {
    if (!key.startsWith(`${uid}:`)) continue;
    for (const sock of pool.values()) {
      if (sock.connected) {
        connected.push(key.slice(uid.length + 1));
        break;
      }
    }
  }
  return connected.sort();
}

export function getOnlineAgentSocket(userId, preferredDeviceId = null, orderedDeviceIds = []) {
  const uid = userId?.toString();
  if (!uid) return null;

  const pickConnected = (pool) => {
    if (!pool) return null;
    for (const sock of pool.values()) {
      if (sock.connected) return sock;
    }
    return null;
  };

  if (preferredDeviceId) {
    const sock = pickConnected(agentSockets.get(`${uid}:${preferredDeviceId}`));
    return sock ? { deviceId: preferredDeviceId, socket: sock } : null;
  }

  for (const candidateId of orderedDeviceIds || []) {
    if (!candidateId) continue;
    const sock = pickConnected(agentSockets.get(`${uid}:${candidateId}`));
    if (sock) return { deviceId: candidateId, socket: sock };
  }

  // Deterministic lexicographical fallback if no ordered list was supplied
  const connectedIds = listConnectedDeviceIds(uid);
  for (const deviceId of connectedIds) {
    const sock = pickConnected(agentSockets.get(`${uid}:${deviceId}`));
    if (sock) return { deviceId, socket: sock };
  }
  return null;
}

export function disconnectDeviceSockets(userId, deviceId, reason = 'Device revoked or unpaired') {
  const uid = userId?.toString();
  if (!uid || !deviceId) return 0;
  const key = `${uid}:${deviceId}`;
  const pool = agentSockets.get(key);
  if (!pool) return 0;
  let closed = 0;
  for (const sock of pool.values()) {
    try {
      sock.emit('agent:revoked', { deviceId, reason });
      sock.disconnect(true);
      closed += 1;
    } catch {
      // ignore disconnect errors
    }
  }
  agentSockets.delete(key);
  return closed;
}

export function notifyAgentsSyncRequired(userId, scope = 'all') {
  const uid = userId?.toString();
  if (!uid) return 0;
  let count = 0;
  for (const [key, pool] of agentSockets.entries()) {
    if (key.startsWith(`${uid}:`)) {
      for (const sock of pool.values()) {
        if (sock.connected) {
          sock.emit('agent:sync_required', { scope, at: new Date().toISOString() });
          count += 1;
        }
      }
    }
  }
  return count;
}

export function resolveAgentActionResult(payload) {
  const { requestId, success, result, error, data } = payload || {};
  if (!requestId) return false;
  const pending = pendingRequests.get(requestId);
  if (!pending) return false;

  clearTimeout(pending.timer);
  pendingRequests.delete(requestId);

  if (success) {
    pending.resolve({ result: result || 'Completed by desktop agent.', data: data || {} });
  } else {
    pending.reject(new Error(error || 'Desktop agent failed to execute action.'));
  }
  return true;
}

export function broadcastEmergencyStopToAgents(userId, reason = 'Emergency stop triggered by user') {
  const uid = userId?.toString();
  if (!uid) return 0;

  let count = 0;
  for (const [key, pool] of agentSockets.entries()) {
    if (key.startsWith(`${uid}:`)) {
      for (const socket of pool.values()) {
        if (socket.connected) {
          socket.emit('agent:emergency_stop', { reason, at: new Date().toISOString() });
          count += 1;
        }
      }
    }
  }
  return count;
}

export function notifyAgentsPauseState(userId, globalPaused) {
  const uid = userId?.toString();
  if (!uid) return;
  for (const [key, pool] of agentSockets.entries()) {
    if (key.startsWith(`${uid}:`)) {
      for (const socket of pool.values()) {
        if (socket.connected) {
          socket.emit('agent:pause_state', { globalPaused: Boolean(globalPaused) });
        }
      }
    }
  }
}

export function emitDesktopNotificationToAgents(userId, payload) {
  const uid = userId?.toString();
  if (!uid) return 0;
  let sent = 0;
  for (const [key, pool] of agentSockets.entries()) {
    if (key.startsWith(`${uid}:`)) {
      for (const socket of pool.values()) {
        if (socket.connected) {
          socket.emit('agent:notify', payload);
          sent += 1;
        }
      }
    }
  }
  return sent;
}

export async function dispatchActionToAgent({
  userId,
  preferredDeviceId = null,
  action,
  automation,
  execution,
  signal,
  timeoutMs = 30000
}) {
  const agent = getOnlineAgentSocket(userId, preferredDeviceId);
  if (!agent) {
    throw new Error(
      preferredDeviceId
        ? `Action "${action.type}" targets paired device "${preferredDeviceId}", which is currently offline. Connect that device to execute.`
        : `Action "${action.type}" requires an online TriggerX Desktop Agent. Launch the desktop agent and ensure it is connected.`
    );
  }

  const deviceRecord = await Device.findOne({ userId, deviceId: agent.deviceId }).lean();
  const requestId = randomUUID();

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Execution cancelled.'));
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      agent.socket.emit('agent:cancel_action', { requestId });
      reject(new Error('Execution cancelled.'));
    };

    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Desktop agent timed out executing "${action.type}" after ${timeoutMs}ms.`));
    }, timeoutMs);

    pendingRequests.set(requestId, {
      resolve: (value) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      reject: (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
      timer
    });

    signal?.addEventListener('abort', onAbort, { once: true });

    agent.socket.emit('agent:execute_action', {
      requestId,
      executionId: execution._id.toString(),
      automationId: automation._id.toString(),
      automationName: automation.name,
      action: {
        id: action._id?.toString() || '',
        order: typeof action.order === 'number' ? action.order : 0,
        type: action.type,
        target: action.target,
        label: action.label || '',
        configuration: action.configuration || {},
        consentGranted: Boolean(action.consentGranted)
      },
      appPaths: deviceRecord?.appPaths || {}
    });
  });
}
