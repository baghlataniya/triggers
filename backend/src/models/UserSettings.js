import mongoose from 'mongoose';
import { SAFE_ACTION_TYPES } from '../utils/security.js';

const CalendarEventSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    startTime: { type: Date, required: true },
    endTime: { type: Date, default: null },
    meetingUrl: { type: String, trim: true, default: '' },
    tags: { type: [String], default: () => [] },
    notesUrl: { type: String, trim: true, default: '' }
  },
  { _id: false }
);

const UserSettingsSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      unique: true,
      sparse: true,
      select: false
    },
    workspaceName: {
      type: String,
      required: true,
      trim: true,
      default: 'Engineering Workspace',
      maxlength: 120
    },
    userName: {
      type: String,
      trim: true,
      default: 'TriggerX User'
    },
    userEmail: {
      type: String,
      trim: true,
      default: 'user@triggerx.internal'
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Kolkata (UTC+5:30)'
    },
    globalPaused: {
      type: Boolean,
      default: false
    },
    emergencyStoppedAt: {
      type: Date,
      default: null
    },
    activityTrackingEnabled: {
      type: Boolean,
      default: true
    },
    startupEnabled: {
      type: Boolean,
      default: false
    },
    notificationsEnabled: {
      type: Boolean,
      default: true
    },
    successNotifications: {
      type: Boolean,
      default: true
    },
    failureNotifications: {
      type: Boolean,
      default: true
    },
    deviceNotifications: {
      type: Boolean,
      default: true
    },
    recommendationNotifications: {
      type: Boolean,
      default: true
    },
    soundEffects: {
      type: Boolean,
      default: false
    },
    desktopBanners: {
      type: Boolean,
      default: false
    },
    uiMode: {
      type: String,
      enum: ['simple', 'advanced'],
      default: 'simple'
    },
    permissions: {
      accessibility: { type: Boolean, default: true },
      fileSystem: { type: Boolean, default: true },
      network: { type: Boolean, default: true },
      processControl: { type: Boolean, default: true },
      docker: { type: Boolean, default: true },
      calendar: { type: Boolean, default: true },
      shellExecution: { type: Boolean, default: false },
      emailSending: { type: Boolean, default: false }
    },
    actionAllowlist: {
      type: [String],
      default: () => [...SAFE_ACTION_TYPES]
    },
    appPaths: {
      type: Map,
      of: String,
      default: () => new Map()
    },
    learningConfig: {
      observationWindowMinutes: { type: Number, min: 1, max: 60, default: 10 },
      minSequenceOccurrences: { type: Number, min: 2, max: 20, default: 2 },
      minHabitOccurrences: { type: Number, min: 2, max: 30, default: 3 },
      lookbackDays: { type: Number, min: 1, max: 90, default: 30 },
      ignoredApps: { type: [String], default: () => [] }
    },
    calendarIcsUrl: {
      type: String,
      trim: true,
      default: ''
    },
    calendarEvents: {
      type: [CalendarEventSchema],
      default: () => []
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
        return ret;
      }
    }
  }
);

UserSettingsSchema.statics.getSingleton = async function () {
  let settings = await this.findOne();
  if (!settings) {
    settings = await this.create({});
    console.log('[UserSettings] Initialized default development workspace settings.');
  }
  return settings;
};

UserSettingsSchema.statics.getForUser = async function (user) {
  return this.findOneAndUpdate(
    { userId: user._id },
    {
      $setOnInsert: {
        userId: user._id,
        userName: user.fullName,
        userEmail: user.email,
        workspaceName: `${user.fullName}'s Workspace`
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
};

export const UserSettings = mongoose.model('UserSettings', UserSettingsSchema);
