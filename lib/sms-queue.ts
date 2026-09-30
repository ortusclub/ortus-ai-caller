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

/** Follow-up texts parked until Twilio's window frees up (sent by the 1-min cron). */
export async function smsQueue(limit = 25): Promise<SmsQueue> {
  const [{ n }] = (await sql`select count(*)::int as n from leads where sms_status = ${SMS_WAITING}`) as { n: number }[];
  const items = (await sql`
    select l.id, l.first_name, l.phone, l.campaign_id, c.name as campaign_name, l.updated_at as waiting_since
    from leads l join campaigns c on c.id = l.campaign_id
    where l.sms_status = ${SMS_WAITING}
    order by l.updated_at limit ${limit}`) as QueuedSms[];
  return { count: n, items };
}
