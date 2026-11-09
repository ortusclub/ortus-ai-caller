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
  name: string;
  eventName: string;
  eventVenue: string;
  eventCity: string;
  eventDate: string;
  eventTime: string;
  eventTimezone: string;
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
    name: "",
    eventName: "",
    eventVenue: "",
    eventCity: "",
    eventDate: "",
    eventTime: "",
    eventTimezone: "",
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
    name: c.name,
    eventName: c.event_name,
    eventVenue: c.event_venue,
    eventCity: c.event_city,
    eventDate: c.event_date,
    eventTime: c.event_time,
    eventTimezone: c.event_timezone ?? "",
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

/** Optional: co-host, venue, city and timezone. */
const OPTIONAL = new Set(["clientName", "gdEmail", "eventVenue", "eventCity", "eventTimezone"]);

export function isComplete(f: CampaignValues): boolean {
  // clientName is optional; gdEmail isn't typed at all any more (the server fills it in
  // from the signed-in account), so an older campaign without one can still be saved.
  return Object.entries(f).every(([k, v]) => OPTIONAL.has(k) || String(v).trim());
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
  const set =
    (k: keyof CampaignValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      onChange({ ...f, [k]: e.target.value });

  return (
        <div className="grid sm:grid-cols-2 gap-x-10 gap-y-6">
          <Field label="Campaign Name" hint="Internal name, e.g. HPE_GUES_SG_FO Darrell_Initial">
            <input className={input} value={f.name} onChange={set("name")} required />
          </Field>
          <Field label="Event Name" hint="Exactly as Alex should say it on the call">
            <input className={input} value={f.eventName} onChange={set("eventName")} required />
          </Field>
          <Field label="Event Location (Venue + City)" optional hint="Leave blank for a virtual event">
            <div className="grid grid-cols-2 gap-4">
              <input className={input} placeholder="Venue" value={f.eventVenue} onChange={set("eventVenue")} />
              <input className={input} placeholder="City" value={f.eventCity} onChange={set("eventCity")} />
            </div>
          </Field>
          <Field label="Event Date">
            <input type="date" className={input} value={f.eventDate} onChange={set("eventDate")} required />
          </Field>
          <Field label="Event Time" hint="Local time at the event, e.g. 6:00 PM">
            <input type="time" className={input} value={f.eventTime} onChange={set("eventTime")} required />
          </Field>
          <Field label="Event Timezone" optional hint="e.g. CET, Eastern Time, GMT+1">
            <input className={input} value={f.eventTimezone} onChange={set("eventTimezone")} placeholder="e.g. CET" />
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
          {/* Fixed to the signed-in account: it decides who owns the campaign and where
              replies land, so a typo here would hand it to nobody. */}
          <Field label="GD Email" hint="Your Ortus account — replies and results come back to you">
            <div className={`${input} flex items-center gap-2 text-gray`}>
              <span className="truncate">{f.gdEmail || "—"}</span>
              <span className="ml-auto text-[0.6rem] uppercase tracking-[0.16em] text-gray-faint">Locked</span>
            </div>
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
