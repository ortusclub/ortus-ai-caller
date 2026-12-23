import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { cachedDailySpend, checkSmsDelivery, dailySpend, dispatch, pollInboundReplies, reconcileStaleCalls, retryWaitingSms } from "@/lib/engine";
import { cachedSmsStats, smsStats } from "@/lib/sms-stats";

export const maxDuration = 60;

// Runs every minute (vercel.json). Safety net for the webhook-driven flow:
// resolves stuck calls, refills concurrency slots, resumes after the calling window
// opens, and pulls SMS replies from Twilio.
export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result: Record<string, unknown> = {};
  try {
    result.reconciled = await reconcileStaleCalls();
  } catch (e) {
    result.reconcileError = String(e);
  }
  // Side by side, not one after another: a ring-and-drop campaign holds its tick for the
  // length of the ring, and that shouldn't delay anyone else's within the same minute.
  const running = await sql`select id from campaigns where status = 'running'`;
  await Promise.all(
    running.map((c) => dispatch(c.id).catch((e) => console.error("dispatch", c.id, e))),
  );
  result.running = running.length;
  try {
    result.smsRetried = await retryWaitingSms();
  } catch (e) {
    result.smsRetryError = String(e);
  }
  try {
    result.smsDelivery = await checkSmsDelivery();
  } catch (e) {
    result.smsDeliveryError = String(e);
  }
  try {
    result.replies = await pollInboundReplies();
  } catch (e) {
    result.repliesError = String(e);
  }

  // Keep the dashboard figures warm: Twilio/Vapi lookups take seconds (sometimes tens of
  // seconds), so pages should only ever read the cache.
  try {
    if ((await cachedSmsStats()).stale) {
      await smsStats();
      result.smsStatsRefreshed = true;
    }
  } catch (e) {
    result.smsStatsError = String(e);
  }
  try {
    if ((await cachedDailySpend()).stale) {
      await dailySpend();
      result.spendRefreshed = true;
    }
  } catch (e) {
    result.spendError = String(e);
  }

  return NextResponse.json(result);
}
