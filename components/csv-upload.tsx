"use client";

import { useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { checkPhone, cleanEmail } from "@/lib/phone";

// Shared by the New campaign form and "Replace CSV" on draft campaigns.

const HEADER_ALIASES = {
  firstName: ["firstname", "first", "name", "prospectname"],
  phone: ["firstphone", "phone", "phonenumber", "mobilephonenumber", "mobilephone", "mobile"],
  email: ["email", "emailaddress", "prospectemail"],
  // optional, carried through to the export
  recordId: ["recordid", "id", "hubspotid", "contactid"],
  emailVerification: ["emailverification", "verificationscore", "emailscore"],
};

/** A valid lead, ready to send to the API. */
export type UploadLead = {
  firstName: string;
  phone: string; // E.164
  email: string;
  recordId: string;
  emailVerification: string;
};

type ParsedLead = Omit<UploadLead, "phone"> & {
  row: number;
  phone: string; // as typed in the CSV
  e164?: string;
  error?: string;
  warning?: string;
  emailRemoved?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Per-campaign lead cap. Uploads over this are truncated to the first CAP valid leads.
// Keep in sync with LEAD_CAP in lib/leads.ts (and the app's DIALER_LEAD_CAP).
const CAP = 250;

function downloadSample() {
  const csv =
    "Record ID,First Name,First Phone,Email,Email Verification\n201968247364,Jane,+14155550123,jane@example.com,96\n136262018308,Marco,+393331234567,marco@example.com,100\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "ai-caller-sample.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export default function CsvUpload({ onChange }: { onChange: (leads: UploadLead[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [csvError, setCsvError] = useState("");
  const [leads, setLeads] = useState<ParsedLead[]>([]);

  const stats = useMemo(() => {
    const valid = leads.filter((l) => !l.error);
    return {
      valid: valid.length,
      invalid: leads.length - valid.length,
      warned: valid.filter((l) => l.warning).length,
      emailsRemoved: valid.filter((l) => l.emailRemoved).length,
      capped: Math.max(0, valid.length - CAP), // dropped above the per-campaign cap
    };
  }, [leads]);

  function apply(parsed: ParsedLead[]) {
    setLeads(parsed);
    onChange(
      parsed
        .filter((l) => !l.error)
        .slice(0, CAP) // cap to the per-campaign limit — the first CAP valid leads
        .map((l) => ({
          firstName: l.firstName,
          phone: l.e164!,
          email: l.email,
          recordId: l.recordId,
          emailVerification: l.emailVerification,
        })),
    );
  }

  function clear() {
    setFileName("");
    setCsvError("");
    apply([]);
    if (inputRef.current) inputRef.current.value = "";
  }

  function onFile(file: File | undefined) {
    setCsvError("");
    apply([]);
    // Reset so picking the same (edited) file again still fires onChange.
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    setFileName(file.name);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (res) => {
        const headers = res.meta.fields ?? [];
        const find = (aliases: string[]) => headers.find((h) => aliases.includes(norm(h)));
        const hName = find(HEADER_ALIASES.firstName);
        const hPhone = find(HEADER_ALIASES.phone);
        const hEmail = find(HEADER_ALIASES.email);
        const hRecord = find(HEADER_ALIASES.recordId);
        const hVerify = find(HEADER_ALIASES.emailVerification);
        const missing = [!hName && "First Name", !hPhone && "First Phone", !hEmail && "Email"].filter(Boolean);
        if (missing.length) {
          setCsvError(`Missing column(s): ${missing.join(", ")}. Found: ${headers.join(", ") || "none"}`);
          return;
        }
        const seen = new Set<string>();
        const parsed: ParsedLead[] = res.data.map((r, i) => {
          const lead: ParsedLead = {
            row: i + 2,
            firstName: String(r[hName!] ?? "").trim(),
            phone: String(r[hPhone!] ?? "").trim(),
            email: "",
            recordId: hRecord ? String(r[hRecord] ?? "").trim() : "",
            emailVerification: hVerify ? String(r[hVerify] ?? "").trim() : "",
          };
          const em = cleanEmail(r[hEmail!]);
          lead.email = em.email;
          if (em.removed) lead.emailRemoved = em.removed;
          const p = checkPhone(lead.phone);
          if (!p.ok) return { ...lead, error: p.error };
          if (seen.has(p.e164)) return { ...lead, error: "Duplicate phone" };
          seen.add(p.e164);
          return { ...lead, e164: p.e164, warning: p.warning };
        });
        if (!parsed.length) setCsvError("The CSV has no rows.");
        apply(parsed);
      },
      error: (err) => setCsvError(err.message),
    });
  }

  return (
    <div>
      <p className="text-[0.85rem] text-gray mb-5">
        Columns: <b>First Name</b>, <b>First Phone</b>, <b>Email</b> (optional: <b>Record ID</b>,{" "}
        <b>Email Verification</b>). Phone numbers must include the country code (e.g. +44…, +1…). Up to {CAP} leads
        per campaign.{" "}
        <button type="button" onClick={downloadSample} className="text-ink underline underline-offset-4 decoration-gold">
          Download a sample
        </button>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="btn btn-secondary">
          {fileName ? "Choose a different file" : "Choose CSV file"}
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
        {fileName && (
          <>
            <span className="text-[0.85rem] text-gray">{fileName}</span>
            <button
              type="button"
              onClick={clear}
              className="text-[0.6rem] uppercase tracking-[0.18em] text-gray hover:text-bad"
            >
              ✕ Remove file
            </button>
          </>
        )}
      </div>
      {csvError && <p className="mt-3 text-[0.85rem] text-bad">{csvError}</p>}

      {leads.length > 0 && (
        <div className="mt-6">
          <div className="flex flex-wrap gap-2 mb-4">
            <span className="tag" style={{ color: "var(--green)" }}>
              {Math.min(stats.valid, CAP)} ready to call
            </span>
            {stats.capped > 0 && (
              <span className="tag" style={{ color: "var(--warn)" }}>
                {stats.capped} over the {CAP} cap — not included
              </span>
            )}
            {stats.invalid > 0 && (
              <span className="tag" style={{ color: "var(--red)" }}>
                {stats.invalid} skipped
              </span>
            )}
            {stats.emailsRemoved > 0 && (
              <span className="tag" style={{ color: "var(--gray)" }}>
                {stats.emailsRemoved} placeholder emails removed
              </span>
            )}
            {stats.warned > 0 && (
              <span className="tag" style={{ color: "var(--warn)" }}>
                {stats.warned} can be called but not texted
              </span>
            )}
          </div>
          <div className="max-h-80 overflow-auto border-t border-hairline">
            <table className="deck-table w-full text-[0.82rem]">
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th>Row</th>
                  <th>First Name</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l.row} className={l.error ? "opacity-60" : ""}>
                    <td className="!py-2 text-gray">{l.row}</td>
                    <td className="!py-2">{l.firstName || <span className="text-gray">—</span>}</td>
                    <td className="!py-2 tabular-nums">{l.e164 ?? l.phone}</td>
                    <td className="!py-2">
                      {l.email ||
                        (l.emailRemoved && <span className="text-gray line-through">{l.emailRemoved}</span>)}
                    </td>
                    <td className="!py-2 text-[0.75rem]">
                      {l.error ? (
                        <span className="text-bad">{l.error}</span>
                      ) : l.warning ? (
                        <span className="text-warn">{l.warning}</span>
                      ) : (
                        <span className="text-ok">OK</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
