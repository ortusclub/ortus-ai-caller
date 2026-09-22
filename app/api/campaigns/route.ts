import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { sql } from "@/lib/db";
import { checkPhone } from "@/lib/phone";
import { PRONOUNS } from "@/lib/options";

export const maxDuration = 60;

export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await sql`
    select c.id, c.name, c.event_name, c.event_city, c.event_date, c.gd_name, c.status, c.status_note,
           c.created_by, c.created_at, c.round,
           count(l.*)::int as total,
           count(*) filter (where l.status = 'Spoke to Human')::int as spoke,
           count(*) filter (where l.status in ('Queued','Pending','Calling...'))::int as pending
    from campaigns c left join leads l on l.campaign_id = c.id
    group by c.id order by c.created_at desc limit 200`;
  return NextResponse.json({ campaigns: rows });
}

type Body = {
  name: string;
  eventName: string;
  eventVenue: string;
  eventCity: string;
  eventDate: string;
  eventTime: string;
  eventFormat: string;
  gdName: string;
  gdEmail: string;
  gdPronouns: string;
  targetAudience: string;
  eventContext: string;
  leads: { firstName: string; phone: string; email: string; recordId?: string; emailVerification?: string }[];
};

const required: (keyof Body)[] = [
  "name", "eventName", "eventVenue", "eventCity", "eventDate", "eventTime", "eventFormat", "gdName", "gdEmail", "gdPronouns",
  "targetAudience", "eventContext",
];

export async function POST(req: Request) {
  const email = await currentUserEmail();
  if (!email) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const missing = required.filter((k) => !String(body[k] ?? "").trim());
  if (missing.length) return NextResponse.json({ error: `Missing: ${missing.join(", ")}` }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.eventDate))
    return NextResponse.json({ error: "Event date must be yyyy-mm-dd" }, { status: 400 });
  if (!/^\d{2}:\d{2}$/.test(body.eventTime))
    return NextResponse.json({ error: "Event time must be HH:MM" }, { status: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.gdEmail))
    return NextResponse.json({ error: "GD email is not valid" }, { status: 400 });
  if (!PRONOUNS.includes(body.gdPronouns))
    return NextResponse.json({ error: "GD pronouns must be He/Him, She/Her or They/Them" }, { status: 400 });
  if (!Array.isArray(body.leads) || body.leads.length === 0)
    return NextResponse.json({ error: "The CSV has no valid leads" }, { status: 400 });
  if (body.leads.length > 5000) return NextResponse.json({ error: "Max 5000 leads per campaign" }, { status: 400 });

  // Re-validate phones server-side and drop duplicates.
  const seen = new Set<string>();
  const leads: { firstName: string; phone: string; email: string; recordId: string; emailVerification: string }[] = [];
  for (const l of body.leads) {
    const p = checkPhone(l.phone);
    if (!p.ok || seen.has(p.e164)) continue;
    seen.add(p.e164);
    leads.push({
      firstName: String(l.firstName ?? "").trim(),
      phone: p.e164,
      email: String(l.email ?? "").trim(),
      recordId: String(l.recordId ?? "").trim(),
      emailVerification: String(l.emailVerification ?? "").trim(),
    });
  }
  if (!leads.length) return NextResponse.json({ error: "No valid phone numbers in the CSV" }, { status: 400 });

  const t = (s: string) => String(s ?? "").trim();
  const [campaign] = await sql`
    insert into campaigns (name, event_name, event_venue, event_city, event_date, event_time, event_format, gd_name, gd_email,
                           gd_pronouns, target_audience, event_context, created_by)
    values (${t(body.name)}, ${t(body.eventName)}, ${t(body.eventVenue)}, ${t(body.eventCity)}, ${body.eventDate}, ${body.eventTime},
            ${t(body.eventFormat)}, ${t(body.gdName)}, ${t(body.gdEmail).toLowerCase()}, ${body.gdPronouns}, ${t(body.targetAudience)},
            ${t(body.eventContext)}, ${email})
    returning id`;

  await sql`
    insert into leads (campaign_id, position, first_name, phone, email, record_id, email_verification)
    select ${campaign.id}::uuid, pos, fn, ph, em, rid, ev
    from unnest(${leads.map((_, i) => i + 1)}::int[], ${leads.map((l) => l.firstName)}::text[],
                ${leads.map((l) => l.phone)}::text[], ${leads.map((l) => l.email)}::text[],
                ${leads.map((l) => l.recordId)}::text[], ${leads.map((l) => l.emailVerification)}::text[])
      as u(pos, fn, ph, em, rid, ev)`;

  return NextResponse.json({ id: campaign.id, leads: leads.length });
}
