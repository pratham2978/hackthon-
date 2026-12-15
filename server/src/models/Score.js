import mongoose from "mongoose";

const scoreSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    score: { type: Number, min: 0, max: 100, required: true },
    reason: { type: String, default: null },
    model: { type: String, default: null },
    scoredAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

scoreSchema.index({ userId: 1, eventId: 1 }, { unique: true });

export const Score = mongoose.models.Score || mongoose.model("Score", scoreSchema);
