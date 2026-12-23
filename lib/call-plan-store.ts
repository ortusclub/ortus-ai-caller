// Where the call plan is kept: columns on campaigns and leads. The rules themselves are in call-plan.ts.
import { sql } from "./db";
import type { CallPlan } from "./call-plan";

// The columns are added by db/schema.sql; this adds them too, once per process, so a deploy that reaches the server
// before the migration was run still works. If it cannot (no rights), the plan stays at its default: one call.
let ready: Promise<boolean> | null = null;
export function planColumnsReady(): Promise<boolean> {
  ready ??= (async () => {
    try {
      await sql`alter table campaigns add column if not exists voicemail_enabled boolean not null default true`;
      await sql`alter table campaigns add column if not exists tries_before int not null default 1`;
      await sql`alter table campaigns add column if not exists tries_after int not null default 0`;
      await sql`alter table campaigns add column if not exists retry_gap_minutes int not null default 1440`;
      await sql`alter table campaigns add column if not exists voicemail_drop boolean not null default false`;
      await sql`alter table leads add column if not exists next_try_at timestamptz`;
      await sql`alter table leads add column if not exists followed_up_at timestamptz`;
      return true;
    } catch (e) {
      console.error("[call-plan] columns not available:", e instanceof Error ? e.message : e);
      ready = null;                                   // try again on the next request
      return false;
    }
  })();
  return ready;
}

/** Stores the given plan fields on a campaign. Returns an error text when they cannot be stored. */
export async function savePlan(campaignId: string, set: Partial<CallPlan>, onlyDraft = false): Promise<string | null> {
  if (!(await planColumnsReady())) return "The call plan cannot be saved yet (the database is missing its columns).";
  await sql`
    update campaigns set
      voicemail_enabled = coalesce(${set.voicemailEnabled ?? null}::boolean, voicemail_enabled),
      tries_before = coalesce(${set.triesBefore ?? null}::int, tries_before),
      tries_after = coalesce(${set.triesAfter ?? null}::int, tries_after),
      retry_gap_minutes = coalesce(${set.gapMinutes ?? null}::int, retry_gap_minutes)
    where id = ${campaignId} and (not ${onlyDraft} or status = 'draft')`;
  return null;
}

/** Missed-call campaigns only: leave a voicemail drop (two short calls) instead of a plain missed call. */
export async function setVoicemailDrop(campaignId: string, on: boolean): Promise<void> {
  if (!(await planColumnsReady())) return;
  await sql`update campaigns set voicemail_drop = ${on} where id = ${campaignId}`;
}
