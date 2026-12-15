import mongoose from 'mongoose';

const TriggerEventSchema = new mongoose.Schema(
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
      trim: true,
      default: ''
    },
    eventId: {
      type: String,
      required: true,
      trim: true
    },
    source: {
      type: String,
      enum: ['desktop', 'browser', 'scheduler', 'webhook', 'manual', 'internal'],
      default: 'desktop'
    },
    triggerType: {
      type: String,
      required: true,
      trim: true
    },
    normalizedTriggerType: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
    },
    status: {
      type: String,
      enum: ['processed', 'duplicate', 'loop_blocked', 'paused', 'no_match', 'invalid'],
      default: 'processed',
      index: true
    },
    matchedCount: { type: Number, default: 0, min: 0 },
    queuedCount: { type: Number, default: 0, min: 0 },
    duplicateCount: { type: Number, default: 0, min: 0 },
    skippedCount: { type: Number, default: 0, min: 0 },
    chainDepth: { type: Number, default: 0, min: 0 },
    sourceExecutionId: { type: String, trim: true, default: '' },
    results: {
      type: mongoose.Schema.Types.Mixed,
      default: () => []
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        delete ret.__v;
        delete ret.userId;
        return ret;
      }
    }
  }
);

TriggerEventSchema.index({ userId: 1, createdAt: -1 });
TriggerEventSchema.index({ userId: 1, source: 1, deviceId: 1, eventId: 1 }, { unique: true });
TriggerEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const TriggerEvent = mongoose.model('TriggerEvent', TriggerEventSchema);
