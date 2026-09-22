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
        const preferred =
          mode === "retry"
            ? list.find((a) => /FU.*NO VM/i.test(a.name))
            : list.find((a) => /golden template.*1st round/i.test(a.name));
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
    <section className="bg-white rounded-xl shadow-sm border-2 border-[#f7be68] p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="font-semibold text-[#12100e]">
          {mode === "start" ? `Start calling · ${count} leads` : `Retry round · ${count} Voicemail / No Answer leads`}
        </h3>
        {local && (
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${open ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}
          >
            {open ? "🟢 Window open" : "🔴 Window closed"} · {local.weekday} {local.time}
          </span>
        )}
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Assistant</label>
          <select
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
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
          {assistantError && <p className="text-xs text-red-600 mt-1">{assistantError}</p>}
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Calling timezone</label>
          <select
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            value={tz}
            onChange={(e) => setTz(e.target.value)}
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-400 mt-1">Use the leads&apos; timezone. Calls only go out {CALLING_WINDOW_LABEL}.</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Calls at once</label>
          <input
            type="number"
            min={1}
            max={5}
            value={concurrency}
            onChange={(e) => setConcurrency(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="mt-5 border-t border-gray-100 pt-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} />
          Text a follow-up after Voicemail / No Answer
        </label>
        {smsEnabled && (
          <div className="mt-2">
            <textarea
              ref={smsRef}
              value={smsTemplate}
              onChange={(e) => setSmsTemplate(e.target.value)}
              className="w-full min-h-24 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            />
            <div className="flex flex-wrap gap-1 mt-1">
              {VARS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertVar(v)}
                  className="rounded-full bg-[#fdf6ea] text-[#8a6a33] px-2 py-0.5 text-[11px] hover:bg-[#f7be68]"
                >
                  + {`{{${v}}}`}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Skipped automatically if the number was texted in the last 2 days or the 480/day limit is reached.
            </p>
          </div>
        )}
      </div>

      <div className="mt-5 flex items-center gap-4">
        <button
          disabled={!canLaunch}
          onClick={() =>
            assistant &&
            onLaunch({ assistantId: assistant.id, assistantName: assistant.name, timezone: tz, concurrency, smsEnabled, smsTemplate })
          }
          className="btn-primary px-6 py-3"
        >
          {busy ? "Starting…" : mode === "start" ? "▶ Start calling" : "▶ Start retry round"}
        </button>
        {!open && tz && (
          <span className="text-sm text-red-600">
            It&apos;s outside {CALLING_WINDOW_LABEL} in {tz.split("/").pop()?.replace(/_/g, " ")}. Try again during business hours.
          </span>
        )}
      </div>
    </section>
  );
}
