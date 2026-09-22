import Papa from "papaparse";
import { currentUserEmail } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";

export async function GET(_req: Request, ctx: RouteContext<"/api/campaigns/[id]/export">) {
  if (!(await currentUserEmail())) return new Response("unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const c = await getCampaign(id);
  if (!c) return new Response("not found", { status: 404 });
  const leads = await sql`
    select first_name, phone, email, status, status_detail, call_attempt, lead_quality, summary, transcript,
           corrected_email, callback_when, sms_status, sms_body, last_reply, started_at, ended_at, cost, call_id
    from leads where campaign_id = ${id} order by position`;
  const csv = Papa.unparse(
    leads.map((l) => ({
      "First Name": l.first_name,
      "First Phone": l.phone,
      Email: l.email,
      "Call Status": l.status,
      Detail: l.status_detail,
      "Call Attempt": l.call_attempt,
      "Lead Quality": l.lead_quality,
      Outcome: l.summary,
      Transcript: l.transcript,
      "Corrected Email": l.corrected_email,
      "Callback When": l.callback_when,
      "SMS Status": l.sms_status,
      "SMS Body": l.sms_body,
      "Lead Reply": l.last_reply,
      "Started At": l.started_at ? new Date(l.started_at).toISOString() : "",
      "Ended At": l.ended_at ? new Date(l.ended_at).toISOString() : "",
      "Cost (USD)": l.cost,
      "Call ID": l.call_id ?? "",
    })),
  );
  const filename = c.name.replace(/[^\w.-]+/g, "_") + ".csv";
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
