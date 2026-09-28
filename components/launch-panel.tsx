"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Campaign } from "@/lib/db";
import { CALLING_WINDOW_LABEL, isWithinCallingWindow, localParts } from "@/lib/time";

const TIMEZONES = [
  "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Rome", "Europe/Berlin",
  "Europe/Madrid", "Europe/Amsterdam", "Europe/Zurich", "Europe/Stockholm", "Europe/Copenhagen", "Europe/Athens",
  "America/New_York", "America/Toronto", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Mexico_City", "America/Sao_Paulo", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Hong_Kong",
  "Asia/Manila", "Asia/Jakarta", "Asia/Bangkok", "Asia/Kuala_Lumpur", "Asia/Tokyo", "Asia/Seoul", "Asia/Taipei",
  "Australia/Sydney", "Australia/Melbourne", "Australia/Perth", "Pacific/Auckland",
];

const VARS = ["prospect_name", "event_name", "event_city", "event_venue", "event_date", "host_name", "caller_name"];

type Assistant = { id: string; name: string };

export type LaunchConfig = {
  assistantId: string;
  assistantName: string;
  timezone: string;
  concurrency: number;
  smsEnabled: boolean;
  smsTemplate: string;
};

export default function LaunchPanel({
  mode,
  count,
  campaign,
  defaultSmsTemplate,
  busy,
  onLaunch,
}: {
  mode: "start" | "retry";
  count: number;
  campaign: Campaign;
  defaultSmsTemplate: string;
  busy: boolean;
  onLaunch: (cfg: LaunchConfig) => void;
}) {
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [assistantError, setAssistantError] = useState("");
  const [assistantId, setAssistantId] = useState("");
  const [tz, setTz] = useState(
    () => campaign.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
  );
  const [concurrency, setConcurrency] = useState(campaign.concurrency || 1);
  const [smsEnabled, setSmsEnabled] = useState(mode === "start" ? true : campaign.sms_enabled);
  const [smsTemplate, setSmsTemplate] = useState(campaign.sms_template || defaultSmsTemplate);
  const [now, setNow] = useState(() => new Date());
  const smsRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/assistants")
      .then((r) => r.json())
      .then((j) => {
        const list: Assistant[] = j.assistants ?? [];
        setAssistants(list);
        if (j.error) setAssistantError(j.error);
        // "Web App - Call" is the normal calling assistant; "Web App - SMS/VM" only
        // drops a voicemail / text.
        const preferred =
          list.find((a) => /web app\s*-\s*call/i.test(a.name)) ??
          (mode === "retry"
            ? list.find((a) => /FU.*NO VM/i.test(a.name))
            : list.find((a) => /golden template.*1st round/i.test(a.name)));
        setAssistantId((preferred ?? list[0])?.id ?? "");
      })
      .catch((e) => setAssistantError(String(e)));
  }, [mode]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const zones = useMemo(() => (tz && !TIMEZONES.includes(tz) ? [tz, ...TIMEZONES] : TIMEZONES), [tz]);
  const open = tz ? isWithinCallingWindow(tz, now) : false;
  const local = tz ? localParts(tz, now) : null;

  function insertVar(v: string) {
    const el = smsRef.current;
    const token = `{{${v}}}`;
    if (!el) return setSmsTemplate(smsTemplate + token);
    const s = el.selectionStart ?? smsTemplate.length;
    const e = el.selectionEnd ?? smsTemplate.length;
    setSmsTemplate(smsTemplate.slice(0, s) + token + smsTemplate.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
    });
  }

  const assistant = assistants.find((a) => a.id === assistantId);
  const canLaunch = !!assistant && open && !busy;

  return (
    <section className="card px-[26px] py-[22px] relative overflow-hidden">
      <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-gold" aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">
          {mode === "start" ? `Start calling · ${count} leads` : `Retry round · ${count} Voicemail / No Answer leads`}
        </h3>
        {local && (
          <span
            className="tag"
            style={{ color: open ? "var(--green)" : "var(--red)" }}
          >
            {open ? "🟢 Window open" : "🔴 Window closed"} · {local.weekday} {local.time}
          </span>
        )}
      </div>

      <div className="grid sm:grid-cols-3 gap-x-10 gap-y-6">
        <div>
          <label className="label">Assistant</label>
          <select
            className="field"
            value={assistantId}
            onChange={(e) => setAssistantId(e.target.value)}
          >
            {assistants.length === 0 && <option value="">{assistantError ? "Unavailable" : "Loading…"}</option>}
            {assistants.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {assistantError && <p className="text-[0.75rem] text-bad mt-1.5">{assistantError}</p>}
        </div>
        <div>
          <label className="label">Calling timezone</label>
          <select
            className="field"
            value={tz}
            onChange={(e) => setTz(e.target.value)}
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <p className="text-[0.72rem] text-gray mt-1.5">Use the leads&apos; timezone. Calls only go out {CALLING_WINDOW_LABEL}.</p>
        </div>
        <div>
          <label className="label">Calls at once (max 5)</label>
          <input
            type="number"
            min={1}
            max={5}
            value={concurrency}
            onChange={(e) => setConcurrency(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
            className="field"
          />
          <p className="text-[0.72rem] text-gray mt-1.5">
            How many leads Alex phones at the same time — not the total number of calls.
          </p>
        </div>
      </div>

      <div className="mt-7 border-t border-hairline pt-5">
        <label className="flex items-center gap-2 text-[0.85rem] font-medium cursor-pointer">
          <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} />
          Text a follow-up after Voicemail / No Answer
        </label>
        {smsEnabled && (
          <div className="mt-3">
            <textarea
              ref={smsRef}
              value={smsTemplate}
              onChange={(e) => setSmsTemplate(e.target.value)}
              className="field min-h-24"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {VARS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertVar(v)}
                  className="chip !py-1 !px-2.5 !normal-case !tracking-normal !text-[0.7rem]"
                >
                  + {`{{${v}}}`}
                </button>
              ))}
            </div>
            <p className="text-[0.72rem] text-gray mt-2">
              Skipped if the number was texted in the last 2 days. If Twilio&apos;s account limit is full, the text is queued and sent when capacity frees up.
            </p>
          </div>
        )}
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-5">
        <button
          disabled={!canLaunch}
          onClick={() =>
            assistant &&
            onLaunch({ assistantId: assistant.id, assistantName: assistant.name, timezone: tz, concurrency, smsEnabled, smsTemplate })
          }
          className="btn btn-primary"
        >
          {busy ? "Starting…" : mode === "start" ? "▶ Start calling" : "▶ Start retry round"}
        </button>
        {!open && tz && (
          <span className="text-[0.8rem] text-bad">
            It&apos;s outside {CALLING_WINDOW_LABEL} in {tz.split("/").pop()?.replace(/_/g, " ")}. Try again during business hours.
          </span>
        )}
      </div>
    </section>
  );
}
