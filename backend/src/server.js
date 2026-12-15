import dotenv from 'dotenv';
dotenv.config({ path: new URL('../.env', import.meta.url) });

import http from 'node:http';
import { validateEnvironment } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { Execution } from './models/Execution.js';
import { Notification } from './models/Notification.js';
import { PushSubscription } from './models/PushSubscription.js';
import { Device } from './models/Device.js';
import { AuditLog } from './models/AuditLog.js';
import { ActivityObservation } from './models/ActivityObservation.js';
import { PatternRecommendation } from './models/PatternRecommendation.js';
import { TriggerEvent } from './models/TriggerEvent.js';
import { User } from './models/User.js';
import { UserSettings } from './models/UserSettings.js';
import { Automation } from './models/Automation.js';
import { Activity } from './models/Activity.js';
import { RevokedToken } from './models/RevokedToken.js';
import { PairingCode } from './models/PairingCode.js';
import { ContactMessage } from './models/ContactMessage.js';
import { recoverInterruptedExecutions } from './services/executionEngine.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';
import { createRealtimeServer, closeRealtimeServer } from './services/realtime.js';

let defaultPort = parseInt(process.env.PORT || '5001', 10);

async function startServer(port) {
  const app = createApp();
  const httpServer = http.createServer(app);
  createRealtimeServer(httpServer);

  return new Promise((resolve, reject) => {
    httpServer.listen(port, () => {
      console.log(`[Server] TriggerX API listening on http://localhost:${port}`);
      console.log(`[Server] Health check available at http://localhost:${port}/api/health`);
      console.log(`[Server] Allowed client origin: ${process.env.CLIENT_URL || 'http://localhost:5173'}`);
    });

    httpServer.on('listening', () => resolve(httpServer));
    httpServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`[Server] Port ${port} is currently in use (common on macOS AirPlay receiver).`);
        if (port === 5000) {
          console.log(`[Server] Retrying automatically on alternative port 5001...`);
          resolve(startServer(5001));
        } else {
          reject(err);
        }
      } else {
        reject(err);
      }
    });
  });
}

async function ensureModelIndexes(Model) {
  try {
    await Model.init();
  } catch (err) {
    if (
      err?.code !== 85 &&
      err?.code !== 86 &&
      err?.codeName !== 'IndexOptionsConflict' &&
      err?.codeName !== 'IndexKeySpecsConflict'
    ) {
      throw err;
    }

    // Surgically upgrade ONLY declared schema indexes whose options changed (e.g. non-TTL -> TTL)
    // without calling Model.syncIndexes(), so custom or operational indexes are never dropped.
    const schemaIndexes = Model.schema.indexes();
    const existingIndexes = await Model.collection.indexes();
    const specKeyString = (spec) => JSON.stringify(Object.entries(spec || {}));

    for (const [desiredSpec, desiredOpts] of schemaIndexes) {
      const desiredKey = specKeyString(desiredSpec);
      const conflict = existingIndexes.find((idx) => {
        if (idx.name === '_id_') return false;
        return specKeyString(idx.key) === desiredKey || (desiredOpts?.name && idx.name === desiredOpts.name);
      });
      if (!conflict) continue;

      const sameTtl = conflict.expireAfterSeconds === desiredOpts?.expireAfterSeconds;
      const sameUnique = Boolean(conflict.unique) === Boolean(desiredOpts?.unique);
      if (sameTtl && sameUnique) continue;

      if (
        typeof desiredOpts?.expireAfterSeconds === 'number' &&
        typeof conflict.expireAfterSeconds === 'number'
      ) {
        await Model.collection.conn.db.command({
          collMod: Model.collection.collectionName,
          index: { name: conflict.name, expireAfterSeconds: desiredOpts.expireAfterSeconds }
        });
        console.warn(`[DB] Updated TTL in-place via collMod for ${Model.modelName}.${conflict.name}.`);
      } else {
        console.warn(`[DB] Replacing single outdated index ${Model.modelName}.${conflict.name} with updated schema options (data preserved).`);
        await Model.collection.dropIndex(conflict.name);
      }
    }

    await Model.createIndexes();
  }
}

async function bootstrap() {
  const env = validateEnvironment();
  console.log('--- TriggerX Backend API ---');
  console.log(`Environment: ${env.nodeEnv} | Allowed CORS origins: ${env.corsOrigins.join(', ')}`);
  for (const warn of env.warnings) {
    console.warn(`[Config] ${warn}`);
  }

  // 1. Ensure database is connected before accepting HTTP requests
  await connectDB();
  await Promise.all(
    [
      User,
      UserSettings,
      Automation,
      Activity,
      Execution,
      Notification,
      PushSubscription,
      Device,
      AuditLog,
      ActivityObservation,
      PatternRecommendation,
      TriggerEvent,
      RevokedToken,
      PairingCode,
      ContactMessage
    ].map((Model) => ensureModelIndexes(Model))
  );
  await Device.updateMany({ status: 'online' }, { $set: { status: 'offline' } });
  await recoverInterruptedExecutions({ startup: true });
  await startScheduler();

  // 2. Initialize and start HTTP server
  const server = await startServer(defaultPort);

  // 3. Graceful termination handling
  const shutdown = async (signal) => {
    console.log(`\n[Server] Received ${signal}. Initiating graceful shutdown...`);
    stopScheduler();
    closeRealtimeServer();
    server.close(async () => {
      console.log('[Server] HTTP server stopped accepting connections.');
      await disconnectDB();
      process.exit(0);
    });

    setTimeout(() => {
      console.error('[Server] Could not close connections in time, forcefully shutting down.');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[Server] Fatal startup failure:', err);
  process.exit(1);
});
