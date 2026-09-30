import Papa from "papaparse";
import { currentViewer, ownsCampaign } from "@/lib/auth";
import { getCampaign, sql, type Lead } from "@/lib/db";
import { spokenTime } from "@/lib/time";
import { outcomeFallback } from "@/lib/status";

// Same columns, names and order as a campaign tab in the "Simple Automated Calling" sheet,
// so an export can be pasted straight into a sheet tab.
const COLUMNS = [
  "Record ID", "First Name", "First Phone", "Email", "Email Verification", "caller_name", "event_name",
  "event_date", "event_city", "host_name", "host_first_name", "host_pronouns", "event_time", "event_format",
  "target_audience", "event_area", "event_venue", "event_context", "response_notif_email", "VAPI Status",
  "Outcome", "Transcript", "call_attempt", "lead_quality", "Recording URL", "corrected_email",
  "auto_followup_status", "auto_followup_preview", "Started At", "Ended At", "scheduled_at", "scheduled_in_min",
  "voicemail_left_count", "Assistant", "Vapi number", "Vapi Caller ID", "batch_id", "campaign_status",
  "next_round_at", "callback_flag", "callback_when", "lead_reply", "expected_guests", "client_name",
] as const;

const VAPI_NUMBER_DISPLAY = "+1 617 600 0320";
const NOT_A_RESULT = ["Pending", "Queued", "Calling...", "Cancelled", "Error"];
const SUFFIX: Record<number, string> = { 2: " 2nd", 3: " 3rd" };

/** "2026-10-09" -> "October 9" (the sheet's format). */
function sheetDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

export async function GET(_req: Request, ctx: RouteContext<"/api/campaigns/[id]/export">) {
  const viewer = await currentViewer();
  if (!viewer) return new Response("unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const c = await getCampaign(id);
  if (!c || !ownsCampaign(viewer, c)) return new Response("not found", { status: 404 });
  const leads = (await sql`select * from leads where campaign_id = ${id} order by position`) as Lead[];

  const tz = c.timezone || "UTC";
  const when = (ts: string | null) =>
    ts
      ? new Date(ts).toLocaleString("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "";
  const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
  const campaignStatus =
    {
      draft: "Not started",
      running: "🔄 Running",
      paused: "⏸️ Paused",
      completed: `✅ Campaign complete (${c.round} round${c.round === 1 ? "" : "s"})`,
      stopped: "🛑 Stopped",
    }[c.status] ?? c.status;
  const gdFirst = c.gd_name.trim().split(/\s+/)[0] ?? "";

  const rows = leads.map((l) => {
    const suffix = !NOT_A_RESULT.includes(l.status) && l.call_attempt > 1 ? (SUFFIX[l.call_attempt] ?? ` ${l.call_attempt}th`) : "";
    const row: Record<(typeof COLUMNS)[number], string | number> = {
      "Record ID": l.record_id,
      "First Name": l.first_name,
      "First Phone": l.phone,
      Email: l.email,
      "Email Verification": l.email_verification,
      caller_name: "Alex",
      event_name: c.event_name,
      event_date: sheetDate(c.event_date),
      event_city: c.event_city,
      host_name: c.gd_name,
      host_first_name: gdFirst,
      host_pronouns: c.gd_pronouns,
      event_time: c.event_time ? spokenTime(c.event_time) : "",
      event_format: c.event_format,
      target_audience: c.target_audience,
      event_area: c.event_city,
      event_venue: c.event_venue,
      event_context: c.event_context,
      response_notif_email: c.gd_email,
      "VAPI Status": l.status === "Pending" ? "" : l.status + suffix,
      Outcome: l.status_detail || l.summary || outcomeFallback(l.ended_reason ?? "", l.transcript),
      Transcript: l.transcript,
      call_attempt: l.call_attempt || "",
      lead_quality: l.lead_quality,
      "Recording URL": l.call_id && l.ended_at && appUrl ? `${appUrl}/api/recording/${l.call_id}` : "",
      corrected_email: l.corrected_email,
      auto_followup_status: l.sms_status,
      auto_followup_preview: l.sms_body ? `💬 SMS: ${l.sms_body}` : "",
      "Started At": when(l.started_at),
      "Ended At": when(l.ended_at),
      scheduled_at: "",
      scheduled_in_min: "",
      voicemail_left_count: l.voicemail_left_count || "",
      Assistant: l.call_id ? (c.assistant_name ?? "") : "",
      "Vapi number": l.call_id ? VAPI_NUMBER_DISPLAY : "",
      "Vapi Caller ID": l.call_id ?? "",
      batch_id: l.call_attempt > 1 ? `${c.name}_R${l.call_attempt}` : l.call_attempt ? c.name : "",
      campaign_status: campaignStatus,
      next_round_at: "",
      callback_flag: l.callback_when ? "TRUE" : "",
      callback_when: l.callback_when,
      lead_reply: l.last_reply ? `💬 "${l.last_reply}"` : "",
      expected_guests: c.expected_guests,
      client_name: c.client_name,
    };
    return row;
  });

  const csv = Papa.unparse({ fields: [...COLUMNS], data: rows.map((r) => COLUMNS.map((k) => r[k])) });
  const filename = c.name.replace(/[^\w.-]+/g, "_") + ".csv";
  // BOM so Excel opens the emoji/accents correctly; Google Sheets ignores it.
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
