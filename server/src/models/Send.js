import mongoose from "mongoose";

const sendSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    istDate: { type: String, required: true },
    channel: { type: String, enum: ["discord", "email", "whatsapp"], required: true },
    status: { type: String, enum: ["sent", "failed", "skipped"], required: true },
    sentAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

sendSchema.index({ userId: 1, istDate: 1, channel: 1 }, { unique: true });

export const Send = mongoose.models.Send || mongoose.model("Send", sendSchema);
