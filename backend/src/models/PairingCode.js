import mongoose from 'mongoose';

const PairingCodeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    codeHash: {
      type: String,
      required: true,
      unique: true
    },
    label: {
      type: String,
      trim: true,
      maxlength: 120,
      default: ''
    },
    expiresAt: {
      type: Date,
      required: true
    },
    usedAt: {
      type: Date,
      default: null
    },
    claimedDeviceId: {
      type: String,
      trim: true,
      default: ''
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }
  }
);

PairingCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PairingCode = mongoose.model('PairingCode', PairingCodeSchema);
