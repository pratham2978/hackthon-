import mongoose from "mongoose";

const busyPeriodSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    startsOn: { type: String, required: true },
    endsOn: { type: String, required: true },
    label: { type: String, required: true },
  },
  { versionKey: false },
);

export const BusyPeriod =
  mongoose.models.BusyPeriod || mongoose.model("BusyPeriod", busyPeriodSchema);
