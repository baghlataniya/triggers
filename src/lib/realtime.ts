import { io, Socket } from 'socket.io-client';
import { getApiBaseUrl, getStoredAuthToken } from './api';

let socket: Socket | null = null;

function resolveRealtimeOrigin(): string {
  const apiUrl = getApiBaseUrl();
  try {
    if (apiUrl.startsWith('/')) {
      return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5001';
    }
    return new URL(apiUrl).origin;
  } catch {
    return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5001';
  }
}

export function getRealtimeSocket(): Socket {
  if (!socket) {
    socket = io(resolveRealtimeOrigin(), {
      auth: (cb) => {
        const token = getStoredAuthToken();
        cb(token ? { token } : {});
      },
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000
    });
  }
  return socket;
}

export function disconnectRealtimeSocket(): void {
  socket?.disconnect();
  socket = null;
}
