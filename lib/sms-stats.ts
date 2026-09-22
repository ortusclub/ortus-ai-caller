import { kvGet, kvSet } from "./db";
import { startOfDayIn } from "./time";
import { DAILY_SMS_LIMIT, fromNumber, listMessages, SMS_DAY_TZ, twilioConfigured } from "./twilio";

export type SmsStats = {
  from: string;
  limit: number;
  today: { date: string; sent: number; failed: number };
  days: { date: string; sent: number; failed: number }[]; // oldest -> today
  updatedAt: string;
};

const dayKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: SMS_DAY_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/**
 * Last 7 days of texts sent from our Twilio number, bucketed by Rome day like the
 * sheet's "Daily SMS Limit Tracker". Cached for 60s so page loads don't hammer Twilio.
 */
export async function smsStats(): Promise<SmsStats | null> {
  if (!twilioConfigured()) return null;
  const cached = await kvGet("sms_stats");
  if (cached && Date.now() - new Date(cached.updated_at).getTime() < 60_000) {
    return JSON.parse(cached.value) as SmsStats;
  }

  const now = new Date();
  const since = startOfDayIn(SMS_DAY_TZ, new Date(now.getTime() - 6 * 86400_000));
  const from = fromNumber();
  const msgs = await listMessages({ From: from, "DateSent>": since.toISOString().slice(0, 10) }, 10);

  const days = new Map<string, { date: string; sent: number; failed: number }>();
  for (let i = 6; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86400_000));
    days.set(key, { date: key, sent: 0, failed: 0 });
  }
  for (const m of msgs) {
    if (!m.direction.startsWith("outbound")) continue;
    const at = new Date(m.date_sent ?? m.date_created);
    if (at < since) continue;
    const bucket = days.get(dayKey(at));
    if (!bucket) continue;
    bucket.sent++;
    if (m.status === "failed" || m.status === "undelivered") bucket.failed++;
  }

  const list = [...days.values()];
  const stats: SmsStats = {
    from,
    limit: DAILY_SMS_LIMIT,
    today: list[list.length - 1],
    days: list,
    updatedAt: now.toISOString(),
  };
  await kvSet("sms_stats", JSON.stringify(stats));
  return stats;
}
