import mongoose from 'mongoose';

const ExecutionLogSchema = new mongoose.Schema(
  {
    at: { type: Date, required: true, default: Date.now },
    level: { type: String, enum: ['info', 'warn', 'error'], required: true },
    message: { type: String, required: true, maxlength: 1000 }
  },
  { _id: false }
);

const ActionResultSchema = new mongoose.Schema(
  {
    actionId: { type: String, default: '' },
    type: { type: String, required: true },
    order: { type: Number, required: true },
    status: {
      type: String,
      enum: ['pending', 'running', 'success', 'failed', 'skipped', 'cancelled'],
      required: true
    },
    attempts: { type: Number, default: 1, min: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0, min: 0 },
    result: { type: String, default: '', maxlength: 1000 },
    error: { type: String, default: '', maxlength: 1000 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) }
  },
  { _id: false }
);

const ExecutionSchema = new mongoose.Schema(
  {
    automationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Automation',
      required: true,
      index: true
    },
    automationName: { type: String, required: true, trim: true },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      select: false
    },
    deviceId: { type: String, trim: true, default: '' },
    triggerType: { type: String, required: true },
    triggerSource: { type: String, required: true },
    triggerContext: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    triggeredAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['pending', 'running', 'success', 'failed', 'cancelled'],
      required: true,
      default: 'pending',
      index: true
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0, min: 0 },
    retryCount: { type: Number, default: 0, min: 0 },
    retriedFromExecutionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Execution', default: null },
    triggerChainDepth: { type: Number, default: 0, min: 0 },
    sourceExecutionId: { type: String, trim: true, default: '' },
    actionResults: { type: [ActionResultSchema], default: () => [] },
    logs: { type: [ExecutionLogSchema], default: () => [] },
    error: { type: String, default: '', maxlength: 1000 },
    activityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Activity', default: null },
    desktopPushClaimedAt: { type: Date, default: null, select: false },
    sentEmailKeys: { type: [String], default: () => [], select: false },
    dedupeKey: { type: String, select: false },
    activeKey: { type: String, select: false }
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        delete ret.__v;
        delete ret.userId;
        delete ret.dedupeKey;
        delete ret.activeKey;
        return ret;
      }
    }
  }
);

ExecutionSchema.index({ userId: 1, createdAt: -1 });
ExecutionSchema.index({ automationId: 1, createdAt: -1 });
ExecutionSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
ExecutionSchema.index({ activeKey: 1 }, { unique: true, sparse: true });

export const Execution = mongoose.model('Execution', ExecutionSchema);
