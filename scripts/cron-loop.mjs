// Calls this app's own /api/cron every minute, inside the same container.
//
// Replaces the external every-minute trigger (Vercel cron, then Cloud Scheduler)
// after the move to DigitalOcean App Platform (2026-10-21), which has no
// every-minute HTTP scheduler. App Platform runs one always-on instance, so one
// loop per container fires exactly one tick per minute.
//
// Enabled with CRON_LOOP=1. Never overlaps: the next tick waits for the
// previous request to finish. A failed tick is logged and the loop carries on.
const enabled = process.env.CRON_LOOP === "1";
const secret = process.env.CRON_SECRET;
const port = process.env.PORT || "3000";
const url = `http://127.0.0.1:${port}/api/cron`;
const INTERVAL_MS = 60_000;

if (!enabled) process.exit(0);
if (!secret) {
  console.error("[cron-loop] CRON_SECRET is not set — not starting");
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log(`[cron-loop] every ${INTERVAL_MS / 1000}s → ${url}`);
await sleep(20_000); // let the server finish booting

for (;;) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(110_000),
    });
    if (!res.ok) console.error(`[cron-loop] tick → HTTP ${res.status}`);
  } catch (e) {
    console.error(`[cron-loop] tick failed: ${e?.message || e}`);
  }
  await sleep(Math.max(1_000, INTERVAL_MS - (Date.now() - started)));
}
