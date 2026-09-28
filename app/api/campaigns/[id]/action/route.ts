import { after, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";
import { dispatch } from "@/lib/engine";
import { RETRYABLE_STATUSES } from "@/lib/status";
import { CALLING_WINDOW_LABEL, isValidTimezone, isWithinCallingWindow } from "@/lib/time";

export const maxDuration = 60;

type Body = {
  action: "start" | "pause" | "resume" | "stop" | "retry" | "delete";
  assistantId?: string;
  assistantName?: string;
  timezone?: string;
  concurrency?: number;
  smsEnabled?: boolean;
  smsTemplate?: string;
};

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request, ctx: RouteContext<"/api/campaigns/[id]/action">) {
  const email = await currentUserEmail();
  if (!email) return bad("unauthorized", 401);
  const { id } = await ctx.params;
  const c = await getCampaign(id);
  if (!c) return bad("not found", 404);
  const body = (await req.json().catch(() => ({}))) as Body;

  const windowCheck = (tz: string) =>
    isWithinCallingWindow(tz)
      ? null
      : bad(`Outside the calling window (${CALLING_WINDOW_LABEL} in ${tz}). Calls can't start now.`);

  switch (body.action) {
    case "start":
    case "retry": {
      if (c.status === "running") return bad("Campaign is already running");
      const assistantId = body.assistantId ?? c.assistant_id;
      const assistantName = body.assistantName ?? c.assistant_name;
      if (!assistantId || !assistantName) return bad("Pick an assistant");
      const tz = body.timezone ?? "";
      if (!isValidTimezone(tz)) return bad("Pick a valid timezone");
      const conc = Math.max(1, Math.min(5, Math.floor(Number(body.concurrency) || 1)));
      const closed = windowCheck(tz);
      if (closed) return closed;

      let queued: number;
      if (body.action === "start") {
        if (c.status !== "draft") return bad("Use Retry for a campaign that has already run");
        const r = await sql`update leads set status = 'Queued', updated_at = now()
                            where campaign_id = ${id} and status = 'Pending' returning id`;
        queued = r.length;
      } else {
        const r = await sql`
          update leads set status = 'Queued', status_detail = '', call_id = null, started_at = null, ended_at = null,
                 ended_reason = null, summary = '', transcript = '', recording_url = '', lead_quality = '',
                 sms_status = '', updated_at = now()
          where campaign_id = ${id} and status = any(${RETRYABLE_STATUSES}) returning id`;
        queued = r.length;
      }
      if (!queued) return bad(body.action === "start" ? "No leads to call" : "No Voicemail / No Answer leads to retry");

      await sql`update campaigns set status = 'running', status_note = 'Starting…', round = round + 1,
                  assistant_id = ${assistantId}, assistant_name = ${assistantName}, timezone = ${tz},
                  concurrency = ${conc}, sms_enabled = ${Boolean(body.smsEnabled)},
                  sms_template = ${String(body.smsTemplate ?? "").slice(0, 1000)},
                  calls_this_run = 0, started_at = now(), started_by = ${email}, dispatch_lock = null
                where id = ${id}`;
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
