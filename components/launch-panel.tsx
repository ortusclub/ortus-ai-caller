"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Campaign } from "@/lib/db";
import { isSmsVmAssistant, useAssistants } from "./campaign-fields";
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

type SmsNumber = { phone: string; label: string; ukOnly: boolean };

export type LaunchConfig = {
  smsFromNumber: string;
  callMode: "ai" | "missed_call";
  assistantId: string;
  assistantName: string;
  timezone: string;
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
  const { assistants, error: assistantError } = useAssistants();
  const [callMode, setCallMode] = useState<"ai" | "missed_call">(campaign.call_mode ?? "ai");
  const [tz, setTz] = useState(
    () => campaign.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
  );
  const [smsEnabled, setSmsEnabled] = useState(mode === "start" ? true : campaign.sms_enabled);
  const [smsTemplate, setSmsTemplate] = useState(campaign.sms_template || defaultSmsTemplate);
  const [now, setNow] = useState(() => new Date());
  const [numbers, setNumbers] = useState<SmsNumber[]>([]);
  const [numberDefault, setNumberDefault] = useState("");
  const [smsFrom, setSmsFrom] = useState(campaign.sms_from_number ?? "");
  const [test, setTest] = useState({ firstName: "", phone: "", email: "" });
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [testError, setTestError] = useState("");
  const smsRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/sms-numbers")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setNumbers(j.numbers ?? []);
        setNumberDefault(j.default ?? "");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const zones = useMemo(() => (tz && !TIMEZONES.includes(tz) ? [tz, ...TIMEZONES] : TIMEZONES), [tz]);
  const open = tz ? isWithinCallingWindow(tz, now) : false;
  const local = tz ? localParts(tz, now) : null;

  async function sendTest() {
    setTestBusy(true);
    setTestResult("");
    setTestError("");
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...test,
          smsFromNumber: effectiveFrom,
          callMode,
          assistantId: assistant?.id ?? "",
          smsEnabled,
          smsTemplate,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Test failed");
      setTestResult(
        `${missedCall ? "Ringing" : "Calling"} ${test.phone} now · text ${j.sms}. Nothing was added to this campaign.`,
      );
    } catch (e) {
      setTestError(e instanceof Error ? e.message : String(e));
    } finally {
      setTestBusy(false);
    }
  }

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

  // The campaign type picks the assistant: AI call -> "Web App - Call".
  const assistant = assistants.find((a) => !isSmsVmAssistant(a.name)) ?? assistants[0];
  const missedCall = callMode === "missed_call";
  const smsVm = missedCall;
  const effectiveFrom = smsFrom || numberDefault;
  const ukOnlySelected = numbers.find((n) => n.phone === effectiveFrom)?.ukOnly ?? false;
  const canLaunch = (missedCall || !!assistant) && open && !busy;

  return (
    <section className="card px-[26px] py-[22px] relative overflow-hidden">
      <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-gold" aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">
          {mode === "start"
            ? `${smsVm ? "Start sending" : "Start calling"} · ${count} leads`
            : `Retry round · ${count} lead${count === 1 ? "" : "s"}`}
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

      <div className="mb-6">
        <div className="label mb-2">Campaign type</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCallMode("ai")}
            className={`chip !py-2.5 !px-5 ${!missedCall ? "chip-active" : ""}`}
          >
            📞 AI call
          </button>
          <button
            type="button"
            onClick={() => setCallMode("missed_call")}
            className={`chip !py-2.5 !px-5 ${missedCall ? "chip-active" : ""}`}
          >
            📭 VM/SMS
          </button>
        </div>
        <p className="text-[0.72rem] text-gray mt-2">
          {missedCall
            ? "Rings for a few seconds and hangs up, so they see a missed call — no AI, no Vapi cost — then sends the text below."
            : `Alex calls through Vapi and talks to whoever answers${assistant ? ` (${assistant.name})` : ""}.`}
        </p>
        {!missedCall && assistantError && <p className="text-[0.75rem] text-bad mt-1.5">{assistantError}</p>}
        {!missedCall && !assistant && !assistantError && (
          <p className="text-[0.75rem] text-gray mt-1.5">Loading the assistant…</p>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-x-10 gap-y-6">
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
          <p className="text-[0.72rem] text-gray mt-1.5">Use the leads&apos; timezone. {smsVm ? "Voicemails go out one at a time" : "Calls go out two at a time"}, {CALLING_WINDOW_LABEL}.</p>
        </div>
        <div>
          <label className="label">Text from</label>
          <select className="field" value={effectiveFrom} onChange={(e) => setSmsFrom(e.target.value)}>
            {numbers.length === 0 && <option value="">{numberDefault || "Loading…"}</option>}
            {numbers.map((n) => (
              <option key={n.phone} value={n.phone}>
                {n.phone}
                {n.ukOnly ? " · UK only" : ""}
                {n.phone === numberDefault ? " · default" : ""}
              </option>
            ))}
          </select>
          <p className="text-[0.72rem] text-gray mt-1.5">
            {ukOnlySelected
              ? "UK number: it can only text +44 numbers, others are skipped."
              : "The number your follow-up texts and replies come from."}
          </p>
        </div>
      </div>

      <div className="mt-7 border-t border-hairline pt-5">
        <label className="flex items-center gap-2 text-[0.85rem] font-medium cursor-pointer">
          <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} />
          {smsVm ? "Send the text after the voicemail" : "Text a follow-up after Voicemail / No Answer"}
        </label>
        {smsVm && (
          <p className="text-[0.72rem] text-gray mt-1.5">
            This is the whole point of an SMS/VM campaign — leave it on unless you only want the voicemail.
          </p>
        )}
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

      <div className="mt-7 border-t border-hairline pt-5">
        <div className="label mb-1">Test it on yourself first</div>
        <p className="text-[0.72rem] text-gray mb-3">
          One {missedCall ? "missed call" : "call"} to the number below using these exact settings. It doesn&apos;t touch
          the campaign or its leads.
        </p>
        <div className="grid sm:grid-cols-3 gap-x-6 gap-y-3">
          <input
            className="field"
            placeholder="First name"
            value={test.firstName}
            onChange={(e) => setTest({ ...test, firstName: e.target.value })}
          />
          <input
            className="field"
            placeholder="Number, e.g. +639…"
            value={test.phone}
            onChange={(e) => setTest({ ...test, phone: e.target.value })}
          />
          <input
            className="field"
            placeholder="Email (optional)"
            value={test.email}
            onChange={(e) => setTest({ ...test, email: e.target.value })}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={sendTest}
            disabled={!test.phone.trim() || testBusy || (!missedCall && !assistant)}
            className="btn btn-secondary btn-sm"
          >
            {testBusy ? "Sending…" : missedCall ? "Send test missed call" : "Send test call"}
          </button>
          {testResult && <span className="text-[0.8rem] text-ok">{testResult}</span>}
          {testError && <span className="text-[0.8rem] text-bad">{testError}</span>}
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-5">
        <button
          disabled={!canLaunch}
          onClick={() =>
            onLaunch({
              smsFromNumber: effectiveFrom,
              callMode,
              assistantId: assistant?.id ?? "",
              assistantName: assistant?.name ?? "",
              timezone: tz,
              smsEnabled,
              smsTemplate,
            })
          }
          className="btn btn-primary"
        >
          {busy ? "Starting…" : mode === "start" ? (smsVm ? "▶ Start sending" : "▶ Start calling") : "▶ Start retry round"}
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
