import { sql } from "./db";

export type ReplyThread = {
  lead_id: string;
  first_name: string;
  phone: string;
  email: string;
  campaign_id: string;
  campaign_name: string;
  gd_name: string;
  from_number: string;
  last_body: string;
  last_direction: "inbound" | "outbound";
  last_at: string;
  last_in: string;
  inbound_n: number;
  state: ReplyState;
};

export type ReplyState = "needs" | "replied" | "closed";

/**
 * Every lead who has ever texted back, newest conversation first.
 *
 * A thread needs a reply when their message is the last one in it. Marking a thread
 * closed stamps the lead; anything they send after that stamp reopens it, so a closed
 * thread can never swallow a new message.
 */
export async function replyThreads(): Promise<ReplyThread[]> {
  const rows = (await sql`
    select l.id as lead_id, l.first_name, l.phone, l.email, l.reply_closed_at,
           c.id as campaign_id, c.name as campaign_name, c.gd_name, c.sms_from_number,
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
     order by t.last_at desc
     limit 300`) as Record<string, unknown>[];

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
      from_number: String(r.sms_from_number ?? ""),
      last_body: String(r.last_body ?? ""),
      last_direction: r.last_direction === "outbound" ? "outbound" : "inbound",
      last_at: new Date(String(r.last_at)).toISOString(),
      last_in: lastIn.toISOString(),
      inbound_n: Number(r.inbound_n ?? 0),
      state,
    };
  });

  // The same person can sit in two campaigns, and the thread is per phone number, so keep
  // only their most recent one — otherwise the inbox invites two answers to one message.
  const seen = new Set<string>();
  return threads.filter((t) => !seen.has(t.phone) && seen.add(t.phone));
}

/** How many threads are waiting on us — the number on the sidebar. */
export async function needsReplyCount(): Promise<number> {
  return (await replyThreads()).filter((t) => t.state === "needs").length;
}
