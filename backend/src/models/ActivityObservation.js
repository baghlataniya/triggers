import mongoose from 'mongoose';

const ActivityObservationSchema = new mongoose.Schema(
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
    eventType: {
      type: String,
      enum: ['app_opened', 'app_focused', 'manual_run', 'network_changed', 'meeting_detected'],
      required: true
    },
    appName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: ''
    },
    category: {
      type: String,
      trim: true,
      maxlength: 60,
      default: 'General'
    },
    hourOfDay: {
      type: Number,
      min: 0,
      max: 23,
      required: true
    },
    dayOfWeek: {
      type: Number,
      min: 0,
      max: 6,
      required: true
    },
    observedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: false,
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

ActivityObservationSchema.index({ userId: 1, observedAt: -1 });
ActivityObservationSchema.index({ userId: 1, appName: 1, hourOfDay: 1 });
ActivityObservationSchema.index({ observedAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const ActivityObservation = mongoose.model('ActivityObservation', ActivityObservationSchema);
