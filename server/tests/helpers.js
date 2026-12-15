import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { signSession } from "../src/lib/session.js";

const BASE_URI = process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017";
const DB_NAME = `hackradar_test_${process.pid}_${randomBytes(4).toString("hex")}`;

let connected = false;

export async function setupTestDb() {
  if (!connected) {
    const sep = BASE_URI.includes("?") ? "&" : "";
    const url = BASE_URI.replace(/\/$/, "") + `/${DB_NAME}` + (sep ? "" : "");
    await connectDb(url);
    // Ensure partial/unique indexes exist before running tests
    await Promise.all(
      Object.values(mongoose.models).map((m) => m.syncIndexes()),
    );
    connected = true;
  }
}

export async function clearTestDb() {
  if (!connected) return;
  const collections = mongoose.connection.collections;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
}

export async function teardownTestDb() {
  if (!connected) return;
  await mongoose.connection.dropDatabase();
  await disconnectDb();
  connected = false;
}

export async function withApp(fn) {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const call = async (method, path, { uid = null, body, headers = {}, redirect = "manual" } = {}) => {
    const reqHeaders = { ...headers };
    if (uid !== null) {
      const secret = process.env.SESSION_SECRET || "s".repeat(32);
      reqHeaders.cookie = `hr_session=${signSession({ uid }, secret)}`;
    }
    if (body !== undefined && !("content-type" in reqHeaders) && !("Content-Type" in reqHeaders)) {
      reqHeaders["content-type"] = "application/json";
    }
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      redirect,
    });
  };

  try {
    return await fn({ baseUrl, call });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
