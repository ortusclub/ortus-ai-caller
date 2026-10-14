import { kvCached, kvGet, kvSet, kvSetJson, sql } from "./db";
import {
  accountWindow,
  dailyOutboundCounts,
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
  window: SmsWindow; // what Twilio counts right now; `ours` is read from our own log
  rejectedInWindow: number; // messages Twilio refused with 63038
  // The window rolls, so nothing "resets": capacity returns as old messages age out.
  nextSlotAt: string | null; // when the oldest message leaves the window (one slot frees)
  underLimitAt: string | null; // when enough have aged out to be under the app limit
  days: { date: string; total: number; ours: number; failed: number }[]; // oldest -> today
  updatedAt: string;
};

const dayKey = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: SMS_DAY_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

const STATS_TTL_MS = 60_000;

/** Cached value (may be stale) + whether a refresh is due. Never calls Twilio. */
export async function cachedSmsStats() {
  return kvCached<SmsStats>("sms_stats", STATS_TTL_MS);
}

/** Cached if fresh, otherwise recomputed. Talks to Twilio, so keep it off render paths. */
export async function smsStats(): Promise<SmsStats | null> {
  if (!twilioConfigured()) return null;
  const { value, stale } = await cachedSmsStats();
  if (value && !stale) return value;

  const now = new Date();
  const from = fromNumber();
  // Only the rolling window needs the message list (for the per-number split); the 7-day
  // history comes from Twilio's usage records, which is one request instead of a week of pages.
  const windowStart = new Date(now.getTime() - SMS_WINDOW_HOURS * 3600_000);
  // "Ours" comes from our own message log, not from the number: campaigns choose which
  // number they text from, and other Ortus systems send from those same numbers — counting
  // by number credited this app with texts it never sent.
  const [inWindow, usage, ourMessages] = await Promise.all([
    outboundSince(windowStart),
    dailyOutboundCounts(7),
    sql`select created_at from sms_messages
         where direction = 'outbound' and created_at > ${new Date(now.getTime() - 7 * 86400_000).toISOString()}`,
  ]);
  const ourTimes = (ourMessages as unknown as { created_at: string }[]).map((m) => new Date(m.created_at));
  const oursInWindow = ourTimes.filter((t) => t > windowStart).length;
  const accepted = inWindow.filter(wasAccepted);
  const byNumber: Record<string, number> = {};
  for (const m of accepted) byNumber[m.from] = (byNumber[m.from] ?? 0) + 1;

  const days = new Map<string, { date: string; total: number; ours: number; failed: number }>();
  for (let i = 6; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86400_000));
    days.set(key, { date: key, total: usage[key] ?? 0, ours: 0, failed: 0 });
  }
  // "failed" is only known for the messages we listed (the last 24h); "ours" is whatever
  // this app recorded itself sending.
  for (const m of inWindow) {
    if (!wasAccepted(m)) continue;
    const bucket = days.get(dayKey(new Date(m.date_sent ?? m.date_created)));
    if (!bucket) continue;
    if (m.status === "failed" || m.status === "undelivered") bucket.failed++;
  }
  for (const t of ourTimes) {
    const bucket = days.get(dayKey(t));
    if (bucket) bucket.ours++;
  }

  // When does capacity come back? Each accepted message frees its slot 24h after it was sent.
  const times = accepted
    .map((m) => new Date(m.date_sent ?? m.date_created).getTime())
    .sort((a, b) => a - b);
  const ageOut = (nth: number) => (times.length >= nth && nth > 0 ? new Date(times[nth - 1] + SMS_WINDOW_HOURS * 3600_000).toISOString() : null);
  const over = accepted.length - SMS_APP_LIMIT + 1;

  const stats: SmsStats = {
    from,
    accountLimit: SMS_ACCOUNT_LIMIT,
    appLimit: SMS_APP_LIMIT,
    windowHours: SMS_WINDOW_HOURS,
    window: { total: accepted.length, ours: oursInWindow, byNumber, since: windowStart.toISOString() },
    rejectedInWindow: inWindow.filter((m) => String(m.error_code ?? "") === TWILIO_DAILY_LIMIT_CODE).length,
    nextSlotAt: ageOut(1),
    underLimitAt: over > 0 ? ageOut(over) : null,
    days: [...days.values()],
    updatedAt: now.toISOString(),
  };
  await kvSetJson("sms_stats", stats);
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
