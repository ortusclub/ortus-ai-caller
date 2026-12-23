import { after, NextResponse } from "next/server";
import { resolveUserEmail, isAdmin, ownsCampaign } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";
import { dispatch, AI_CALL_CONCURRENCY } from "@/lib/engine";
import { RETRYABLE_STATUSES } from "@/lib/status";
import { CALLING_WINDOW_LABEL, isValidTimezone, isWithinCallingWindow } from "@/lib/time";
import { planInput } from "@/lib/call-plan";
import { planColumnsReady, savePlan, setVoicemailDrop } from "@/lib/call-plan-store";

export const maxDuration = 60;

type Body = {
  action: "start" | "pause" | "resume" | "stop" | "retry" | "delete";
  callMode?: "ai" | "missed_call";
  leadIds?: string[];
  smsFromNumber?: string;
  assistantId?: string;
  assistantName?: string;
  timezone?: string;
  smsEnabled?: boolean;
  smsTemplate?: string;
  // The call plan (lib/call-plan.ts); left as stored when not given.
  voicemailEnabled?: boolean;
  // Drop call: ring briefly and leave a voicemail instead of a full ring. Off unless true is sent.
  voicemailDrop?: boolean;
  triesBefore?: number;
  triesAfter?: number;
  gapMinutes?: number;
};

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request, ctx: RouteContext<"/api/campaigns/[id]/action">) {
  const email = await resolveUserEmail(req);
  if (!email) return bad("unauthorized", 401);
  const { id } = await ctx.params;
  const c = await getCampaign(id);
  if (!c || !ownsCampaign({ email, admin: isAdmin(email) }, c)) return bad("not found", 404);
  const body = (await req.json().catch(() => ({}))) as Body;

  const windowCheck = (tz: string) =>
    isWithinCallingWindow(tz)
      ? null
      : bad(`Outside the calling window (${CALLING_WINDOW_LABEL} in ${tz}). Calls can't start now.`);

  switch (body.action) {
    case "start":
    case "retry": {
      if (c.status === "running") return bad("Campaign is already running");
      const callMode = body.callMode === "missed_call" ? "missed_call" : "ai";
      const assistantId = body.assistantId || c.assistant_id;
      const assistantName = body.assistantName || c.assistant_name;
      if (callMode === "ai" && (!assistantId || !assistantName))
        return bad("The calling assistant is not available in Vapi — check that \"Web App - Call\" still exists");
      const plan = planInput(body);
      if ("error" in plan) return bad(plan.error);
      const tz = body.timezone ?? "";
      if (!isValidTimezone(tz)) return bad("Pick a valid timezone");
      const closed = windowCheck(tz);
      if (closed) return closed;
      // Missed-call mode: a recorded message. AI mode: the AI caller leaves the message in its own voice.
      await setVoicemailDrop(id, body.voicemailDrop === true);

      let queued: number;
      if (body.action === "start") {
        if (c.status !== "draft") return bad("Use Retry for a campaign that has already run");
        const r = await sql`update leads set status = 'Queued', updated_at = now()
                            where campaign_id = ${id} and status = 'Pending' returning id`;
        queued = r.length;
      } else {
        // Either the leads the operator ticked, or every Voicemail / No Answer lead.
        const picked = Array.isArray(body.leadIds) ? body.leadIds.filter((x) => typeof x === "string") : [];
        const r = picked.length
          ? await sql`
              update leads set status = 'Queued', status_detail = '', call_id = null, started_at = null, ended_at = null,
                     ended_reason = null, summary = '', transcript = '', recording_url = '', lead_quality = '',
                     sms_status = '', updated_at = now()
              where campaign_id = ${id} and id = any(${picked}::uuid[])
                and status not in ('Queued', 'Calling...') returning id`
          : await sql`
              update leads set status = 'Queued', status_detail = '', call_id = null, started_at = null, ended_at = null,
                     ended_reason = null, summary = '', transcript = '', recording_url = '', lead_quality = '',
                     sms_status = '', updated_at = now()
              where campaign_id = ${id} and status = any(${RETRYABLE_STATUSES}) returning id`;
        queued = r.length;
      }
      if (!queued)
        return bad(
          body.action === "start"
            ? "No leads to call"
            : Array.isArray(body.leadIds) && body.leadIds.length
              ? "Those leads can't be retried right now"
              : "No Voicemail / No Answer leads to retry",
        );

      await sql`update campaigns set status = 'running', status_note = 'Starting…', round = round + 1,
                  call_mode = ${callMode},
                  assistant_id = ${assistantId}, assistant_name = ${assistantName}, timezone = ${tz},
                  concurrency = ${AI_CALL_CONCURRENCY}, sms_enabled = ${Boolean(body.smsEnabled)},
                  sms_template = ${String(body.smsTemplate ?? "").slice(0, 1000)},
                  sms_from_number = ${String(body.smsFromNumber ?? c.sms_from_number ?? "")},
                  calls_this_run = 0, started_at = now(), started_by = ${email}, dispatch_lock = null
                where id = ${id}`;
      if (plan.set) {
        const why = await savePlan(id, plan.set);
        if (why) console.error("[call-plan]", why);
      }
      if (await planColumnsReady())
        await sql`update leads set next_try_at = null, followed_up_at = null where campaign_id = ${id} and status = 'Queued'`;
      after(() => dispatch(id));
      return NextResponse.json({ ok: true, queued });
    }

    case "pause":
      if (c.status !== "running") return bad("Campaign is not running");
      await sql`update campaigns set status = 'paused', status_note = ${"Paused by " + email} where id = ${id}`;
      return NextResponse.json({ ok: true });

    case "resume": {
      if (c.status !== "paused") return bad("Campaign is not paused");
      const closed = windowCheck(c.timezone ?? "UTC");
      if (closed) return closed;
      await sql`update campaigns set status = 'running', status_note = 'Resuming…', calls_this_run = 0,
                  dispatch_lock = null where id = ${id}`;
      after(() => dispatch(id));
      return NextResponse.json({ ok: true });
    }

    case "stop": {
      const r = await sql`update leads set status = 'Cancelled', updated_at = now()
                          where campaign_id = ${id} and status in ('Queued') returning id`;
      await sql`update campaigns set status = 'stopped', status_note = ${"Stopped by " + email} where id = ${id}`;
      return NextResponse.json({ ok: true, cancelled: r.length });
    }

    case "delete":
      if (c.status === "running") return bad("Stop the campaign before deleting it");
      await sql`delete from campaigns where id = ${id}`;
      return NextResponse.json({ ok: true });

    default:
      return bad("Unknown action");
  }
}
