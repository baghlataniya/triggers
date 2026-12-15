import mongoose from 'mongoose';

const ContactMessageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 200
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000
    }
  },
  {
    timestamps: true
  }
);

ContactMessageSchema.index({ createdAt: -1 });

export const ContactMessage = mongoose.model('ContactMessage', ContactMessageSchema);
