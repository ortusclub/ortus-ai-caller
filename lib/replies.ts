import type { Viewer } from "./auth";
import { scopeEmail } from "./auth";
import { sql } from "./db";

export type ReplyThread = {
  lead_id: string;
  first_name: string;
  phone: string;
  email: string;
  campaign_id: string;
  campaign_name: string;
  gd_name: string;
  gd_email: string;
  from_number: string;
  last_body: string;
  last_direction: "inbound" | "outbound";
  last_at: string;
  last_in: string;
  inbound_n: number;
  state: ReplyState;
};

export type ReplyState = "needs" | "replied" | "closed";

/** One campaign's postbag, for the list you land on. */
export type ReplyCampaign = {
  id: string;
  name: string;
  event_name: string;
  event_date: string;
  gd_name: string;
  gd_email: string;
  created_by: string;
  needs: number;
  replied: number;
  closed: number;
  last_at: string;
};

/**
 * Every lead who has ever texted back, newest conversation first.
 *
 * A thread needs a reply when their message is the last one in it. Marking a thread
 * closed stamps the lead; anything they send after that stamp reopens it, so a closed
 * thread can never swallow a new message.
 */
export async function replyThreads(v: Viewer, campaignId?: string): Promise<ReplyThread[]> {
  const scope = scopeEmail(v); // '' for an admin = every campaign
  const rows = (await sql`
    select l.id as lead_id, l.first_name, l.phone, l.email, l.reply_closed_at,
           c.id as campaign_id, c.name as campaign_name, c.gd_name, c.gd_email, c.created_by,
           c.event_name, c.event_date, c.sms_from_number,
           t.last_in, t.last_out, t.inbound_n, t.last_at, m.body as last_body, m.direction as last_direction
      from leads l
      join campaigns c on c.id = l.campaign_id
      join (
        select lead_id,
               max(created_at) filter (where direction = 'inbound')  as last_in,
               max(created_at) filter (where direction = 'outbound') as last_out,
               count(*) filter (where direction = 'inbound')::int    as inbound_n,
               max(created_at)                                       as last_at
          from sms_messages where lead_id is not null group by lead_id
      ) t on t.lead_id = l.id
      left join lateral (
        select body, direction from sms_messages where lead_id = l.id order by created_at desc limit 1
      ) m on true
     where t.last_in is not null
       and (${campaignId ?? null}::uuid is null or c.id = ${campaignId ?? null}::uuid)
       and (${scope} = '' or c.created_by = ${scope} or c.gd_email = ${scope})
     order by t.last_at desc
     limit 1000`) as Record<string, unknown>[];

  const threads: ReplyThread[] = rows.map((r) => {
    const lastIn = new Date(String(r.last_in));
    const lastOut = r.last_out ? new Date(String(r.last_out)) : null;
    const closedAt = r.reply_closed_at ? new Date(String(r.reply_closed_at)) : null;
    const state: ReplyState = closedAt && closedAt >= lastIn ? "closed" : lastOut && lastOut > lastIn ? "replied" : "needs";
    return {
      lead_id: String(r.lead_id),
      first_name: String(r.first_name ?? ""),
      phone: String(r.phone ?? ""),
      email: String(r.email ?? ""),
      campaign_id: String(r.campaign_id),
      campaign_name: String(r.campaign_name ?? ""),
      gd_name: String(r.gd_name ?? ""),
      gd_email: String(r.gd_email ?? ""),
      from_number: String(r.sms_from_number ?? ""),
      last_body: String(r.last_body ?? ""),
      last_direction: r.last_direction === "outbound" ? "outbound" : "inbound",
      last_at: new Date(String(r.last_at)).toISOString(),
      last_in: lastIn.toISOString(),
      inbound_n: Number(r.inbound_n ?? 0),
      state,
    };
  });

  // A CSV can list the same number twice; one row per number per campaign. Someone in two
  // campaigns does show up under both — it's the same thread either way, and answering in
  // one place flips both to Replied, because the state is read from the messages.
  const seen = new Set<string>();
  return threads.filter((t) => {
    const key = `${t.campaign_id}|${t.phone}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** The campaigns that have replies, busiest-waiting first. */
export async function replyCampaigns(v: Viewer): Promise<ReplyCampaign[]> {
  const scope = scopeEmail(v);
  const rows = (await sql`
    select c.id, c.name, c.event_name, c.event_date, c.gd_name, c.gd_email, c.created_by,
           t.lead_id, l.phone, l.reply_closed_at, t.last_in, t.last_out, t.last_at
      from campaigns c
      join leads l on l.campaign_id = c.id
      join (
        select lead_id,
               max(created_at) filter (where direction = 'inbound')  as last_in,
               max(created_at) filter (where direction = 'outbound') as last_out,
               max(created_at)                                       as last_at
          from sms_messages where lead_id is not null group by lead_id
      ) t on t.lead_id = l.id
     where t.last_in is not null
       and (${scope} = '' or c.created_by = ${scope} or c.gd_email = ${scope})`) as Record<string, unknown>[];

  const byCampaign = new Map<string, ReplyCampaign>();
  const seen = new Set<string>();
  for (const r of rows) {
    const id = String(r.id);
    const key = `${id}|${String(r.phone)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lastIn = new Date(String(r.last_in));
    const lastOut = r.last_out ? new Date(String(r.last_out)) : null;
    const closedAt = r.reply_closed_at ? new Date(String(r.reply_closed_at)) : null;
    const state: ReplyState = closedAt && closedAt >= lastIn ? "closed" : lastOut && lastOut > lastIn ? "replied" : "needs";
    const at = new Date(String(r.last_at)).toISOString();
    const c = byCampaign.get(id) ?? {
      id,
      name: String(r.name ?? ""),
      event_name: String(r.event_name ?? ""),
      event_date: isoDate(r.event_date),
      gd_name: String(r.gd_name ?? ""),
      gd_email: String(r.gd_email ?? ""),
      created_by: String(r.created_by ?? ""),
      needs: 0,
      replied: 0,
      closed: 0,
      last_at: at,
    };
    c[state]++;
    if (at > c.last_at) c.last_at = at;
    byCampaign.set(id, c);
  }
  return [...byCampaign.values()].sort((a, b) =>
    b.needs - a.needs || b.last_at.localeCompare(a.last_at),
  );
}

/** event_date comes back from the driver as a Date. */
function isoDate(v: unknown): string {
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  }
  return String(v ?? "");
}

/** How many threads are waiting on us — the number on the sidebar. */
export async function needsReplyCount(v: Viewer): Promise<number> {
  return (await replyCampaigns(v)).reduce((n, c) => n + c.needs, 0);
}
