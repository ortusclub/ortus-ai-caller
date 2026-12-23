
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

// Our own test phones: the "texted recently" rule is skipped for these only, so a test can be repeated
// (Sam, 23 Dec 2026). Comma-separated in SMS_TEST_NUMBERS; never put a contact's number here.
const digits = (n: string) => n.replace(/\D/g, "");
export function isTestNumber(to: string): boolean {
  const list = (process.env.SMS_TEST_NUMBERS ?? "+393513026101").split(",").map(digits).filter(Boolean);
  return list.includes(digits(to));
}

export async function textedRecently(to: string, fromOverride?: string): Promise<boolean> {
  if (isTestNumber(to)) return false;
  const from = fromOverride || creds().from;
  const since = new Date(Date.now() - (SMS_GAP_DAYS - 1) * 86400_000);
  const msgs = await listMessages({ From: from, To: to, "DateSent>": utcDate(since) }, 1);
  return msgs.length > 0;
}

/** Twilio's current word on one message we sent: its status and, if it failed, the error code. */
export async function messageStatus(messageSid: string): Promise<{ status: string; error_code: number | string | null }> {
  const { sid, auth } = creds();
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages/${encodeURIComponent(messageSid)}.json`, {
    headers: { Authorization: auth },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { status: String(j.status ?? ""), error_code: j.error_code ?? null };
}

export async function sendSms(to: string, body: string, fromOverride?: string): Promise<string> {
  const { sid, from: fallback, auth } = creds();
  const from = fromOverride || fallback;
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

/**
 * Inbound replies since the given time, to every number a campaign can send from —
 * a reply comes back to whichever number texted the lead, not always the default one.
 */
export async function inboundSince(since: Date): Promise<TwilioMessage[]> {
  const { from } = creds();
  const numbers = [...new Set([from, ...ALLOWED_SMS_NUMBERS])];
  const pages = await Promise.all(
    numbers.map((to) => listMessages({ To: to, "DateSent>": utcDate(since) }, 2).catch(() => [] as TwilioMessage[])),
  );
  const seen = new Set<string>();
  return pages
    .flat()
    .filter((m) => m.direction === "inbound" && new Date(m.date_sent ?? m.date_created) > since)
    .filter((m) => !seen.has(m.sid) && seen.add(m.sid));
}

/**
 * Rings the lead for MISSED_CALL_RING_SECONDS and hangs up — no AI, no connection, so
 * they just see a missed call. <Hangup/> also drops it instantly if they do pick up.
 * Returns the Twilio call SID.
 */
export async function placeMissedCall(to: string, fromOverride?: string): Promise<string> {
  const { sid, from: fallback, auth } = creds();
  const from = fromOverride || fallback;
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

const xmlEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export const VM_DROP_RING_CAP_SECONDS = Number(process.env.VM_DROP_RING_CAP_SECONDS || 5);
export const VM_DROP_GAP_MS = Number(process.env.VM_DROP_GAP_MS || 2000);
export const VM_DROP_PAUSE_SECONDS = Number(process.env.VM_DROP_PAUSE_SECONDS || 6);
// A generative voice: the sheet's Polly.Joanna-Neural "sounded very AI" (Sam, 23 Dec 2026). Any Twilio <Say> voice works.
export const VM_DROP_VOICE = process.env.VM_DROP_VOICE || "Google.en-US-Chirp3-HD-Aoede";

/**
 * Voicemail drop, the "double call" from the Simple Automated Calling sheet (its placeDoubleCallVoicemail_):
 * call 1 rings briefly to engage the line; call 2, placed while it rings, should land in voicemail, waits out
 * the greeting and reads the message; call 1 is then cancelled, so the person sees a short missed call and a
 * voicemail. Best effort: with call waiting the second call may just ring, and someone who answers it hears
 * the message. Returns call 2's SID.
 */
export async function placeDoubleCallVoicemail(to: string, message: string, fromOverride?: string): Promise<string> {
  const { sid, from: fallback, auth } = creds();
  const from = fromOverride || fallback;
  const base = `https://api.twilio.com/2010-04-01/Accounts/${sid}`;
  const post = (path: string, params: Record<string, string>) =>
    fetch(base + path, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    });
  const fail = async (label: string, res: Response) => {
    const text = await res.text();
    let msg = text.slice(0, 200);
    try {
      const j = JSON.parse(text);
      msg = `${j.code}: ${j.message}`;
    } catch {}
    return new Error(`Twilio ${res.status} (${msg}) [${label}]`);
  };
  const c1 = await post("/Calls.json", { To: to, From: from, Timeout: String(VM_DROP_RING_CAP_SECONDS), Twiml: "<Response><Hangup/></Response>" });
  if (!c1.ok) throw await fail("call 1", c1);
  const call1 = (await c1.json()).sid as string;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const st = (await (await fetch(`${base}/Calls/${call1}.json`, { headers: { Authorization: auth }, cache: "no-store" })).json()).status;
      if (["ringing", "in-progress", "completed", "canceled", "busy", "no-answer", "failed"].includes(st)) break;
    } catch {}
  }
  const twiml = `<Response><Pause length="${VM_DROP_PAUSE_SECONDS}"/><Say voice="${VM_DROP_VOICE}">${xmlEscape(message)}</Say><Hangup/></Response>`;
  const c2 = await post("/Calls.json", { To: to, From: from, Timeout: "40", Twiml: twiml });
  await new Promise((r) => setTimeout(r, VM_DROP_GAP_MS));
  await post(`/Calls/${call1}.json`, { Status: "canceled" }).catch(() => null);
  if (!c2.ok) throw await fail("call 2", c2);
  return (await c2.json()).sid as string;
}

/**
 * First half of a drop call made with the AI caller: ring the phone so the line is busy, then let the caller's
 * own call (placed straight after) land in voicemail and leave the message in the caller's voice. Returns a
 * function that cancels this ring. `<Hangup/>` drops it at once if the person picks it up.
 */
export async function engageLine(to: string, fromOverride?: string): Promise<() => Promise<void>> {
  const { sid, from: fallback, auth } = creds();
  const from = fromOverride || fallback;
  const base = `https://api.twilio.com/2010-04-01/Accounts/${sid}`;
  const headers = { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" };
  const res = await fetch(`${base}/Calls.json`, {
    method: "POST",
    headers,
    body: new URLSearchParams({ To: to, From: from, Timeout: String(ENGAGE_RING_CAP_SECONDS), Twiml: "<Response><Hangup/></Response>" }),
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
  const callSid = JSON.parse(text).sid as string;
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const st = (await (await fetch(`${base}/Calls/${callSid}.json`, { headers: { Authorization: auth }, cache: "no-store" })).json()).status;
      if (["ringing", "in-progress", "completed", "canceled", "busy", "no-answer", "failed"].includes(st)) break;
    } catch {}
  }
  return async () => {
    await fetch(`${base}/Calls/${callSid}.json`, { method: "POST", headers, body: new URLSearchParams({ Status: "canceled" }) }).catch(() => null);
  };
}
// The ring can never last longer than this, even if the cancel is late; and how long it is held after the
// caller's own call is placed, so that call arrives while the line is still busy.
export const ENGAGE_RING_CAP_SECONDS = Number(process.env.ENGAGE_RING_CAP_SECONDS || 15);
export const ENGAGE_HOLD_MS = Number(process.env.ENGAGE_HOLD_MS || 5000);

/**
 * What became of a call we placed: Twilio's status, how long it was connected, and the first error Twilio
 * logged while running it (a bad <Say> voice shows up here, not when the call is created).
 */
export async function callOutcome(callSid: string): Promise<{ status: string; seconds: number; error: string }> {
  const { sid, auth } = creds();
  const base = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls/${encodeURIComponent(callSid)}`;
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { Authorization: auth }, cache: "no-store" });
    return res.ok ? await res.json() : {};
  };
  const call = await get(`${base}.json`);
  const notes = await get(`${base}/Notifications.json`);
  const first = (notes.notifications ?? [])[0] as { error_code?: string; message_text?: string } | undefined;
  let error = "";
  if (first) {
    const msg = new URLSearchParams(first.message_text ?? "").get("Msg") ?? "";
    error = `Twilio error ${first.error_code ?? "?"}${msg ? `: ${msg.slice(0, 140)}` : ""}`;
  }
  return { status: String(call.status ?? "unknown"), seconds: Number(call.duration ?? 0), error };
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

/** A number on the account that can send texts. */
export type SmsNumber = { phone: string; label: string; ukOnly: boolean };

/**
 * The UK number is registered for domestic traffic only, so it can text +44 numbers
 * and nothing else — the same rule the sheet spells out in its red notes box.
 */
export function ukOnlyNumber(phone: string): boolean {
  return phone.replace(/\D/g, "").startsWith("44");
}

export function canTextFrom(from: string, to: string): true | string {
  if (ukOnlyNumber(from) && !to.replace(/\D/g, "").startsWith("44")) {
    return "the UK number can only text UK (+44) numbers";
  }
  return true;
}

/**
 * The account has a dozen SMS-capable numbers, but several belong to individuals. The
 * picker offers the same three the sheet's dropdown does, overridable with SMS_NUMBERS.
 */
export const ALLOWED_SMS_NUMBERS = (process.env.SMS_NUMBERS || "+14159697673,+12242316740,+447723449423")
  .split(",")
  .map((n) => n.trim())
  .filter(Boolean);

/** SMS-capable numbers on the account, for the per-campaign picker. */
export async function listSmsNumbers(): Promise<SmsNumber[]> {
  const { sid, auth } = creds();
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PageSize=100`,
    { headers: { Authorization: auth }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return (data.incoming_phone_numbers ?? [])
    .filter((n: { capabilities?: { sms?: boolean }; phone_number: string }) =>
      Boolean(n.capabilities?.sms) && ALLOWED_SMS_NUMBERS.includes(n.phone_number),
    )
    .map((n: { phone_number: string; friendly_name: string }) => ({
      phone: n.phone_number,
      label: n.friendly_name,
      ukOnly: ukOnlyNumber(n.phone_number),
    }))
    .sort((a: SmsNumber, b: SmsNumber) => a.phone.localeCompare(b.phone));
}
