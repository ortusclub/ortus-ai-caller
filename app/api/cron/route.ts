import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { dispatch, pollInboundReplies, reconcileStaleCalls, retryWaitingSms } from "@/lib/engine";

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
  const running = await sql`select id from campaigns where status = 'running'`;
  for (const c of running) {
    try {
      await dispatch(c.id);
    } catch (e) {
      console.error("dispatch", c.id, e);
    }
  }
  result.running = running.length;
  try {
    result.smsRetried = await retryWaitingSms();
  } catch (e) {
    result.smsRetryError = String(e);
  }
  try {
    result.replies = await pollInboundReplies();
  } catch (e) {
    result.repliesError = String(e);
  }
  return NextResponse.json(result);
}
