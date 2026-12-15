import mongoose from "mongoose";

const reminderSentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    dateField: {
      type: String,
      enum: ["reg_deadline", "start_date", "submission_deadline", "end_date"],
      required: true,
    },
    dateValue: { type: Date, required: true },
    offsetDays: { type: Number, required: true },
    channel: { type: String, required: true },
    sentAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

reminderSentSchema.index(
  { userId: 1, eventId: 1, dateField: 1, dateValue: 1, offsetDays: 1, channel: 1 },
  { unique: true },
);

export const ReminderSent =
  mongoose.models.ReminderSent || mongoose.model("ReminderSent", reminderSentSchema);
