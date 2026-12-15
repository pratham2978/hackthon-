import { Send } from "../models/index.js";

/** Reserve (userId, istDate, channel) before sending. False means already claimed. */
export async function claimSend(userId, istDate, channel) {
  try {
    await Send.create({ userId, istDate, channel, status: "sent", sentAt: new Date() });
    return true;
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
}

export async function markSend(userId, istDate, channel, status) {
  await Send.updateOne({ userId, istDate, channel }, { $set: { status, sentAt: new Date() } });
}
