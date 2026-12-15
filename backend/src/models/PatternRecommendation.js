import mongoose from 'mongoose';

const ScoreBreakdownSchema = new mongoose.Schema(
  {
    frequencyScore: { type: Number, min: 0, max: 1, default: 0 },
    consistencyScore: { type: Number, min: 0, max: 1, default: 0 },
    timeRegularityScore: { type: Number, min: 0, max: 1, default: 0 },
    coOccurrenceScore: { type: Number, min: 0, max: 1, default: 0 },
    sequenceSimilarityScore: { type: Number, min: 0, max: 1, default: 0 },
    usefulnessScore: { type: Number, min: 0, max: 1, default: 0 }
  },
  { _id: false }
);

const PatternRecommendationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      select: false
    },
    signature: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200
    },
    patternType: {
      type: String,
      enum: ['sequence', 'time_habit', 'frequent_app', 'manual_habit'],
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500
    },
    confidence: {
      type: Number,
      min: 0,
      max: 1,
      default: 0.7
    },
    occurrences: {
      type: Number,
      min: 1,
      default: 1
    },
    scoreBreakdown: {
      type: ScoreBreakdownSchema,
      default: () => ({})
    },
    explanationFactors: {
      type: [String],
      default: () => []
    },
    estimatedMinutesSavedPerWeek: {
      type: Number,
      min: 0,
      default: 10
    },
    deviceId: {
      type: String,
      trim: true,
      default: null
    },
    lastObservedAt: {
      type: Date,
      default: null
    },
    sampleTimestamps: {
      type: [Date],
      default: () => []
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'dismissed'],
      default: 'pending',
      index: true
    },
    proposedAutomation: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    }
  },
  {
    timestamps: true,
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

PatternRecommendationSchema.index({ userId: 1, signature: 1 }, { unique: true });

export const PatternRecommendation = mongoose.model('PatternRecommendation', PatternRecommendationSchema);
