import mongoose from "mongoose";

const placeSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    lat: { type: Number, required: true },
    lon: { type: Number, required: true },
  },
  { versionKey: false },
);

export const Place = mongoose.models.Place || mongoose.model("Place", placeSchema);
