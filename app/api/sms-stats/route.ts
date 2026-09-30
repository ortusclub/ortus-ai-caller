import { after, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { cachedSmsStats, smsStats } from "@/lib/sms-stats";

export const maxDuration = 60;

/**
 * Serves the cached figures immediately and refreshes them after the response, so the
 * dashboard never waits on Twilio (a cold rebuild takes several seconds).
 */
export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { value, stale } = await cachedSmsStats();
  if (value) {
    if (stale) after(() => smsStats().catch((e) => console.error("smsStats refresh", e)));
    return NextResponse.json({ stats: value, stale });
  }
  try {
    return NextResponse.json({ stats: await smsStats(), stale: false });
  } catch (e) {
    return NextResponse.json({ stats: null, error: e instanceof Error ? e.message : String(e) });
  }
}
