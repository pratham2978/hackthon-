import mongoose from "mongoose";

const userEventSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    status: {
      type: String,
      enum: ["saved", "registered", "submitted", "done", "dismissed"],
      required: true,
    },
    snoozedUntil: { type: Date, default: null },
    won: { type: Boolean, default: false },
    projectUrl: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

userEventSchema.index({ userId: 1, eventId: 1 }, { unique: true });
userEventSchema.index({ eventId: 1 });

export const UserEvent =
  mongoose.models.UserEvent || mongoose.model("UserEvent", userEventSchema);
