import type { Sql, TransactionSql } from "postgres";
import { sql } from "./db";
import { checkPhone, cleanEmail } from "./phone";

export type IncomingLead = {
  firstName?: unknown;
  phone?: unknown;
  email?: unknown;
  recordId?: unknown;
  emailVerification?: unknown;
};

export type CleanLead = { firstName: string; phone: string; email: string; recordId: string; emailVerification: string };

// Hard payload ceiling (rejects absurd uploads). The real per-campaign limit is LEAD_CAP.
export const MAX_LEADS = 5000;

// Per-campaign lead cap. Uploads over this are TRUNCATED to the first LEAD_CAP valid
// leads (not rejected), matching the desktop app's buildLeadsFromSheet. Keep this in
// sync with the app's DIALER_LEAD_CAP and the CSV uploader's CAP in csv-upload.tsx.
export const LEAD_CAP = Number(process.env.DIALER_LEAD_CAP) || 250;

/** Cap a cleaned lead list to LEAD_CAP, reporting whether it was truncated. */
export function capLeads(leads: CleanLead[]): { leads: CleanLead[]; capped: boolean; cap: number } {
  const capped = leads.length > LEAD_CAP;
  return { leads: capped ? leads.slice(0, LEAD_CAP) : leads, capped, cap: LEAD_CAP };
}

/** Server-side re-validation of uploaded leads: valid E.164 phones only, duplicates dropped. */
export function cleanLeads(input: IncomingLead[]): CleanLead[] {
  const seen = new Set<string>();
  const out: CleanLead[] = [];
  for (const l of input) {
    const p = checkPhone(l.phone);
    if (!p.ok || seen.has(p.e164)) continue;
    seen.add(p.e164);
    out.push({
      firstName: String(l.firstName ?? "").trim(),
      phone: p.e164,
      email: cleanEmail(l.email).email,
      recordId: String(l.recordId ?? "").trim(),
      emailVerification: String(l.emailVerification ?? "").trim(),
    });
  }
  return out;
}

/**
 * INSERT query for a campaign's leads (positions 1..n). Pass a transaction handle as
 * `db` to run it inside `sql.begin(...)`; defaults to the shared pool otherwise.
 */
export function insertLeadsQuery(
  campaignId: string,
  leads: CleanLead[],
  onlyIfDraft = false,
  db: Sql | TransactionSql = sql,
) {
  return db`
    insert into leads (campaign_id, position, first_name, phone, email, record_id, email_verification)
    select ${campaignId}::uuid, pos, fn, ph, em, rid, ev
    from unnest(${leads.map((_, i) => i + 1)}::int[], ${leads.map((l) => l.firstName)}::text[],
                ${leads.map((l) => l.phone)}::text[], ${leads.map((l) => l.email)}::text[],
                ${leads.map((l) => l.recordId)}::text[], ${leads.map((l) => l.emailVerification)}::text[])
      as u(pos, fn, ph, em, rid, ev)
    where not ${onlyIfDraft} or exists (select 1 from campaigns where id = ${campaignId} and status = 'draft')`;
}
