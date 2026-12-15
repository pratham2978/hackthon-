import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { connectDb, disconnectDb } from "../config/db.js";
import { Event } from "../models/index.js";
import { upsertEvents } from "./dbOps.js";
import { makeEventRecord } from "./normalize.js";
import { geocodeEvents, syncPlaces } from "./place.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "../../..");

const daysFromNow = (n) => new Date(Date.now() + n * 86_400_000);

function demoRecords() {
  return [
    makeEventRecord({
      source: "devfolio",
      sourceId: "demo-pune-ai-sprint",
      url: "https://demo-pune-ai.devfolio.co/",
      title: "Pune AI Builders Sprint",
      organizer: "Pune Open Source Collective",
      mode: "offline",
      city: "Pune",
      country: "India",
      regDeadline: daysFromNow(4),
      startDate: daysFromNow(7),
      endDate: daysFromNow(8),
      prizeText: "₹1,00,000",
      themes: ["AI/ML", "Web", "Beginner Friendly"],
      teamSize: "2-4",
      registrations: 310,
    }),
    makeEventRecord({
      source: "devpost",
      sourceId: "demo-global-agents-hack",
      url: "https://demo-agents.devpost.com/",
      title: "Autonomous Agents Global Hack",
      organizer: "Open Builders",
      mode: "online",
      regDeadline: daysFromNow(6),
      startDate: daysFromNow(1),
      endDate: daysFromNow(14),
      submissionDeadline: daysFromNow(14),
      prizeText: "$15,000",
      themes: ["AI", "LLM", "Full Stack"],
      teamSize: "1-4",
      registrations: 1240,
    }),
    makeEventRecord({
      source: "unstop",
      sourceId: "demo-mumbai-fintech-hack",
      url: "https://unstop.com/hackathons/demo-mumbai-fintech",
      title: "Mumbai FinTech & Web3 Challenge",
      organizer: "IIT Bombay Tech Cell",
      mode: "hybrid",
      city: "Mumbai",
      country: "India",
      regDeadline: daysFromNow(2),
      endDate: daysFromNow(10),
      prizeText: "₹2,50,000",
      themes: ["Web3", "Blockchain", "Security"],
      eligibility: "Engineering Students",
      teamSize: "2-3",
      registrations: 580,
    }),
    makeEventRecord({
      source: "devpost",
      sourceId: "demo-climate-hardware",
      url: "https://demo-climate-iot.devpost.com/",
      title: "Smart Grid & IoT Hardware Hack",
      organizer: "Bengaluru Makers Lab",
      mode: "offline",
      city: "Bengaluru",
      country: "India",
      regDeadline: daysFromNow(11),
      startDate: daysFromNow(15),
      endDate: daysFromNow(17),
      submissionDeadline: daysFromNow(17),
      prizeText: "₹75,000",
      themes: ["IoT", "Hardware", "Data"],
      teamSize: "2-5",
      registrations: 195,
    }),
    makeEventRecord({
      source: "unstop",
      sourceId: "demo-cyber-ctf-open",
      url: "https://unstop.com/competitions/demo-cyber-ctf",
      title: "National AppSec & CTF Open",
      organizer: "CyberSec India",
      mode: "online",
      regDeadline: daysFromNow(3),
      endDate: daysFromNow(5),
      prizeText: "₹50,000",
      themes: ["Cybersecurity", "CTF"],
      teamSize: "1-3",
      registrations: 840,
    }),
    makeEventRecord({
      source: "devfolio",
      sourceId: "demo-design-data-weekend",
      url: "https://demo-design-data.devfolio.co/",
      title: "Design & Data Visualization Weekend",
      organizer: "COEP Design Club",
      mode: "offline",
      city: "Pune",
      country: "India",
      regDeadline: daysFromNow(9),
      startDate: daysFromNow(12),
      endDate: daysFromNow(13),
      prizeText: "₹40,000",
      themes: ["Design", "Data Analytics", "UI/UX"],
      teamSize: "1-2",
      registrations: 145,
    }),
  ];
}

export async function seedDatabase({ withDemo = false } = {}) {
  const placesSynced = await syncPlaces();
  let demoInserted = 0;

  if (withDemo) {
    const recs = demoRecords();
    const bySource = new Map();
    for (const r of recs) {
      if (!bySource.has(r.source)) bySource.set(r.source, []);
      bySource.get(r.source).push(r);
    }
    for (const list of bySource.values()) {
      const outcomes = await upsertEvents(list);
      demoInserted += outcomes.filter((o) => o === "new").length;
    }
    await geocodeEvents();

    // Provide default summaries & kinds for demo events so cards look rich out of the box
    const kinds = {
      "Pune AI Builders Sprint": ["hackathon", "Build and ship an applied AI prototype with local builders over a weekend in Pune."],
      "Autonomous Agents Global Hack": ["hackathon", "Create tool-using AI agents and automated developer workflows in a global online sprint."],
      "Mumbai FinTech & Web3 Challenge": ["hackathon", "Design secure decentralized finance or payment tools in a hybrid campus-and-online challenge."],
      "Smart Grid & IoT Hardware Hack": ["hackathon", "Prototype embedded sensors and energy telemetry dashboards with hardware teams."],
      "National AppSec & CTF Open": ["contest", "Solve web security, cryptography, and reverse-engineering challenges in a timed CTF."],
      "Design & Data Visualization Weekend": ["hackathon", "Turn open civic datasets into interactive visual stories and clean web interfaces."],
    };
    for (const [title, [kind, summary]] of Object.entries(kinds)) {
      await Event.updateOne({ title, summary: null }, { $set: { kind, summary } });
    }
  }

  return { placesSynced, demoInserted };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  dotenv.config({ path: path.join(ROOT_DIR, ".env") });
  dotenv.config({ path: path.join(ROOT_DIR, "server", ".env") });
  const forceDemo = process.argv.includes("--demo");
  connectDb()
    .then(async () => {
      const existingCount = await Event.countDocuments({});
      const res = await seedDatabase({ withDemo: forceDemo || existingCount === 0 });
      console.info("Seed complete:", res);
      await disconnectDb();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await disconnectDb().catch(() => {});
      process.exit(1);
    });
}
