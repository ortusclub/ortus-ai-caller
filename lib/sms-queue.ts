import type { Viewer } from "./auth";
import { scopeEmail } from "./auth";
import { sql } from "./db";
import { SMS_WAITING } from "./engine";

export type QueuedSms = {
  id: string;
  first_name: string;
  phone: string;
  campaign_id: string;
  campaign_name: string;
  waiting_since: string;
};

export type SmsQueue = { count: number; items: QueuedSms[] };

/**
 * Follow-up texts parked until Twilio's window frees up (sent by the 1-min cron), limited
 * to the campaigns this person can see.
 */
export async function smsQueue(v: Viewer, limit = 25): Promise<SmsQueue> {
  const scope = scopeEmail(v); // '' for an admin = every campaign
  const [{ n }] = (await sql`
    select count(*)::int as n from leads l join campaigns c on c.id = l.campaign_id
     where l.sms_status = ${SMS_WAITING}
       and (${scope} = '' or c.created_by = ${scope} or c.gd_email = ${scope})`) as { n: number }[];
  const items = (await sql`
    select l.id, l.first_name, l.phone, l.campaign_id, c.name as campaign_name, l.updated_at as waiting_since
    from leads l join campaigns c on c.id = l.campaign_id
    where l.sms_status = ${SMS_WAITING}
      and (${scope} = '' or c.created_by = ${scope} or c.gd_email = ${scope})
    order by l.updated_at limit ${limit}`) as QueuedSms[];
  return { count: n, items };
}
