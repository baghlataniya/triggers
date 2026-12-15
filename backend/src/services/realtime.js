import { createHash } from 'node:crypto';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { COOKIE_NAME, getJwtSecret } from '../middleware/requireAuth.js';
import { isOriginAllowed } from '../config/env.js';
import { User } from '../models/User.js';
import { Device } from '../models/Device.js';
import { RevokedToken } from '../models/RevokedToken.js';
import {
  registerAgentSocket,
  unregisterAgentSocket,
  resolveAgentActionResult
} from './agentBridge.js';
import { processTriggerEvent } from './eventProcessor.js';
import { notifyUser } from './notificationService.js';

let io = null;

function getCookieToken(cookieHeader) {
  if (!cookieHeader) return null;
  const cookie = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1));
  } catch {
    return null;
  }
}

export function createRealtimeServer(httpServer) {
  if (io) return io;

  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Socket CORS blocked origin: ${origin}`));
        }
      },
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth || {};
      const headerAuth = socket.handshake.headers.authorization;
      const bearerToken = headerAuth?.startsWith('Bearer ') ? headerAuth.slice(7).trim() : null;
      const token = auth.token || bearerToken || getCookieToken(socket.handshake.headers.cookie);

      if (token) {
        const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
        if (!payload.sub) return next(new Error('Invalid session.'));
        if (payload.jti) {
          const revoked = await RevokedToken.exists({ jti: String(payload.jti) });
          if (revoked) return next(new Error('Session has been revoked.'));
        }
        const user = await User.findById(payload.sub).select('_id tokenVersion');
        if (!user) return next(new Error('Invalid session.'));
        if (typeof payload.tv === 'number' && payload.tv !== (user.tokenVersion ?? 0)) {
          return next(new Error('Session has been invalidated.'));
        }
        socket.data.userId = user._id.toString();
        socket.data.deviceId = typeof auth.deviceId === 'string' ? auth.deviceId : null;
        socket.data.isAgent = Boolean(auth.isAgent && socket.data.deviceId);
        return next();
      }

      if (auth.agentToken && auth.deviceId) {
        const tokenHash = createHash('sha256').update(String(auth.agentToken)).digest('hex');
        const device = await Device.findOne({
          deviceId: String(auth.deviceId),
          agentTokenHash: tokenHash
        }).select('+userId');
        if (!device || device.revoked) return next(new Error('Invalid or revoked desktop agent credentials.'));
        socket.data.userId = device.userId.toString();
        socket.data.deviceId = device.deviceId;
        socket.data.isAgent = true;
        socket.data.registerExecutor = auth.executor !== false;
        return next();
      }

      return next(new Error('Authentication required.'));
    } catch {
      return next(new Error('Invalid session.'));
    }
  });

  io.on('connection', async (socket) => {
    const { userId, deviceId, isAgent, registerExecutor } = socket.data;
    socket.join(`user:${userId}`);

    if (isAgent && deviceId) {
      if (registerExecutor !== false) {
        registerAgentSocket(userId, deviceId, socket);
      }

      socket.on('agent:action_result', (payload) => {
        resolveAgentActionResult(payload);
      });

      socket.on('agent:event', async (payload, ack) => {
        try {
          const outcome = await processTriggerEvent({
            userId,
            triggerType: payload?.triggerType,
            eventId: payload?.eventId,
            event: payload?.event,
            sourceDeviceId: deviceId,
            source: 'desktop'
          });
          if (typeof ack === 'function') {
            ack(outcome.valid
              ? { success: true, data: outcome.data }
              : { success: false, error: { code: outcome.errorCode, message: outcome.message } });
          }
        } catch (err) {
          if (typeof ack === 'function') {
            ack({ success: false, error: { code: 'EVENT_PROCESSING_ERROR', message: err.message } });
          }
        }
      });

      socket.on('agent:heartbeat', async (telemetry) => {
        try {
          await Device.findOneAndUpdate(
            { userId, deviceId },
            {
              $set: {
                status: 'online',
                lastSeenAt: new Date(),
                ...(telemetry && typeof telemetry === 'object' ? { telemetry } : {})
              }
            }
          );
          emitUserEvent(userId, 'device.telemetry', {
            deviceId,
            status: 'online',
            telemetry,
            lastSeenAt: new Date().toISOString()
          });
        } catch {
          // Non-fatal heartbeat update error
        }
      });

      socket.on('disconnect', async () => {
        if (registerExecutor !== false) {
          const allOffline = unregisterAgentSocket(userId, deviceId, socket.id);
          if (allOffline) {
            const devDoc = await Device.findOneAndUpdate(
              { userId, deviceId },
              { $set: { status: 'offline', lastSeenAt: new Date() } },
              { new: true }
            ).catch(() => null);
            emitUserEvent(userId, 'device.status', { deviceId, status: 'offline', lastSeenAt: new Date().toISOString() });
            if (devDoc && !devDoc.revoked) {
              notifyUser({
                userId,
                category: 'device',
                severity: 'warning',
                title: `Device disconnected: ${devDoc.name}`,
                message: `${devDoc.name} (${deviceId}) went offline. Targeted automations require this device to be online.`,
                deviceId,
                actionUrl: '/devices',
                dedupeKey: `device:offline:${deviceId}`,
                dedupeWindowMs: 2 * 60 * 1000
              }).catch(() => {});
            }
          }
        }
      });

      const previousDevice = await Device.findOneAndUpdate(
        { userId, deviceId },
        { $set: { status: 'online', lastSeenAt: new Date() } },
        { new: false }
      ).catch(() => null);
      emitUserEvent(userId, 'device.status', { deviceId, status: 'online', lastSeenAt: new Date().toISOString() });
      if (previousDevice && previousDevice.status === 'offline' && !previousDevice.revoked) {
        notifyUser({
          userId,
          category: 'device',
          severity: 'info',
          title: `Device connected: ${previousDevice.name}`,
          message: `${previousDevice.name} (${deviceId}) is online and ready for workflow execution.`,
          deviceId,
          actionUrl: '/devices',
          dedupeKey: `device:online:${deviceId}`,
          dedupeWindowMs: 2 * 60 * 1000
        }).catch(() => {});
      }
    }
  });

  return io;
}

export function emitUserEvent(userId, eventName, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId.toString()}`).emit(eventName, payload);
}

export function closeRealtimeServer() {
  if (!io) return;
  io.close();
  io = null;
}
