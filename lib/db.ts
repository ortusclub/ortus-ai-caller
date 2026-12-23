import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

// Cloud SQL (Postgres) over a local, no-TLS connection — either the cloud-sql-proxy
// on 127.0.0.1 (GKE) or Cloud Run's Cloud SQL unix socket. `postgres` gives the same
// sql`…` tagged-template API; results are array-like so rows[0]/.map/for-of keep working.
// DigitalOcean managed Postgres (2026-10-21, after the GCP project was suspended)
// only accepts TLS: set DATABASE_SSL=require there. "require" encrypts without
// verifying DO's private CA. Unset keeps the Cloud SQL behaviour above.
const _dbBase = {
  ssl: process.env.DATABASE_SSL === "require" ? ("require" as const) : (false as const),
  max: 10,
  idle_timeout: 30,
};
// Cloud Run passes the socket as "postgres://user:pass@/db?host=/cloudsql/CONN". The
// empty host makes new URL() (which postgres uses to parse a URL) throw ERR_INVALID_URL,
// so detect that shape and pass connection OPTIONS instead. A normal host:port URL
// (the proxy) is passed through unchanged.
const _sock = (process.env.DATABASE_URL || "").match(
  /^postgres(?:ql)?:\/\/([^:@/]+):([^@]+)@\/([^?]+)\?host=(.+)$/
);
export const sql = _sock
  ? postgres({
      ..._dbBase,
      host: _sock[4],
      database: _sock[3],
      username: _sock[1],
      password: decodeURIComponent(_sock[2]),
    })
  : postgres(process.env.DATABASE_URL, _dbBase);

export type Campaign = {
  id: string;
  name: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string; // yyyy-mm-dd
  event_time: string; // HH:MM (24h), may be '' on older campaigns
  event_timezone: string; // optional, e.g. 'CET' or 'Eastern Time'; may be ''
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
  // The call plan (lib/call-plan.ts). Absent on a row read before the columns existed: planOf() gives the default.
  voicemail_enabled?: boolean;
  voicemail_drop?: boolean;
  tries_before?: number;
  tries_after?: number;
  retry_gap_minutes?: number;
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
