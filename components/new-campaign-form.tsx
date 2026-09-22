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
      <label className="block text-xs font-medium text-gray-600 mb-1">
        {label} <span className="text-red-500">*</span>
      </label>
      {children}
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

const input =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#f7be68]";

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
      <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <h3 className="font-semibold text-[#12100e] mb-4">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#f7be68] text-xs font-bold mr-2">
            1
          </span>
          Campaign & event details
        </h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Campaign Name" hint="Internal name, e.g. HPE_GUES_SG_FO Darrell_Initial">
            <input className={input} value={f.name} onChange={set("name")} required />
          </Field>
          <Field label="Event Name" hint="Exactly as Alex should say it on the call">
            <input className={input} value={f.eventName} onChange={set("eventName")} required />
          </Field>
          <Field label="Event Location (Venue + City)">
            <div className="grid grid-cols-2 gap-2">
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
              <textarea className={input + " min-h-24"} value={f.eventContext} onChange={set("eventContext")} required />
            </Field>
          </div>
        </div>
      </section>

      <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <h3 className="font-semibold text-[#12100e] mb-1">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#f7be68] text-xs font-bold mr-2">
            2
          </span>
          Upload CSV
        </h3>
        <p className="text-sm text-gray-500 mb-4">
          Columns: <b>First Name</b>, <b>First Phone</b>, <b>Email</b> (optional: <b>Record ID</b>,{" "}
          <b>Email Verification</b>). Phone numbers must include the country code (e.g. +44…, +1…).{" "}
          <button type="button" onClick={downloadSample} className="text-[#b08d4f] underline">
            Download a sample
          </button>
        </p>
        <label className="inline-flex cursor-pointer rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 bg-white">
          {fileName ? "Choose a different file" : "Choose CSV file"}
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        {fileName && <span className="ml-3 text-sm text-gray-600">{fileName}</span>}
        {csvError && <p className="mt-3 text-sm text-red-600">{csvError}</p>}

        {leads.length > 0 && (
          <div className="mt-4">
            <div className="flex flex-wrap gap-2 text-sm mb-3">
              <span className="rounded-full bg-green-100 text-green-800 px-3 py-1">{stats.valid} ready to call</span>
              {stats.invalid > 0 && (
                <span className="rounded-full bg-red-100 text-red-700 px-3 py-1">{stats.invalid} skipped</span>
              )}
              {stats.warned > 0 && (
                <span className="rounded-full bg-amber-100 text-amber-800 px-3 py-1">
                  {stats.warned} can be called but not texted
                </span>
              )}
            </div>
            <div className="max-h-80 overflow-auto border border-gray-200 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">First Name</th>
                    <th className="px-3 py-2">Phone</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {leads.map((l) => (
                    <tr key={l.row} className={l.error ? "bg-red-50/60" : ""}>
                      <td className="px-3 py-1.5 text-gray-400">{l.row}</td>
                      <td className="px-3 py-1.5">{l.firstName || <span className="text-gray-400">—</span>}</td>
                      <td className="px-3 py-1.5 font-mono text-xs">{l.e164 ?? l.phone}</td>
                      <td className="px-3 py-1.5">{l.email}</td>
                      <td className="px-3 py-1.5 text-xs">
                        {l.error ? (
                          <span className="text-red-600">{l.error}</span>
                        ) : l.warning ? (
                          <span className="text-amber-700">{l.warning}</span>
                        ) : (
                          <span className="text-green-700">OK</span>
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

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-lg bg-[#484d49] text-white px-6 py-3 font-medium hover:bg-[#12100e] disabled:opacity-40"
        >
          {saving ? "Creating…" : `Create campaign${stats.valid ? ` (${stats.valid} leads)` : ""}`}
        </button>
        <span className="text-xs text-gray-500">Nothing is called yet: you&apos;ll choose when to start on the next screen.</span>
      </div>
    </form>
  );
}
