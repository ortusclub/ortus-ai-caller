import { kvGet, kvSet } from "./db";
import { startOfDayIn } from "./time";
import {
  accountWindow,
  fromNumber,
  outboundSince,
  SMS_ACCOUNT_LIMIT,
  SMS_APP_LIMIT,
  SMS_DAY_TZ,
  SMS_WINDOW_HOURS,
  TWILIO_DAILY_LIMIT_CODE,
  twilioConfigured,
  wasAccepted,
  type SmsWindow,
} from "./twilio";

export type SmsStats = {
  from: string;
  accountLimit: number; // Twilio's own rolling-24h cap for the whole account
  appLimit: number; // where this app stops, to leave headroom
  windowHours: number;
  window: SmsWindow; // what Twilio counts right now
  rejectedInWindow: number; // messages Twilio refused with 63038
  days: { date: string; total: number; ours: number; failed: number }[]; // oldest -> today
  updatedAt: string;
};

const dayKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: SMS_DAY_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Cached for 60s so page loads don't hammer Twilio. */
export async function smsStats(): Promise<SmsStats | null> {
  if (!twilioConfigured()) return null;
  const cached = await kvGet("sms_stats");
  if (cached && Date.now() - new Date(cached.updated_at).getTime() < 60_000) {
    return JSON.parse(cached.value) as SmsStats;
  }

  const now = new Date();
  const from = fromNumber();
  const since7 = startOfDayIn(SMS_DAY_TZ, new Date(now.getTime() - 6 * 86400_000));
  const all = await outboundSince(since7);

  const windowStart = new Date(now.getTime() - SMS_WINDOW_HOURS * 3600_000);
  const inWindow = all.filter((m) => new Date(m.date_sent ?? m.date_created) > windowStart);
  const accepted = inWindow.filter(wasAccepted);
  const byNumber: Record<string, number> = {};
  for (const m of accepted) byNumber[m.from] = (byNumber[m.from] ?? 0) + 1;

  const days = new Map<string, { date: string; total: number; ours: number; failed: number }>();
  for (let i = 6; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86400_000));
    days.set(key, { date: key, total: 0, ours: 0, failed: 0 });
  }
  for (const m of all) {
    if (!wasAccepted(m)) continue;
    const bucket = days.get(dayKey(new Date(m.date_sent ?? m.date_created)));
    if (!bucket) continue;
    bucket.total++;
    if (m.from === from) bucket.ours++;
    if (m.status === "failed" || m.status === "undelivered") bucket.failed++;
  }

  const stats: SmsStats = {
    from,
    accountLimit: SMS_ACCOUNT_LIMIT,
    appLimit: SMS_APP_LIMIT,
    windowHours: SMS_WINDOW_HOURS,
    window: { total: accepted.length, ours: byNumber[from] ?? 0, byNumber, since: windowStart.toISOString() },
    rejectedInWindow: inWindow.filter((m) => String(m.error_code ?? "") === TWILIO_DAILY_LIMIT_CODE).length,
    days: [...days.values()],
    updatedAt: now.toISOString(),
  };
  await kvSet("sms_stats", JSON.stringify(stats));
  return stats;
}

/** Capacity check used before sending; cached briefly so a burst doesn't re-list Twilio. */
export async function smsCapacity(): Promise<{ ok: boolean; used: number; limit: number }> {
  const cached = await kvGet("sms_window");
  let used: number;
  if (cached && Date.now() - new Date(cached.updated_at).getTime() < 30_000) {
    used = Number(cached.value);
  } else {
    used = (await accountWindow()).total;
    await kvSet("sms_window", String(used));
  }
  return { ok: used < SMS_APP_LIMIT, used, limit: SMS_APP_LIMIT };
}

/** Called after we send, so the cached figure keeps up between refreshes. */
export async function noteSmsSent() {
  const cached = await kvGet("sms_window");
  if (cached) await kvSet("sms_window", String(Number(cached.value) + 1));
}
