import { after, NextResponse } from "next/server";
import { resolveViewer, ownsCampaign } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";
import { cachedDailySpend, dailySpend, DAILY_BUDGET_USD } from "@/lib/engine";
import { cleanPronouns, normalizeGuestRange } from "@/lib/options";
import { draftLaunch, type DraftLaunchInput } from "@/lib/draft-launch";
import { planInput, type CallPlanInput } from "@/lib/call-plan";
import { savePlan } from "@/lib/call-plan-store";

export async function GET(req: Request, ctx: RouteContext<"/api/campaigns/[id]">) {
  const viewer = await resolveViewer(req);
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const campaign = await getCampaign(id);
  // Someone else's campaign reads as missing rather than forbidden — no reason to confirm
  // it exists to a person who can't open it.
  if (!campaign || !ownsCampaign(viewer, campaign)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const leads = await sql`
    select id, position, first_name, phone, email, status, status_detail, call_id, call_attempt, voicemail_left_count,
           started_at, ended_at, ended_reason, summary, transcript, cost, lead_quality, corrected_email, callback_when,
           sms_status, sms_body, sms_sent_at, last_reply, last_reply_at
    from leads where campaign_id = ${id} order by position`;
  // Cached only; a cold Vapi lookup takes seconds and this route is polled every 5s.
  let spend: number | null = null;
  try {
    const cached = await cachedDailySpend();
    spend = cached.value;
    if (cached.stale) after(() => dailySpend().catch((e) => console.error("dailySpend refresh", e)));
  } catch {}
  return NextResponse.json({ campaign, leads, budget: { spend, limit: DAILY_BUDGET_USD } });
}

type Editable = {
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
};

const REQUIRED: (keyof Editable)[] = [
  "name", "eventName", "eventDate", "eventTime", "eventFormat", "gdName",
  "targetAudience", "expectedGuests", "eventContext",
];

/** Edit a campaign's details. Leads and call results are untouched; calls already made
 *  keep whatever Alex was told at the time. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/campaigns/[id]">) {
  // Accept the desktop app's service token too (same model as POST/create and the
  // start/stop action routes), so an operator can edit a campaign's details from
  // the app — gated by the same allow-listed operator email as those routes.
  const viewer = await resolveViewer(req);
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const existing = await getCampaign(id);
  if (!existing || !ownsCampaign(viewer, existing)) return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as Editable | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const missing = REQUIRED.filter((k) => !String(body[k] ?? "").trim());
  if (missing.length) return NextResponse.json({ error: `Missing: ${missing.join(", ")}` }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.eventDate))
    return NextResponse.json({ error: "Event date must be yyyy-mm-dd" }, { status: 400 });
  if (!/^\d{2}:\d{2}$/.test(body.eventTime))
    return NextResponse.json({ error: "Event time must be HH:MM" }, { status: 400 });
  // Optional: the script uses the GD's name. Blank is stored as "" (not given); a value must be one of the three.
  const gdPronouns = cleanPronouns(body.gdPronouns);
  if (gdPronouns === null)
    return NextResponse.json({ error: "GD pronouns, when given, must be He/Him, She/Her or They/Them" }, { status: 400 });

  // Optional start settings: only a draft takes them here (a campaign that has run keeps what it ran with).
  const launch = draftLaunch(body as DraftLaunchInput);
  if ("error" in launch) return NextResponse.json({ error: launch.error }, { status: 400 });
  const plan = planInput(body as CallPlanInput);
  if ("error" in plan) return NextResponse.json({ error: plan.error }, { status: 400 });
  if (launch.set && existing.status !== "draft")
    return NextResponse.json({ error: "Start settings can only be saved on a draft" }, { status: 400 });

  const t = (v: string) => String(v ?? "").trim();
  await sql`
    update campaigns set
      name = ${t(body.name)}, event_name = ${t(body.eventName)}, event_venue = ${t(body.eventVenue)},
      event_city = ${t(body.eventCity)}, event_date = ${body.eventDate}, event_time = ${body.eventTime},
      event_timezone = ${t(body.eventTimezone ?? "")},
      event_format = ${t(body.eventFormat)}, gd_name = ${t(body.gdName)},
      gd_pronouns = ${gdPronouns},
      target_audience = ${t(body.targetAudience)}, expected_guests = ${normalizeGuestRange(t(body.expectedGuests))},
      client_name = ${t(body.clientName)}, event_context = ${t(body.eventContext)}
    where id = ${id}`;
  if (launch.set) {
    const d = launch.set;
    await sql`
      update campaigns set
        call_mode = coalesce(${d.callMode}::text, call_mode),
        timezone = coalesce(${d.timezone}::text, timezone),
        sms_enabled = coalesce(${d.smsEnabled}::boolean, sms_enabled),
        sms_template = coalesce(${d.smsTemplate}::text, sms_template),
        sms_from_number = coalesce(${d.smsFromNumber}::text, sms_from_number)
      where id = ${id} and status = 'draft'`;
  }
  if (plan.set) {
    if (existing.status !== "draft") return NextResponse.json({ error: "The call plan can only be changed on a draft" }, { status: 400 });
    const why = await savePlan(id, plan.set, true);
    if (why) return NextResponse.json({ error: why }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
