import mongoose from "mongoose";

const prioritiesSchema = new mongoose.Schema(
  {
    hackathon: { type: String, enum: ["top", "normal", "off"], default: "top" },
    contest: { type: String, enum: ["top", "normal", "off"], default: "normal" },
    workshop: { type: String, enum: ["top", "normal", "off"], default: "off" },
    fest: { type: String, enum: ["top", "normal", "off"], default: "off" },
  },
  { _id: false },
);

const channelsPrefSchema = new mongoose.Schema(
  {
    digest: { type: [String], default: ["email", "discord"] },
    ping: { type: [String], default: ["discord"] },
    reminders: { type: [String], default: ["email", "discord"] },
  },
  { _id: false },
);

const preferencesSchema = new mongoose.Schema(
  {
    themes: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    locations: { type: [String], default: [] },
    modes: { type: [String], default: ["online", "offline", "hybrid"] },
    studentOnly: { type: Boolean, default: false },
    minPrize: { type: Number, default: null },
    reminderOffsets: { type: [Number], default: [7, 3, 1, 0] },
    homeCity: { type: String, default: "pune" },
    radiusKm: { type: Number, default: 150 },
    format: {
      type: String,
      enum: ["online_near", "online", "in_person", "anything"],
      default: "online_near",
    },
    priorities: { type: prioritiesSchema, default: () => ({}) },
    includeSocial: { type: Boolean, default: true },
    channels: { type: channelsPrefSchema, default: () => ({}) },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, default: "Member" },
    discordUserId: { type: String },
    emailHash: { type: String },
    emailEnc: { type: String, default: null },
    emailVerified: { type: Boolean, default: false },
    passwordHash: { type: String, default: null },
    callmebotPhoneEnc: { type: String, default: null },
    callmebotKeyEnc: { type: String, default: null },
    discordWebhookEnc: { type: String, default: null },
    channels: { type: [String], default: ["discord"] },
    digestEnabled: { type: Boolean, default: true },
    timezone: { type: String, default: "Asia/Kolkata" },
    isAdmin: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    lastLoginAt: { type: Date, default: null },
    onboardedAt: { type: Date, default: null },
    sessionsValidAfter: { type: Date, default: null },
    handle: { type: String },
    termsAcceptedAt: { type: Date, default: null },
    profilePublic: { type: Boolean, default: true },
    preferences: { type: preferencesSchema, default: () => ({}) },
  },
  { versionKey: false },
);

userSchema.index(
  { emailHash: 1 },
  { unique: true, partialFilterExpression: { emailHash: { $type: "string" } } },
);
userSchema.index(
  { discordUserId: 1 },
  { unique: true, partialFilterExpression: { discordUserId: { $type: "string" } } },
);
userSchema.index(
  { handle: 1 },
  { unique: true, partialFilterExpression: { handle: { $type: "string" } } },
);

export const User = mongoose.models.User || mongoose.model("User", userSchema);
