"use client";

import { useEffect, useState } from "react";
import { normalizeGuestRange, PRONOUNS } from "@/lib/options";
import type { Campaign } from "@/lib/db";

export type Assistant = { id: string; name: string };

/** True for the assistant that only drops a voicemail + text (no live conversation). */
export function isSmsVmAssistant(name: string): boolean {
  return /sms|vm/i.test(name) && !/call/i.test(name);
}

// The campaign/event fields, shared by the New campaign form and "Edit details"
// on the campaign page, so both validate and behave the same way.

export const EVENT_FORMATS = [
  "Virtual Roundtable",
  "Virtual Masterclass",
  "Breakfast Roundtable",
  "Lunch Roundtable",
  "Dinner Roundtable",
  "Breakfast Masterclass",
  "Lunch Masterclass",
  "Dinner Masterclass",
];

export type CampaignValues = {
  assistantId: string;
  assistantName: string;
  name: string;
  eventName: string;
  eventVenue: string;
  eventCity: string;
  eventDate: string;
  eventTime: string;
  eventFormat: string;
  gdName: string;
  gdEmail: string;
  gdPronouns: string;
  targetAudience: string;
  expectedGuests: string;
  clientName: string;
  eventContext: string;
};

export function emptyCampaign(gdName = "", gdEmail = ""): CampaignValues {
  return {
    assistantId: "",
    assistantName: "",
    name: "",
    eventName: "",
    eventVenue: "",
    eventCity: "",
    eventDate: "",
    eventTime: "",
    eventFormat: "",
    gdName,
    gdEmail,
    gdPronouns: "",
    targetAudience: "",
    expectedGuests: "",
    clientName: "",
    eventContext: "",
  };
}

export function campaignToValues(c: Campaign): CampaignValues {
  return {
    assistantId: c.assistant_id ?? "",
    assistantName: c.assistant_name ?? "",
    name: c.name,
    eventName: c.event_name,
    eventVenue: c.event_venue,
    eventCity: c.event_city,
    eventDate: c.event_date,
    eventTime: c.event_time,
    eventFormat: c.event_format,
    gdName: c.gd_name,
    gdEmail: c.gd_email,
    gdPronouns: c.gd_pronouns,
    targetAudience: c.target_audience,
    expectedGuests: c.expected_guests,
    clientName: c.client_name,
    eventContext: c.event_context,
  };
}

/** Co-host is the only optional field. */
export function isComplete(f: CampaignValues): boolean {
  return Object.entries(f).every(([k, v]) => k === "clientName" || String(v).trim());
}

/** The assistant list from Vapi (already filtered to the "Web App" ones). */
export function useAssistants() {
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/assistants")
      .then((r) => r.json())
      .then((j) => {
        setAssistants(j.assistants ?? []);
        if (j.error) setError(j.error);
      })
      .catch((e) => setError(String(e)));
  }, []);
  return { assistants, error };
}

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

export default function CampaignFields({
  values: f,
  onChange,
}: {
  values: CampaignValues;
  onChange: (next: CampaignValues) => void;
}) {
  const { assistants, error: assistantError } = useAssistants();

  // Preselect the calling assistant once the list arrives.
  useEffect(() => {
    if (f.assistantId || assistants.length === 0) return;
    const preferred = assistants.find((a) => !isSmsVmAssistant(a.name)) ?? assistants[0];
    onChange({ ...f, assistantId: preferred.id, assistantName: preferred.name });
  }, [assistants, f, onChange]);

  const set =
    (k: keyof CampaignValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      onChange({ ...f, [k]: e.target.value });

  return (
        <div className="grid sm:grid-cols-2 gap-x-10 gap-y-6">
          <Field
            label="Assistant"
            hint={
              isSmsVmAssistant(f.assistantName)
                ? "Leaves a voicemail and sends the text — no live conversation"
                : "Alex calls and talks to whoever answers"
            }
          >
            <select
              className={input}
              value={f.assistantId}
              onChange={(e) => {
                const a = assistants.find((x) => x.id === e.target.value);
                onChange({ ...f, assistantId: e.target.value, assistantName: a?.name ?? "" });
              }}
              required
            >
              {assistants.length === 0 && <option value="">{assistantError ? "Unavailable" : "Loading…"}</option>}
              {assistants.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {assistantError && <p className="text-[0.75rem] text-bad mt-1.5">{assistantError}</p>}
          </Field>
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
              onBlur={() => onChange({ ...f, expectedGuests: normalizeGuestRange(f.expectedGuests) })}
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
  );
}
