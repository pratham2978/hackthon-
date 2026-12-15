import mongoose from "mongoose";

const loginTokenSchema = new mongoose.Schema(
  {
    emailHash: { type: String, required: true },
    emailEnc: { type: String, default: null },
    tokenHash: { type: String, required: true, unique: true },
    purpose: { type: String, enum: ["magic", "verify", "reset"], default: "magic" },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
    ipHash: { type: String, default: null },
    name: { type: String, default: null },
  },
  { versionKey: false },
);

loginTokenSchema.index({ ipHash: 1, createdAt: 1 });
loginTokenSchema.index({ emailHash: 1, createdAt: 1 });

export const LoginToken =
  mongoose.models.LoginToken || mongoose.model("LoginToken", loginTokenSchema);
