import { NextResponse } from "next/server";
import { currentUserEmail, currentViewer, isAdmin, ownsCampaign, type Viewer } from "@/lib/auth";
import { sql } from "@/lib/db";
import { noteSmsSent, smsCapacity } from "@/lib/sms-stats";
import { smsBlockedCountry } from "@/lib/phone";
import { canTextFrom, sendSms, twilioConfigured } from "@/lib/twilio";

export const maxDuration = 60;

type Lead = {
  id: string;
  phone: string;
  campaign_id: string;
  sms_from_number: string;
  campaign_name: string;
  created_by: string;
  gd_email: string;
};

/** The lead, but only if this person can see the campaign it belongs to. */
async function loadLead(id: string, v: Viewer): Promise<Lead | null> {
  const rows = (await sql`
    select l.id, l.phone, l.campaign_id, c.sms_from_number, c.name as campaign_name, c.created_by, c.gd_email
    from leads l join campaigns c on c.id = l.campaign_id where l.id = ${id}`) as Lead[];
  const lead = rows[0];
  return lead && ownsCampaign(v, lead) ? lead : null;
}

/** The whole conversation with this lead, oldest first. */
export async function GET(_req: Request, ctx: RouteContext<"/api/leads/[id]/messages">) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const lead = await loadLead(id, viewer);
  if (!lead) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Matched by phone, so texts sent before this lead existed still show up.
  const messages = await sql`
    select id, direction, body, sent_by, from_number, created_at
    from sms_messages where phone = ${lead.phone} order by created_at`;
  return NextResponse.json({ messages, from: lead.sms_from_number });
}

/** Send a reply by hand. Anyone signed in can; we record who. */
export async function POST(req: Request, ctx: RouteContext<"/api/leads/[id]/messages">) {
  const email = await currentUserEmail();
  if (!email) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const lead = await loadLead(id, { email, admin: isAdmin(email) });
  if (!lead) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = String(((await req.json().catch(() => ({}))) as { body?: string }).body ?? "").trim();
  if (!body) return NextResponse.json({ error: "Type a message first" }, { status: 400 });
  if (body.length > 1600) return NextResponse.json({ error: "Message is too long" }, { status: 400 });
  if (!twilioConfigured()) return NextResponse.json({ error: "Twilio is not configured" }, { status: 400 });

  const from = lead.sms_from_number || undefined;
  const blocked = smsBlockedCountry(lead.phone);
  if (blocked) return NextResponse.json({ error: `${blocked} can't receive texts from this number` }, { status: 400 });
  const allowed = canTextFrom(from ?? "", lead.phone);
  if (allowed !== true) return NextResponse.json({ error: `Can't send: ${allowed}` }, { status: 400 });

  // A person is replying, so the 2-day repeat rule doesn't apply — but Twilio's own
  // account limit still does.
  const capacity = await smsCapacity();
  if (!capacity.ok) {
    return NextResponse.json(
      { error: `Twilio's account limit is full (${capacity.used}/${capacity.limit}) — try again when it frees up` },
      { status: 429 },
    );
  }

  try {
    const sid = await sendSms(lead.phone, body, from);
    await noteSmsSent();
    await sql`insert into sms_messages (twilio_sid, direction, phone, body, lead_id, sent_by, from_number)
              values (${sid}, 'outbound', ${lead.phone}, ${body}, ${lead.id}, ${email}, ${from ?? ""})
              on conflict do nothing`;
    // sms_status stays as it is — it describes the campaign's automated follow-up, not
    // what a person typed here. The thread is the record of the conversation.
    await sql`update leads set updated_at = now() where id = ${lead.id}`;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

/** Mark the conversation done, or put it back in the inbox. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/leads/[id]/messages">) {
  const viewer = await currentViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!(await loadLead(id, viewer))) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { closed } = (await req.json().catch(() => ({}))) as { closed?: boolean };
  const rows = await sql`update leads set reply_closed_at = ${closed ? new Date().toISOString() : null},
                           updated_at = now() where id = ${id} returning id`;
  if (!rows.length) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
