// Read-only campaign feed for the Campaign Ledger (a separate private site that keeps a
// permanent record of every Ortus campaign). It has its own token (LEDGER_READ_TOKEN), so
// the ledger never acts as an operator, and it returns no phone numbers, transcripts,
// recordings, message bodies or lead names: only per-campaign counts.
import crypto from "node:crypto";

export function ledgerTokenOk(header: string | null, token: string | undefined): boolean {
  const expected = (token || "").trim();
  if (!expected) return false;
  const given = String(header || "").replace(/^Bearer\s+/i, "").trim();
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Call statuses that mean "not finished yet" (the same set the campaign list counts as pending).
export const PENDING_STATUSES = ["Queued", "Pending", "Calling..."];

export type LedgerRow = {
  id: string; name: string; event_name: string; event_city: string; event_date: string | Date | null;
  client_name: string; gd_name: string; gd_email: string; created_by: string; status: string; status_note: string;
  round: number; created_at: string | Date; started_at: string | Date | null;
  total: number; pending: number; called: number; spoke: number; voicemail: number; no_answer: number;
  sms_sent: number; replies: number; last_call_at: string | Date | null; last_reply_at: string | Date | null;
};

const iso = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString() : null);
const day = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : null);

export function shapeLedgerRow(r: LedgerRow) {
  return {
    id: String(r.id), name: r.name, eventName: r.event_name, eventCity: r.event_city, eventDate: day(r.event_date),
    clientName: r.client_name, gdName: r.gd_name, gdEmail: r.gd_email, createdBy: r.created_by,
    status: r.status, statusNote: r.status_note, round: Number(r.round) || 0,
    createdAt: iso(r.created_at), startedAt: iso(r.started_at),
    counts: {
      total: Number(r.total) || 0, pending: Number(r.pending) || 0, called: Number(r.called) || 0,
      spoke: Number(r.spoke) || 0, voicemail: Number(r.voicemail) || 0, noAnswer: Number(r.no_answer) || 0,
      smsSent: Number(r.sms_sent) || 0, replies: Number(r.replies) || 0,
    },
    lastCallAt: iso(r.last_call_at), lastReplyAt: iso(r.last_reply_at),
  };
}
