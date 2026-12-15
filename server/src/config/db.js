import mongoose from "mongoose";

let connectedUri = null;

/** Connects Mongoose to MongoDB (idempotent if already connected to the same URI). */
export async function connectDb(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (mongoose.connection.readyState === 1 && connectedUri === uri) {
    return mongoose.connection;
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  await mongoose.connect(uri);
  connectedUri = uri;
  return mongoose.connection;
}

/** Disconnects Mongoose cleanly. */
export async function disconnectDb() {
  connectedUri = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
