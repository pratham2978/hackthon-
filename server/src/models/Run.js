import mongoose from "mongoose";

const runSchema = new mongoose.Schema(
  {
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    trigger: { type: String, default: "local" },
    status: {
      type: String,
      enum: ["running", "success", "partial", "failed"],
      default: "running",
      required: true,
    },
    sourceCounts: { type: mongoose.Schema.Types.Mixed, default: {} },
    errors: { type: [String], default: [] },
    notificationsSent: { type: Number, default: 0 },
  },
  { versionKey: false, suppressReservedKeysWarning: true },
);

runSchema.index({ startedAt: -1 });

export const Run = mongoose.models.Run || mongoose.model("Run", runSchema);
