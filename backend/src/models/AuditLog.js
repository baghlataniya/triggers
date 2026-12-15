import mongoose from 'mongoose';

const AuditLogSchema = new mongoose.Schema(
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
    action: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    category: {
      type: String,
      enum: ['security', 'automation', 'device', 'ai', 'privacy', 'sync'],
      default: 'security'
    },
    outcome: {
      type: String,
      enum: ['allowed', 'blocked', 'info', 'error'],
      default: 'info'
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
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

AuditLogSchema.index({ userId: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', AuditLogSchema);

export async function recordAuditLog({
  userId,
  deviceId = '',
  action,
  category = 'security',
  outcome = 'info',
  summary,
  details = {}
}) {
  if (!userId || !action || !summary) return null;
  try {
    return await AuditLog.create({
      userId,
      deviceId,
      action,
      category,
      outcome,
      summary: String(summary).slice(0, 500),
      details
    });
  } catch (error) {
    console.error(`[AuditLog] Failed to record audit entry (${action}): ${error.message}`);
    return null;
  }
}
