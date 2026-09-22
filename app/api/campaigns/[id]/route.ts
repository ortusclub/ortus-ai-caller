import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";
import { dailySpend, DAILY_BUDGET_USD } from "@/lib/engine";

export async function GET(_req: Request, ctx: RouteContext<"/api/campaigns/[id]">) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const campaign = await getCampaign(id);
  if (!campaign) return NextResponse.json({ error: "not found" }, { status: 404 });
  const leads = await sql`
    select id, position, first_name, phone, email, status, status_detail, call_id, call_attempt, voicemail_left_count,
           started_at, ended_at, ended_reason, summary, transcript, cost, lead_quality, corrected_email, callback_when,
           sms_status, sms_body, sms_sent_at, last_reply, last_reply_at
    from leads where campaign_id = ${id} order by position`;
  let spend: number | null = null;
  try {
    spend = await dailySpend();
  } catch {}
  return NextResponse.json({ campaign, leads, budget: { spend, limit: DAILY_BUDGET_USD } });
}
