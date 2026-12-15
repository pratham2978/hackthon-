import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { connectDb } from "./config/db.js";
import { Place } from "./models/index.js";
import { startPipelineCron } from "./pipeline/cron.js";
import { syncPlaces } from "./pipeline/place.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "../..");

dotenv.config({ path: path.join(ROOT_DIR, ".env") });
dotenv.config({ path: path.join(ROOT_DIR, "server", ".env") });

async function boot() {
  await connectDb();
  if ((await Place.countDocuments({})) === 0) {
    const n = await syncPlaces();
    console.info(`Synced ${n} places from config/places.yaml`);
  }

  const app = createApp();
  const port = Number(process.env.PORT) || 5000;
  app.listen(port, () => {
    console.info(`HackRadar MERN API listening on http://localhost:${port}`);
  });

  startPipelineCron();
}

boot().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
