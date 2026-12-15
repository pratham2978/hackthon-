import mongoose from "mongoose";

const eventSourceSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true, index: true },
    source: { type: String, required: true },
    sourceId: { type: String, required: true },
    url: { type: String, required: true },
    rawJson: { type: mongoose.Schema.Types.Mixed, default: {} },
    contentHash: { type: String, required: true },
    registrations: { type: Number, default: null },
    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

eventSourceSchema.index({ source: 1, sourceId: 1 }, { unique: true });

export const EventSource =
  mongoose.models.EventSource || mongoose.model("EventSource", eventSourceSchema);
