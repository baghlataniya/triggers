import mongoose from 'mongoose';

const NotificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      select: false
    },
    automationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Automation',
      default: null
    },
    executionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Execution',
      default: null
    },
    deviceId: { type: String, trim: true, default: null },
    category: {
      type: String,
      enum: ['execution_success', 'execution_failure', 'recommendation', 'device', 'system'],
      default: 'system',
      index: true
    },
    severity: {
      type: String,
      enum: ['info', 'success', 'warning', 'error'],
      default: 'info'
    },
    actionUrl: { type: String, trim: true, default: '' },
    dedupeKey: { type: String, trim: true, default: undefined, select: false },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    readAt: { type: Date, default: null }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        ret.isRead = Boolean(ret.readAt);
        delete ret.__v;
        delete ret.userId;
        delete ret.dedupeKey;
        return ret;
      }
    }
  }
);

NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, dedupeKey: 1, createdAt: -1 });
NotificationSchema.index({ executionId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', NotificationSchema);
