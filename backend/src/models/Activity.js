import mongoose from 'mongoose';

export const ALLOWED_ACTIVITY_STATUSES = ['success', 'failed', 'skipped', 'warning'];

const ActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      select: false
    },
    automationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Automation',
      default: null,
      index: true
    },
    automationName: {
      type: String,
      required: [true, 'Automation name snapshot is required'],
      trim: true
    },
    status: {
      type: String,
      required: [true, 'Activity status is required'],
      enum: {
        values: ALLOWED_ACTIVITY_STATUSES,
        message: 'Status must be one of: success, failed, skipped, warning'
      },
      index: true
    },
    message: {
      type: String,
      required: [true, 'Activity message is required'],
      trim: true,
      maxlength: [1000, 'Message cannot exceed 1000 characters']
    },
    durationMs: {
      type: Number,
      required: [true, 'Duration in milliseconds is required'],
      min: [0, 'Duration cannot be negative'],
      default: 0
    },
    triggerSource: {
      type: String,
      trim: true,
      default: 'Manual trigger'
    },
    metadata: {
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

// Indexes to support fast descending timestamp queries & status filtering
ActivitySchema.index({ createdAt: -1 });
ActivitySchema.index({ status: 1, createdAt: -1 });
ActivitySchema.index({ automationName: 'text', message: 'text' });

export const Activity = mongoose.model('Activity', ActivitySchema);
