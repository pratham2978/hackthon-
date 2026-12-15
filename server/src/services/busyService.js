import mongoose from "mongoose";
import { istToday } from "../lib/ist.js";
import { BusyPeriod } from "../models/index.js";
import { ValidationError } from "./prefsService.js";

export const MAX_PERIODS = 20;
export const MAX_LABEL = 40;
const MAX_SPAN_DAYS = 366;
const IST_OFFSET_MS = 330 * 60_000;
const PHYSICAL_MODES = new Set(["offline", "hybrid"]);

function dayNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms / 86_400_000;
}

export function validateBusy(input, today = istToday()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError("body");
  }
  const { startsOn, endsOn, label } = input;
  const start = dayNumber(startsOn);
  const end = dayNumber(endsOn);
  if (start === null) {
    throw new ValidationError("startsOn", "Start date must be a real date (YYYY-MM-DD).");
  }
  if (end === null) {
    throw new ValidationError("endsOn", "End date must be a real date (YYYY-MM-DD).");
  }
  if (end < start) {
    throw new ValidationError("endsOn", "The end date cannot be before the start date.");
  }
  if (end - start > MAX_SPAN_DAYS) {
    throw new ValidationError("endsOn", "A busy period can span at most 366 days.");
  }
  if (end < dayNumber(today)) {
    throw new ValidationError("endsOn", "The end date cannot be in the past.");
  }
  const text =
    typeof label === "string" ? label.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
  if (!text || text.length > MAX_LABEL) {
    throw new ValidationError("label", `Give it a label of 1 to ${MAX_LABEL} characters.`);
  }
  return { startsOn, endsOn, label: text };
}

function istDate(value) {
  if (!value) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Label of the first busy period an event clashes with, else null.
 * Offline/hybrid events clash when start..end overlaps a period;
 * a submission deadline inside a period clashes for any mode.
 */
export function clashLabel(mode, start, end, submit, periods) {
  const s = istDate(start);
  const e = istDate(end);
  const first = s ?? e;
  const last = e ?? s;
  const submitDay = istDate(submit);
  const physical = mode !== null && PHYSICAL_MODES.has(mode) && first !== null && last !== null;
  const sorted = [...periods].sort(
    (a, b) =>
      (a.startsOn < b.startsOn ? -1 : a.startsOn > b.startsOn ? 1 : 0) ||
      (a.endsOn < b.endsOn ? -1 : a.endsOn > b.endsOn ? 1 : 0),
  );
  for (const p of sorted) {
    if (physical && first <= p.endsOn && last >= p.startsOn) return p.label;
    if (submitDay !== null && p.startsOn <= submitDay && submitDay <= p.endsOn) return p.label;
  }
  return null;
}

export async function listBusy(uid) {
  const rows = await BusyPeriod.find({ userId: uid })
    .sort({ startsOn: 1, endsOn: 1, _id: 1 })
    .lean();
  return rows.map((r) => ({
    id: r._id.toString(),
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    label: r.label,
  }));
}

let busyQueue = Promise.resolve();
function serializeBusy(fn) {
  const run = busyQueue.then(fn, fn);
  busyQueue = run.catch(() => {});
  return run;
}

export async function addBusy(uid, input) {
  return serializeBusy(async () => {
    const count = await BusyPeriod.countDocuments({ userId: uid });
    if (count >= MAX_PERIODS) return null;
    const created = await BusyPeriod.create({
      userId: uid,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      label: input.label,
    });
    return {
      id: created._id.toString(),
      startsOn: created.startsOn,
      endsOn: created.endsOn,
      label: created.label,
    };
  });
}

export async function deleteBusy(uid, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return false;
  const res = await BusyPeriod.deleteOne({ _id: id, userId: uid });
  return res.deletedCount > 0;
}
