"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { checkPhone } from "@/lib/phone";
import { PRONOUNS } from "@/lib/options";

const EVENT_FORMATS = [
  "In-person Roundtable",
  "Dinner Discussion",
  "Dinner Roundtable",
  "Virtual Roundtable",
  "In-person Masterclass",
  "Lunch Masterclass",
  "Masterclass",
];

const HEADER_ALIASES = {
  firstName: ["firstname", "first", "name", "prospectname"],
  phone: ["firstphone", "phone", "phonenumber", "mobilephonenumber", "mobilephone", "mobile"],
  email: ["email", "emailaddress", "prospectemail"],
  // optional, carried through to the export
  recordId: ["recordid", "id", "hubspotid", "contactid"],
  emailVerification: ["emailverification", "verificationscore", "emailscore"],
};

type ParsedLead = {
  row: number;
  firstName: string;
  phone: string;
  email: string;
  recordId: string;
  emailVerification: string;
  e164?: string;
  error?: string;
  warning?: string;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="label">
        {label} <span className="text-gold">*</span>
      </label>
      {children}
      {hint && <p className="text-[0.72rem] text-gray mt-1.5">{hint}</p>}
    </div>
  );
}

const input = "field";

export default function NewCampaignForm({
  defaultGdName,
  defaultGdEmail,
}: {
  defaultGdName: string;
  defaultGdEmail: string;
}) {
  const router = useRouter();
  const [f, setF] = useState({
    name: "",
    eventName: "",
    eventVenue: "",
    eventCity: "",
    eventDate: "",
    eventTime: "",
    eventFormat: "",
    gdName: defaultGdName,
    gdEmail: defaultGdEmail,
    gdPronouns: "",
    targetAudience: "",
    eventContext: "",
  });
  const [fileName, setFileName] = useState("");
  const [csvError, setCsvError] = useState("");
  const [leads, setLeads] = useState<ParsedLead[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  const stats = useMemo(() => {
    const valid = leads.filter((l) => !l.error);
    return { valid: valid.length, invalid: leads.length - valid.length, warned: valid.filter((l) => l.warning).length };
  }, [leads]);

  function onFile(file: File | undefined) {
    setCsvError("");
    setLeads([]);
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
            email: String(r[hEmail!] ?? "").trim(),
            recordId: hRecord ? String(r[hRecord] ?? "").trim() : "",
            emailVerification: hVerify ? String(r[hVerify] ?? "").trim() : "",
          };
          const p = checkPhone(lead.phone);
          if (!p.ok) return { ...lead, error: p.error };
          if (seen.has(p.e164)) return { ...lead, error: "Duplicate phone" };
          seen.add(p.e164);
          return { ...lead, e164: p.e164, warning: p.warning };
        });
        if (!parsed.length) setCsvError("The CSV has no rows.");
        setLeads(parsed);
      },
      error: (err) => setCsvError(err.message),
    });
  }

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

  const fieldsDone = Object.values(f).every((v) => v.trim());
  const canSubmit = fieldsDone && stats.valid > 0 && !saving;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...f,
          leads: leads.filter((l) => !l.error).map((l) => ({
            firstName: l.firstName,
            phone: l.e164,
            email: l.email,
            recordId: l.recordId,
            emailVerification: l.emailVerification,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create the campaign");
      router.push(`/campaigns/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <section className="card px-[26px] py-[22px]">
        <div className="flex items-baseline gap-3 mb-6">
          <span className="display text-[1.6rem] text-gold">I.</span>
          <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Campaign & event details</h3>
        </div>
        <div className="grid sm:grid-cols-2 gap-x-10 gap-y-6">
          <Field label="Campaign Name" hint="Internal name, e.g. HPE_GUES_SG_FO Darrell_Initial">
            <input className={input} value={f.name} onChange={set("name")} required />
          </Field>
          <Field label="Event Name" hint="Exactly as Alex should say it on the call">
            <input className={input} value={f.eventName} onChange={set("eventName")} required />
          </Field>
          <Field label="Event Location (Venue + City)">
            <div className="grid grid-cols-2 gap-4">
              <input className={input} placeholder="Venue" value={f.eventVenue} onChange={set("eventVenue")} required />
              <input className={input} placeholder="City" value={f.eventCity} onChange={set("eventCity")} required />
            </div>
          </Field>
          <Field label="Event Date">
            <input type="date" className={input} value={f.eventDate} onChange={set("eventDate")} required />
          </Field>
          <Field label="Event Time" hint="Local time at the event, e.g. 6:00 PM">
            <input type="time" className={input} value={f.eventTime} onChange={set("eventTime")} required />
          </Field>
          <Field label="Event Format">
            <input
              className={input}
              list="event-formats"
              placeholder="Pick or type"
              value={f.eventFormat}
              onChange={set("eventFormat")}
              required
            />
            <datalist id="event-formats">
              {EVENT_FORMATS.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </Field>
          <Field label="Target Audience" hint="e.g. Leaders in Tech, CFOs in Financial Services">
            <input className={input} value={f.targetAudience} onChange={set("targetAudience")} required />
          </Field>
          <Field label="GD" hint="The person whose invite Alex follows up on">
            <input className={input} value={f.gdName} onChange={set("gdName")} required />
          </Field>
          <Field label="GD Email" hint="SMS replies and results notifications go here">
            <input type="email" className={input} value={f.gdEmail} onChange={set("gdEmail")} required />
          </Field>
          <Field label="GD Pronouns" hint="How Alex refers to the GD on the call">
            <select className={input} value={f.gdPronouns} onChange={set("gdPronouns")} required>
              <option value="" disabled>
                Select…
              </option>
              {PRONOUNS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Event Context" hint="The topic in a sentence or two — Alex uses it to explain the event">
              <textarea className={input + " min-h-24 mt-2"} value={f.eventContext} onChange={set("eventContext")} required />
            </Field>
          </div>
        </div>
      </section>

      <section className="card px-[26px] py-[22px]">
        <div className="flex items-baseline gap-3 mb-6">
          <span className="display text-[1.6rem] text-gold">II.</span>
          <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Upload CSV</h3>
        </div>
        <p className="text-[0.85rem] text-gray mb-5 -mt-2">
          Columns: <b>First Name</b>, <b>First Phone</b>, <b>Email</b> (optional: <b>Record ID</b>,{" "}
          <b>Email Verification</b>). Phone numbers must include the country code (e.g. +44…, +1…).{" "}
          <button type="button" onClick={downloadSample} className="text-ink underline underline-offset-4 decoration-gold">
            Download a sample
          </button>
        </p>
        <label className="btn btn-secondary">
          {fileName ? "Choose a different file" : "Choose CSV file"}
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        {fileName && <span className="ml-4 text-[0.85rem] text-gray">{fileName}</span>}
        {csvError && <p className="mt-3 text-[0.85rem] text-bad">{csvError}</p>}

        {leads.length > 0 && (
          <div className="mt-6">
            <div className="flex flex-wrap gap-2 mb-4">
              <span className="tag" style={{ color: "var(--green)" }}>
                {stats.valid} ready to call
              </span>
              {stats.invalid > 0 && (
                <span className="tag" style={{ color: "var(--red)" }}>
                  {stats.invalid} skipped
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
                      <td className="!py-2">{l.email}</td>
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
      </section>

      {error && <p className="text-[0.85rem] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={!canSubmit} className="btn btn-primary">
          {saving ? "Creating…" : `Create campaign${stats.valid ? ` (${stats.valid} leads)` : ""}`}
        </button>
        <span className="text-[0.75rem] text-gray">Nothing is called yet: you&apos;ll choose when to start on the next screen.</span>
      </div>
    </form>
  );
}
