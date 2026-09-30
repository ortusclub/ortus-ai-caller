import { after, NextResponse } from "next/server";
import { currentViewer } from "@/lib/auth";
import { cachedSmsStats, smsStats } from "@/lib/sms-stats";
import { smsQueue } from "@/lib/sms-queue";

export const maxDuration = 60;

/**
 * Serves the cached figures immediately and refreshes them after the response, so the
 * dashboard never waits on Twilio (a cold rebuild takes several seconds).
 */
export async function GET() {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // The queue lives in our own database, so it's always read fresh.
  const [{ value, stale }, queue] = await Promise.all([cachedSmsStats(), smsQueue(viewer)]);
  if (value) {
    if (stale) after(() => smsStats().catch((e) => console.error("smsStats refresh", e)));
    return NextResponse.json({ stats: value, queue, stale });
  }
  try {
    return NextResponse.json({ stats: await smsStats(), queue, stale: false });
  } catch (e) {
    return NextResponse.json({ stats: null, queue, error: e instanceof Error ? e.message : String(e) });
  }
}
