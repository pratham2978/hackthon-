import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    organizer: { type: String, default: null },
    mode: { type: String, enum: ["online", "offline", "hybrid", null], default: null },
    city: { type: String, default: null },
    country: { type: String, default: null },
    regDeadline: { type: Date, default: null },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    submissionDeadline: { type: Date, default: null },
    prizeText: { type: String, default: null },
    themes: { type: [String], default: [] },
    eligibility: { type: String, default: null },
    teamSize: { type: String, default: null },
    inviteOnly: { type: Boolean, default: false },
    entryFee: { type: String, default: null },
    summary: { type: String, default: null },
    kind: { type: String, enum: ["hackathon", "contest", "other", null], default: null },
    lat: { type: Number, default: null },
    lon: { type: Number, default: null },
    firstSeenAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ["open", "closed"], default: "open", required: true },
  },
  { versionKey: false },
);

eventSchema.index({ status: 1 });
eventSchema.index({ regDeadline: 1 });
eventSchema.index({ title: 1 });

export const Event = mongoose.models.Event || mongoose.model("Event", eventSchema);
