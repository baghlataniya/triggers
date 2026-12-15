import mongoose from 'mongoose';

const DiscoveredAppSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 160 },
    displayName: { type: String, required: true, trim: true, maxlength: 160 },
    executableName: { type: String, trim: true, maxlength: 120, default: '' },
    executablePath: { type: String, trim: true, maxlength: 500, default: '' },
    aliases: [{ type: String, trim: true, maxlength: 160 }],
    category: { type: String, trim: true, maxlength: 64, default: 'General' },
    source: { type: String, trim: true, maxlength: 64, default: 'auto-discovered' },
    pid: { type: Number, default: null },
    windowTitle: { type: String, trim: true, maxlength: 240, default: '' },
    isRunning: { type: Boolean, default: false },
    isBrowser: { type: Boolean, default: false },
    lastDetectedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const DeviceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      select: false
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    platform: {
      type: String,
      enum: ['win32', 'darwin', 'linux', 'browser', 'unknown'],
      default: 'unknown'
    },
    arch: {
      type: String,
      trim: true,
      default: ''
    },
    hostname: {
      type: String,
      trim: true,
      default: ''
    },
    agentVersion: {
      type: String,
      trim: true,
      default: '1.0.0'
    },
    status: {
      type: String,
      enum: ['online', 'offline'],
      default: 'offline'
    },
    revoked: {
      type: Boolean,
      default: false
    },
    revokedAt: {
      type: Date,
      default: null
    },
    lastSeenAt: {
      type: Date,
      default: Date.now
    },
    lastSyncAt: {
      type: Date,
      default: null
    },
    capabilities: {
      processMonitor: { type: Boolean, default: false },
      foregroundWindow: { type: Boolean, default: false },
      battery: { type: Boolean, default: false },
      network: { type: Boolean, default: false },
      wifiSsid: { type: Boolean, default: false },
      idleDetection: { type: Boolean, default: false },
      nativeNotifications: { type: Boolean, default: false },
      dockerControl: { type: Boolean, default: false },
      focusMode: { type: Boolean, default: false },
      appLauncher: { type: Boolean, default: false },
      shellAllowlist: { type: Boolean, default: false }
    },
    telemetry: {
      pid: { type: Number, default: null },
      uptimeSec: { type: Number, default: 0 },
      memoryRssMb: { type: Number, default: 0 },
      latencyMs: { type: Number, default: 0 },
      batteryPercent: { type: Number, default: null },
      isCharging: { type: Boolean, default: null },
      networkOnline: { type: Boolean, default: true },
      wifiSsid: { type: String, default: '' },
      activeApp: { type: String, default: '' },
      idleSeconds: { type: Number, default: 0 },
      dockerRunning: { type: Boolean, default: false }
    },
    appPaths: {
      type: Map,
      of: String,
      default: () => new Map()
    },
    discoveredAppsCatalog: {
      type: [DiscoveredAppSchema],
      default: () => []
    },
    agentTokenHash: {
      type: String,
      select: false,
      default: ''
    }
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        if (ret.appPaths instanceof Map) {
          ret.appPaths = Object.fromEntries(ret.appPaths);
        }
        delete ret.__v;
        delete ret.userId;
        delete ret.agentTokenHash;
        return ret;
      }
    }
  }
);

DeviceSchema.index({ userId: 1, deviceId: 1 }, { unique: true });
DeviceSchema.index({ userId: 1, lastSeenAt: -1 });

export const Device = mongoose.model('Device', DeviceSchema);
