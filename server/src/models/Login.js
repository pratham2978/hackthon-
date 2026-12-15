import mongoose from "mongoose";

const loginSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    method: { type: String, enum: ["discord", "email", "google"], required: true },
    at: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false },
);

export const Login = mongoose.models.Login || mongoose.model("Login", loginSchema);
