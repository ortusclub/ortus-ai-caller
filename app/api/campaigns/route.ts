import { NextResponse } from "next/server";
import { resolveUserEmail, resolveViewer, scopeEmail } from "@/lib/auth";
import { sql } from "@/lib/db";
import { cleanLeads, capLeads, insertLeadsQuery, MAX_LEADS, type IncomingLead } from "@/lib/leads";
import { cleanPronouns, normalizeGuestRange } from "@/lib/options";
import { draftLaunch, type DraftLaunchInput } from "@/lib/draft-launch";
import { planInput, type CallPlanInput } from "@/lib/call-plan";
import { savePlan } from "@/lib/call-plan-store";

export const maxDuration = 60;

export async function GET(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const scope = scopeEmail(viewer); // '' for an admin = every campaign
  const rows = await sql`
    select c.id, c.name, c.event_name, c.event_city, c.event_date, c.gd_name, c.status, c.status_note,
           c.created_by, c.created_at, c.round,
           count(l.*)::int as total,
           count(*) filter (where l.status = 'Spoke to Human')::int as spoke,
           count(*) filter (where l.status in ('Queued','Pending','Calling...'))::int as pending
    from campaigns c left join leads l on l.campaign_id = c.id
    where (${scope} = '' or c.created_by = ${scope} or c.gd_email = ${scope})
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
  eventTimezone?: string;
  eventFormat: string;
  gdName: string;
  gdPronouns?: string;
  targetAudience: string;
  expectedGuests: string;
  clientName: string;
  eventContext: string;
  leads: IncomingLead[];
} & DraftLaunchInput;

const required: (keyof Body)[] = [
  "name", "eventName", "eventDate", "eventTime", "eventFormat", "gdName",
  "targetAudience", "expectedGuests", "eventContext",
];

export async function POST(req: Request) {
  const email = await resolveUserEmail(req);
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
  // Optional: the script uses the GD's name. Blank is stored as "" (not given); a value must be one of the three.
  const gdPronouns = cleanPronouns(body.gdPronouns);
  if (gdPronouns === null)
    return NextResponse.json({ error: "GD pronouns, when given, must be He/Him, She/Her or They/Them" }, { status: 400 });
  // Optional start settings kept on the draft (calling timezone, text after an unanswered call, ...).
  const launch = draftLaunch(body);
  if ("error" in launch) return NextResponse.json({ error: launch.error }, { status: 400 });
  const plan = planInput(body as CallPlanInput);
  if ("error" in plan) return NextResponse.json({ error: plan.error }, { status: 400 });
  if (!Array.isArray(body.leads) || body.leads.length === 0)
    return NextResponse.json({ error: "The CSV has no valid leads" }, { status: 400 });
  if (body.leads.length > MAX_LEADS) return NextResponse.json({ error: `Max ${MAX_LEADS} leads per campaign` }, { status: 400 });

  // Re-validate phones server-side and drop duplicates, then cap to the per-campaign limit.
  const { leads, capped, cap } = capLeads(cleanLeads(body.leads));
  if (!leads.length) return NextResponse.json({ error: "No valid phone numbers in the CSV" }, { status: 400 });

  const t = (s: string) => String(s ?? "").trim();
  const [campaign] = await sql`
    insert into campaigns (name, event_name, event_venue, event_city, event_date, event_time, event_timezone, event_format, gd_name, gd_email,
                           gd_pronouns, target_audience, expected_guests, client_name, event_context, created_by)
    values (${t(body.name)}, ${t(body.eventName)}, ${t(body.eventVenue)}, ${t(body.eventCity)}, ${body.eventDate}, ${body.eventTime}, ${t(body.eventTimezone ?? "")},
            ${t(body.eventFormat)}, ${t(body.gdName)}, ${email.toLowerCase()}, ${gdPronouns}, ${t(body.targetAudience)}, ${normalizeGuestRange(t(body.expectedGuests))}, ${t(body.clientName)},
            ${t(body.eventContext)}, ${email})
    returning id`;

  await insertLeadsQuery(campaign.id, leads);
  if (plan.set) await savePlan(campaign.id, plan.set);
  if (launch.set) {
    const d = launch.set;
    await sql`
      update campaigns set
        call_mode = coalesce(${d.callMode}::text, call_mode),
        timezone = coalesce(${d.timezone}::text, timezone),
        sms_enabled = coalesce(${d.smsEnabled}::boolean, sms_enabled),
        sms_template = coalesce(${d.smsTemplate}::text, sms_template),
        sms_from_number = coalesce(${d.smsFromNumber}::text, sms_from_number)
      where id = ${campaign.id}`;
  }

  return NextResponse.json({ id: campaign.id, leads: leads.length, capped, cap });
}
