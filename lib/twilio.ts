
// Twilio SMS. Dedup and the send limit are computed from Twilio's own message log, so they
// count every system sending from this account (this app, the sheet, and anything else).

// Twilio rejects with error 63038 once the WHOLE ACCOUNT has had 500 messages accepted
// in a rolling 24h window — every number, every system (this app, the sheet, and whatever
// else sends from +447723449423 / +14159697673). We stop earlier so we never take the
// last slots.
export const SMS_ACCOUNT_LIMIT = 500;
export const SMS_APP_LIMIT = Number(process.env.SMS_APP_LIMIT || 450);
export const SMS_WINDOW_HOURS = 24;
export const TWILIO_DAILY_LIMIT_CODE = "63038";
export const SMS_GAP_DAYS = 2;
// Missed-call nudge: how long the phone rings before we give up, so it shows as a
// missed call and never connects. Same 7s the sheet's "Drop Call / Voicemail / Text" uses.
export const MISSED_CALL_RING_SECONDS = Number(process.env.MISSED_CALL_RING_SECONDS || 7); // don't text the same number if we texted it today or yesterday

// Auth: either an API key (TWILIO_API_KEY_SID "SK…" + TWILIO_API_KEY_SECRET, preferred) or the
// account's auth token (TWILIO_AUTH_TOKEN). The account SID ("AC…") is always needed for the URL.
function authPair(): [string, string] | null {
  const e = process.env;
  if (e.TWILIO_API_KEY_SID && e.TWILIO_API_KEY_SECRET) return [e.TWILIO_API_KEY_SID, e.TWILIO_API_KEY_SECRET];
  if (e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN) return [e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN];
  return null;
}

function creds() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const from = process.env.TWILIO_FROM_NUMBER;
  const pair = authPair();
  if (!sid || !from || !pair) throw new Error("Twilio is not configured");
  return { sid, from, auth: "Basic " + Buffer.from(`${pair[0]}:${pair[1]}`).toString("base64") };
}

export function twilioConfigured(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_FROM_NUMBER && authPair());
}

export type TwilioMessage = {
  sid: string;
  from: string;
  to: string;
  body: string;
  status: string;
  error_code: number | string | null;
  date_sent: string | null;
  date_created: string;
  direction: string;
};

export async function listMessages(params: Record<string, string>, maxPages = 5): Promise<TwilioMessage[]> {
  const { sid, auth } = creds();
  const out: TwilioMessage[] = [];
  let url: string | null =
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json?` + new URLSearchParams({ PageSize: "1000", ...params });
  for (let page = 0; url && page < maxPages; page++) {
    const res: Response = await fetch(url, { headers: { Authorization: auth }, cache: "no-store" });
    if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    out.push(...(data.messages ?? []));
    url = data.next_page_uri ? `https://api.twilio.com${data.next_page_uri}` : null;
  }
  return out;
}

function utcDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

// The 7-day history is still bucketed by Rome days, like the sheet's tracker.
export const SMS_DAY_TZ = "Europe/Rome";

export function fromNumber(): string {
  return creds().from;
}

function messageTime(m: TwilioMessage): Date {
  return new Date(m.date_sent ?? m.date_created);
}

/** A message Twilio accepted (rejections for the daily cap never counted against it). */
export function wasAccepted(m: TwilioMessage): boolean {
  return m.direction.startsWith("outbound") && String(m.error_code ?? "") !== TWILIO_DAILY_LIMIT_CODE;
}

/** Every outbound message in the account since `since` (all numbers). */
export async function outboundSince(since: Date): Promise<TwilioMessage[]> {
  // DateSent filters by date only, so fetch from the day before and trim.
  const msgs = await listMessages({ "DateSent>": utcDate(new Date(since.getTime() - 86400_000)) }, 10);
  return msgs.filter((m) => m.direction.startsWith("outbound") && messageTime(m) > since);
}

export type SmsWindow = { total: number; ours: number; byNumber: Record<string, number>; since: string };

/** What Twilio actually counts: accepted messages account-wide in the rolling window. */
export async function accountWindow(): Promise<SmsWindow> {
  const { from } = creds();
  const since = new Date(Date.now() - SMS_WINDOW_HOURS * 3600_000);
  const accepted = (await outboundSince(since)).filter(wasAccepted);
  const byNumber: Record<string, number> = {};
  for (const m of accepted) byNumber[m.from] = (byNumber[m.from] ?? 0) + 1;
  return { total: accepted.length, ours: byNumber[from] ?? 0, byNumber, since: since.toISOString() };
}

export async function textedRecently(to: string): Promise<boolean> {
  const { from } = creds();
  const since = new Date(Date.now() - (SMS_GAP_DAYS - 1) * 86400_000);
  const msgs = await listMessages({ From: from, To: to, "DateSent>": utcDate(since) }, 1);
  return msgs.length > 0;
}

export async function sendSms(to: string, body: string): Promise<string> {
  const { sid, from, auth } = creds();
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: from, To: to, Body: body }),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 200);
    try {
      const j = JSON.parse(text);
      msg = `${j.code}: ${j.message}`;
    } catch {}
    throw new Error(`Twilio ${res.status} (${msg})`);
  }
  return JSON.parse(text).sid;
}

/** Inbound replies to our number since the given time. */
export async function inboundSince(since: Date): Promise<TwilioMessage[]> {
  const { from } = creds();
  const msgs = await listMessages({ To: from, "DateSent>": utcDate(since) }, 2);
  return msgs.filter((m) => m.direction === "inbound" && new Date(m.date_sent ?? m.date_created) > since);
}

/**
 * Rings the lead for MISSED_CALL_RING_SECONDS and hangs up — no AI, no connection, so
 * they just see a missed call. <Hangup/> also drops it instantly if they do pick up.
 * Returns the Twilio call SID.
 */
export async function placeMissedCall(to: string): Promise<string> {
  const { sid, from, auth } = creds();
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      To: to,
      From: from,
      Timeout: String(MISSED_CALL_RING_SECONDS),
      Twiml: "<Response><Hangup/></Response>",
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 200);
    try {
      const j = JSON.parse(text);
      msg = `${j.code}: ${j.message}`;
    } catch {}
    throw new Error(`Twilio ${res.status} (${msg})`);
  }
  return JSON.parse(text).sid;
}

/**
 * Outbound message counts per Rome day from Twilio's usage records — one request for the
 * whole week, instead of paging through thousands of messages.
 */
export async function dailyOutboundCounts(days: number): Promise<Record<string, number>> {
  const { sid, auth } = creds();
  const start = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
  const url =
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Usage/Records/Daily.json?` +
    new URLSearchParams({ Category: "sms-outbound", StartDate: start, PageSize: "50" });
  const res = await fetch(url, { headers: { Authorization: auth }, cache: "no-store" });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const out: Record<string, number> = {};
  for (const r of data.usage_records ?? []) out[r.start_date] = Number(r.count) || 0;
  return out;
}
