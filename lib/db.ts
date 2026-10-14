import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

// Cloud SQL (Postgres) reached via the in-pod cloud-sql-proxy on localhost — plain
// TCP, no TLS (the proxy terminates it). `postgres` gives the same sql`…` tagged-
// template API the code already uses; results are array-like, so call sites that do
// rows[0] / .map / for-of keep working. DATABASE_URL may disable TLS via ?sslmode=disable.
export const sql = postgres(process.env.DATABASE_URL, {
  ssl: false,
  // One long-lived pool for this single-pod app.
  max: 10,
  idle_timeout: 30,
});

export type Campaign = {
  id: string;
  name: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string; // yyyy-mm-dd
  event_time: string; // HH:MM (24h), may be '' on older campaigns
  event_format: string;
  gd_name: string;
  gd_email: string;
  gd_pronouns: string;
  target_audience: string;
  expected_guests: string;
  client_name: string;
  event_context: string;
  created_by: string;
  created_at: string;
  status: "draft" | "running" | "paused" | "completed" | "stopped";
  call_mode: "ai" | "missed_call";
  status_note: string;
  round: number;
  assistant_id: string | null;
  assistant_name: string | null;
  timezone: string | null;
  concurrency: number;
  sms_enabled: boolean;
  sms_template: string;
  sms_from_number: string;
  calls_this_run: number;
  started_at: string | null;
  started_by: string | null;
};

export type Lead = {
  id: string;
  campaign_id: string;
  position: number;
  first_name: string;
  phone: string;
  email: string;
  record_id: string;
  email_verification: string;
  status: string;
  status_detail: string;
  call_id: string | null;
  call_attempt: number;
  voicemail_left_count: number;
  started_at: string | null;
  ended_at: string | null;
  ended_reason: string | null;
  summary: string;
  transcript: string;
  recording_url: string;
  cost: string;
  lead_quality: string;
  corrected_email: string;
  callback_when: string;
  sms_status: string;
  sms_body: string;
  sms_sent_at: string | null;
  last_reply: string;
  last_reply_at: string | null;
};

// campaigns.event_date comes back as a JS Date from the driver; normalise to yyyy-mm-dd.
export function normalizeCampaign(row: Record<string, unknown>): Campaign {
  const d = row.event_date;
  const eventDate =
    d instanceof Date
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      : String(d ?? "");
  return { ...(row as Campaign), event_date: eventDate };
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  const rows = await sql`select * from campaigns where id = ${id}`;
  return rows[0] ? normalizeCampaign(rows[0]) : null;
}

export async function kvGet(key: string): Promise<{ value: string; updated_at: Date } | null> {
  const rows = await sql`select value, updated_at from kv where key = ${key}`;
  return (rows[0] as { value: string; updated_at: Date }) ?? null;
}

/**
 * Serve-stale-then-refresh cache. Returns the cached value straight away when it exists;
 * `stale` says whether the caller should refresh it in the background (after the response).
 * Nothing that talks to Twilio/Vapi should block a page render — those calls take seconds.
 */
export async function kvCached<T>(key: string, ttlMs: number): Promise<{ value: T | null; stale: boolean }> {
  const row = await kvGet(key);
  if (!row) return { value: null, stale: true };
  try {
    return { value: JSON.parse(row.value) as T, stale: Date.now() - new Date(row.updated_at).getTime() > ttlMs };
  } catch {
    return { value: null, stale: true };
  }
}

export async function kvSetJson(key: string, value: unknown) {
  await kvSet(key, JSON.stringify(value));
}

export async function kvSet(key: string, value: string) {
  await sql`insert into kv (key, value, updated_at) values (${key}, ${value}, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()`;
}
