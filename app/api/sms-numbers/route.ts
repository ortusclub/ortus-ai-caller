import { after, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { kvCached, kvSetJson } from "@/lib/db";
import { fromNumber, listSmsNumbers, twilioConfigured, type SmsNumber } from "@/lib/twilio";

const CACHE_KEY = "sms_numbers";
const TTL_MS = 60 * 60_000;

async function refresh(): Promise<SmsNumber[]> {
  const numbers = await listSmsNumbers();
  await kvSetJson(CACHE_KEY, numbers);
  return numbers;
}

/** The numbers a campaign can send from. Cached — Twilio takes seconds to answer. */
export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!twilioConfigured()) return NextResponse.json({ numbers: [], default: "" });
  const { value, stale } = await kvCached<SmsNumber[]>(CACHE_KEY, TTL_MS);
  if (value?.length) {
    if (stale) after(() => refresh().catch((e) => console.error("sms numbers refresh", e)));
    return NextResponse.json({ numbers: value, default: fromNumber() });
  }
  try {
    return NextResponse.json({ numbers: await refresh(), default: fromNumber() });
  } catch (e) {
    return NextResponse.json({ numbers: [], default: fromNumber(), error: e instanceof Error ? e.message : String(e) });
  }
}
