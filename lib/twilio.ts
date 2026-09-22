// Twilio SMS. Dedup and the daily cap are computed from Twilio's own message log, so they
// also count texts sent by the Apps Script sheet engine from the same number.

export const DAILY_SMS_LIMIT = 480; // Twilio's real cap is 500; same safety margin as the sheet
export const SMS_GAP_DAYS = 2; // don't text the same number if we texted it today or yesterday

function creds() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) throw new Error("Twilio is not configured");
  return { sid, token, from, auth: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64") };
}

export function twilioConfigured(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}

type TwilioMessage = { sid: string; from: string; to: string; body: string; date_sent: string | null; date_created: string; direction: string };

async function listMessages(params: Record<string, string>, maxPages = 5): Promise<TwilioMessage[]> {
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

export async function sentTodayCount(): Promise<number> {
  const { from } = creds();
  const msgs = await listMessages({ From: from, "DateSent>": utcDate(new Date()) });
  return msgs.length;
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
