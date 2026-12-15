import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { ledgerTokenOk, PENDING_STATUSES, shapeLedgerRow, type LedgerRow } from "@/lib/ledger-feed";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/ledger: every campaign with per-campaign call counts, for the Campaign Ledger.
// Bearer LEDGER_READ_TOKEN only. One query; the ledger calls it every few minutes.
export async function GET(req: Request) {
  if (!process.env.LEDGER_READ_TOKEN) return NextResponse.json({ error: "ledger feed not configured" }, { status: 503 });
  if (!ledgerTokenOk(req.headers.get("authorization"), process.env.LEDGER_READ_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const rows = await sql`
    select c.id, c.name, c.event_name, c.event_city, c.event_date, c.client_name, c.gd_name, c.gd_email,
           c.created_by, c.status, c.status_note, c.round, c.created_at, c.started_at,
           count(l.id)::int as total,
           count(l.id) filter (where l.status = any(${PENDING_STATUSES}))::int as pending,
           count(l.id) filter (where l.call_attempt > 0)::int as called,
           count(l.id) filter (where l.status = 'Spoke to Human')::int as spoke,
           count(l.id) filter (where l.status = 'Voicemail')::int as voicemail,
           count(l.id) filter (where l.status = 'No Answer')::int as no_answer,
           count(l.id) filter (where l.sms_sent_at is not null)::int as sms_sent,
           count(l.id) filter (where l.last_reply_at is not null)::int as replies,
           max(l.ended_at) as last_call_at,
           max(l.last_reply_at) as last_reply_at
    from campaigns c left join leads l on l.campaign_id = c.id
    group by c.id
    order by c.created_at desc`;
  return NextResponse.json(
    { campaigns: (rows as unknown as LedgerRow[]).map(shapeLedgerRow), generatedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
