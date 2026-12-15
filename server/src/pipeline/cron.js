import cron from "node-cron";
import { runPipeline } from "./run.js";

/**
 * Schedules the daily pipeline at 23:17 UTC (= 04:47 IST) when ENABLE_PIPELINE_CRON=true.
 */
export function startPipelineCron() {
  if (process.env.ENABLE_PIPELINE_CRON !== "true") return null;

  let running = false;
  const task = cron.schedule(
    "17 23 * * *",
    async () => {
      if (running) {
        console.warn("pipeline cron skipped: previous run still active");
        return;
      }
      running = true;
      try {
        await runPipeline("schedule");
      } catch (err) {
        console.error("scheduled pipeline run failed:", err);
      } finally {
        running = false;
      }
    },
    { timezone: "UTC" },
  );

  console.info("pipeline cron scheduled for 23:17 UTC (04:47 IST)");
  return task;
}
