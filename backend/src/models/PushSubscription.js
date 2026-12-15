import mongoose from 'mongoose';

const PushKeysSchema = new mongoose.Schema(
  {
    p256dh: { type: String, required: true, select: false },
    auth: { type: String, required: true, select: false }
  },
  { _id: false }
);

const PushSubscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      select: false
    },
    endpoint: {
      type: String,
      required: true,
      unique: true,
      select: false,
      maxlength: 2048
    },
    keys: {
      type: PushKeysSchema,
      required: true,
      select: false
    },
    expirationTime: {
      type: Number,
      default: null
    }
  },
  { timestamps: true }
);

PushSubscriptionSchema.index({ userId: 1, createdAt: -1 });

export const PushSubscription = mongoose.model('PushSubscription', PushSubscriptionSchema);
