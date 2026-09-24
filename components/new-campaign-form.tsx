"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CsvUpload, { type UploadLead } from "./csv-upload";
import { normalizeGuestRange, PRONOUNS } from "@/lib/options";

const EVENT_FORMATS = [
  "Virtual Roundtable",
  "Virtual Masterclass",
  "Breakfast Roundtable",
  "Lunch Roundtable",
  "Dinner Roundtable",
  "Breakfast Masterclass",
  "Lunch Masterclass",
  "Dinner Masterclass",
];

function Field({
  label,
  hint,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="label">
        {label} {optional ? <span className="text-gray">(optional)</span> : <span className="text-gold">*</span>}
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
    expectedGuests: "",
    clientName: "",
    eventContext: "",
  });
  const [leads, setLeads] = useState<UploadLead[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  // clientName (co-host) is the only optional field
  const fieldsDone = Object.entries(f).every(([k, v]) => k === "clientName" || v.trim());
  const canSubmit = fieldsDone && leads.length > 0 && !saving;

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
          leads,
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
              placeholder="Pick from the list or type your own"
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
          <Field label="Expected Guests" hint="A number or a range — “10-20” is read out as “10 to 20”">
            <input
              className={input}
              value={f.expectedGuests}
              onChange={set("expectedGuests")}
              onBlur={() => setF((p) => ({ ...p, expectedGuests: normalizeGuestRange(p.expectedGuests) }))}
              placeholder="e.g. 15, or 10-20"
              required
            />
          </Field>
          <Field label="Co-host" optional hint="The client hosting with Ortus — leave blank if there isn't one">
            <input className={input} value={f.clientName} onChange={set("clientName")} placeholder="e.g. HPE" />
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
        <CsvUpload onChange={setLeads} />
      </section>

      {error && <p className="text-[0.85rem] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={!canSubmit} className="btn btn-primary">
          {saving ? "Creating…" : `Create campaign${leads.length ? ` (${leads.length} leads)` : ""}`}
        </button>
        <span className="text-[0.75rem] text-gray">Nothing is called yet: you&apos;ll choose when to start on the next screen.</span>
      </div>
    </form>
  );
}
