import { addDaysYmd, istToday } from "../lib/ist.js";
import { Login, Run, User } from "../models/index.js";

const DAYS = 30;
const DAY_MS = 86_400_000;

function istDaySeries(now) {
  const endYmd = istToday(now);
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    days.push(addDaysYmd(endYmd, -i));
  }
  return days;
}

export async function adminStats(now = new Date()) {
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
  const windowStart = new Date(now.getTime() - (DAYS + 1) * DAY_MS);
  const days = istDaySeries(now);

  const [
    totalUsers,
    newUsers7d,
    onboardedCount,
    activeUsersList,
    loginAgg,
    signupAgg,
    emailUsers,
    discordUsers,
    whatsappUsers,
    latestRun,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ createdAt: { $gt: sevenDaysAgo, $lte: now } }),
    User.countDocuments({ onboardedAt: { $ne: null } }),
    Login.distinct("userId", { at: { $gt: sevenDaysAgo, $lte: now } }),
    Login.aggregate([
      { $match: { at: { $gte: windowStart, $lte: now } } },
      {
        $group: {
          _id: {
            day: { $dateToString: { format: "%Y-%m-%d", date: "$at", timezone: "Asia/Kolkata" } },
            method: "$method",
          },
          count: { $sum: 1 },
        },
      },
    ]),
    User.aggregate([
      { $match: { createdAt: { $gte: windowStart, $lte: now } } },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" },
          },
          count: { $sum: 1 },
        },
      },
    ]),
    User.countDocuments({
      preferences: { $ne: null },
      $or: [
        { "preferences.channels.digest": "email" },
        { "preferences.channels.ping": "email" },
        { "preferences.channels.reminders": "email" },
      ],
    }),
    User.countDocuments({
      preferences: { $ne: null },
      $or: [
        { "preferences.channels.digest": "discord" },
        { "preferences.channels.ping": "discord" },
        { "preferences.channels.reminders": "discord" },
      ],
    }),
    User.countDocuments({
      preferences: { $ne: null },
      $or: [
        { "preferences.channels.digest": "whatsapp" },
        { "preferences.channels.ping": "whatsapp" },
        { "preferences.channels.reminders": "whatsapp" },
      ],
    }),
    Run.findOne({}).sort({ startedAt: -1 }).lean(),
  ]);

  const onboardedPct =
    totalUsers === 0 ? 0 : Math.round((onboardedCount / totalUsers) * 1000) / 10;

  const loginMap = new Map(days.map((d) => [d, { day: d, discord: 0, email: 0, google: 0 }]));
  for (const row of loginAgg) {
    const entry = loginMap.get(row._id.day);
    if (entry && (row._id.method === "discord" || row._id.method === "email" || row._id.method === "google")) {
      entry[row._id.method] = row.count;
    }
  }

  const signupMap = new Map(days.map((d) => [d, 0]));
  for (const row of signupAgg) {
    if (signupMap.has(row._id)) signupMap.set(row._id, row.count);
  }

  return {
    totalUsers,
    newUsers7d,
    activeUsers7d: activeUsersList.length,
    onboardedPct,
    loginsByDay: days.map((d) => loginMap.get(d)),
    signupsByDay: days.map((d) => ({ day: d, count: signupMap.get(d) ?? 0 })),
    channelAdoption: {
      email: emailUsers,
      discord: discordUsers,
      whatsapp: whatsappUsers,
    },
    lastPipelineRun: latestRun
      ? {
          startedAt: new Date(latestRun.startedAt).toISOString(),
          status: latestRun.status,
          notificationsSent: Number(latestRun.notificationsSent ?? 0),
        }
      : null,
  };
}
