"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StatusBadge, { LeadStatus } from "./status-badge";
import LaunchPanel from "./launch-panel";
import type { Campaign, Lead } from "@/lib/db";
import { spokenDate, spokenTime } from "@/lib/time";

type Data = { campaign: Campaign; leads: Lead[]; budget: { spend: number | null; limit: number } };

const OUTCOME_GROUPS: { label: string; match: (s: string) => boolean; tone: string }[] = [
  { label: "Spoke to Human", match: (s) => s === "Spoke to Human", tone: "text-green-700" },
  { label: "Voicemail", match: (s) => s === "Voicemail", tone: "text-purple-700" },
  { label: "No Answer", match: (s) => s === "No Answer", tone: "text-amber-700" },
  { label: "Calling", match: (s) => s === "Calling...", tone: "text-blue-700" },
  { label: "Queued", match: (s) => s === "Queued" || s === "Pending", tone: "text-sky-700" },
  {
    label: "Other",
    match: (s) => !["Spoke to Human", "Voicemail", "No Answer", "Calling...", "Queued", "Pending"].includes(s),
    tone: "text-gray-700",
  },
];

function fmt(ts: string | null) {
  if (!ts) return "";
  return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function CampaignView({ id, defaultSmsTemplate }: { id: string; defaultSmsTemplate: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [filter, setFilter] = useState<string>("All");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/campaigns/${id}`, { cache: "no-store" });
    if (!res.ok) {
      setLoadError(res.status === 404 ? "Campaign not found." : "Could not load the campaign.");
      return;
    }
    setData(await res.json());
  }, [id]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const running = data?.campaign.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [running, load]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    setActionError("");
    try {
      const res = await fetch(`/api/campaigns/${id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Action failed");
      if (action === "delete") {
        router.push("/");
        return;
      }
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  const counts = useMemo(() => {
    const leads = data?.leads ?? [];
    return {
      groups: OUTCOME_GROUPS.map((g) => ({ ...g, n: leads.filter((l) => g.match(l.status)).length })),
      sms: leads.filter((l) => l.sms_status.startsWith("✅")).length,
      replies: leads.filter((l) => l.last_reply).length,
      good: leads.filter((l) => l.lead_quality === "GOOD").length,
      retryable: leads.filter((l) => l.status === "Voicemail" || l.status === "No Answer").length,
    };
  }, [data]);

  if (loadError) return <p className="mt-6 text-red-600">{loadError}</p>;
  if (!data) return <p className="mt-6 text-gray-500">Loading…</p>;
  const { campaign: c, leads, budget } = data;
  const visible = filter === "All" ? leads : leads.filter((l) => OUTCOME_GROUPS.find((g) => g.label === filter)!.match(l.status));

  return (
    <div className="mt-2 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-2xl font-serif text-[#12100e]">{c.name}</h2>
            <StatusBadge status={c.status} />
          </div>
          <p className="text-sm text-gray-600 mt-1">
            <b>{c.event_name}</b> · {c.event_format} · {c.event_venue}, {c.event_city} · {spokenDate(c.event_date)}
            {c.event_time && ` · ${spokenTime(c.event_time)}`}
          </p>
          <p className="text-xs text-gray-500 mt-0.5">
            GD {c.gd_name} ({c.gd_pronouns}, {c.gd_email}) · audience: {c.target_audience} · created by {c.created_by}
          </p>
          {c.status_note && <p className="text-sm text-gray-700 mt-2">{c.status_note}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {c.status === "running" && (
            <button onClick={() => act("pause")} disabled={!!busy} className="btn-secondary">
              Pause
            </button>
          )}
          {c.status === "paused" && (
            <button onClick={() => act("resume")} disabled={!!busy} className="btn-primary">
              Resume
            </button>
          )}
          {(c.status === "running" || c.status === "paused") && (
            <button
              onClick={() => confirm("Stop this campaign? Queued calls will be cancelled.") && act("stop")}
              disabled={!!busy}
              className="btn-danger"
            >
              Stop
            </button>
          )}
          <a href={`/api/campaigns/${id}/export`} className="btn-secondary">
            Export CSV
          </a>
          {c.status !== "running" && (
            <button
              onClick={() => confirm("Delete this campaign and all its call results?") && act("delete")}
              disabled={!!busy}
              className="text-xs text-gray-400 hover:text-red-600 underline px-2"
            >
              Delete
            </button>
          )}
        </div>
      </div>
      {actionError && <p className="text-sm text-red-600">{actionError}</p>}

      {/* Stats */}
      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
        <Stat label="Leads" value={leads.length} />
        {counts.groups.map((g) => (
          <Stat key={g.label} label={g.label} value={g.n} tone={g.tone} />
        ))}
        <Stat label="SMS sent" value={counts.sms} />
        <Stat label="Replies" value={counts.replies} tone={counts.replies ? "text-[#b08d4f]" : undefined} />
      </div>
      {budget.spend !== null && (
        <p className="text-xs text-gray-500">
          Vapi spend today (all campaigns, incl. the sheet): ${budget.spend.toFixed(2)} of ${budget.limit} daily budget
        </p>
      )}

      {/* Launch */}
      {c.status === "draft" && (
        <LaunchPanel
          mode="start"
          count={leads.length}
          campaign={c}
          defaultSmsTemplate={defaultSmsTemplate}
          busy={busy === "start"}
          onLaunch={(cfg) => act("start", cfg)}
        />
      )}
      {(c.status === "completed" || c.status === "stopped") && counts.retryable > 0 && (
        <LaunchPanel
          mode="retry"
          count={counts.retryable}
          campaign={c}
          defaultSmsTemplate={defaultSmsTemplate}
          busy={busy === "retry"}
          onLaunch={(cfg) => act("retry", cfg)}
        />
      )}

      {/* Leads */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="flex flex-wrap gap-2 p-3 border-b border-gray-100">
          {["All", ...OUTCOME_GROUPS.map((g) => g.label)].map((label) => (
            <button
              key={label}
              onClick={() => setFilter(label)}
              className={`rounded-full px-3 py-1 text-xs ${filter === label ? "bg-[#1e221f] text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Quality</th>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">SMS</th>
                <th className="px-3 py-2">Reply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.map((l) => (
                <LeadRow key={l.id} lead={l} open={open === l.id} onToggle={() => setOpen(open === l.id ? null : l.id)} />
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-gray-400">
                    No leads in this view.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 px-3 py-2">
      <div className={`text-xl font-semibold tabular-nums ${tone ?? "text-[#12100e]"}`}>{value}</div>
      <div className="text-[11px] text-gray-500">{label}</div>
    </div>
  );
}

function LeadRow({ lead: l, open, onToggle }: { lead: Lead; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="hover:bg-[#fdf6ea] cursor-pointer align-top" onClick={onToggle}>
        <td className="px-3 py-2 text-gray-400">{l.position}</td>
        <td className="px-3 py-2">
          <div className="font-medium">{l.first_name || "—"}</div>
          <div className="text-xs text-gray-500">{l.email}</div>
        </td>
        <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{l.phone}</td>
        <td className="px-3 py-2">
          <LeadStatus status={l.status} />
          {l.call_attempt > 1 && <div className="text-[11px] text-gray-400 mt-0.5">attempt {l.call_attempt}</div>}
        </td>
        <td className="px-3 py-2 text-xs font-semibold">
          <span className={l.lead_quality === "GOOD" ? "text-green-700" : "text-red-600"}>{l.lead_quality}</span>
        </td>
        <td className="px-3 py-2 text-xs text-gray-600 max-w-sm">
          <div className="line-clamp-2">{l.status_detail || l.summary}</div>
        </td>
        <td className="px-3 py-2 text-xs whitespace-nowrap">{l.sms_status}</td>
        <td className="px-3 py-2 text-xs max-w-48">
          <div className="line-clamp-2 text-[#8a6a33]">{l.last_reply}</div>
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50">
          <td colSpan={8} className="px-6 py-4 text-sm space-y-3">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-600">
              {l.started_at && <span>Called {fmt(l.started_at)}</span>}
              {l.ended_reason && <span>Ended: {l.ended_reason}</span>}
              {Number(l.cost) > 0 && <span>Cost ${Number(l.cost).toFixed(3)}</span>}
              {l.voicemail_left_count > 0 && <span>Voicemails left: {l.voicemail_left_count}</span>}
              {l.corrected_email && <span className="text-[#8a6a33]">Corrected email: {l.corrected_email}</span>}
              {l.callback_when && <span className="text-[#8a6a33]">Callback: {l.callback_when}</span>}
              {l.call_id && (
                <a href={`/api/recording/${l.call_id}`} target="_blank" className="text-[#b08d4f] underline">
                  ▶ Recording
                </a>
              )}
            </div>
            {l.summary && (
              <div>
                <div className="text-xs font-semibold text-gray-500 uppercase mb-1">Summary</div>
                <p>{l.summary}</p>
              </div>
            )}
            {l.transcript && (
              <div>
                <div className="text-xs font-semibold text-gray-500 uppercase mb-1">Transcript</div>
                <pre className="whitespace-pre-wrap font-sans text-xs bg-white border border-gray-200 rounded-lg p-3 max-h-72 overflow-auto">
                  {l.transcript}
                </pre>
              </div>
            )}
            {l.sms_body && (
              <div>
                <div className="text-xs font-semibold text-gray-500 uppercase mb-1">SMS</div>
                <p className="text-xs">{l.sms_body}</p>
              </div>
            )}
            {l.last_reply && (
              <div>
                <div className="text-xs font-semibold text-gray-500 uppercase mb-1">
                  Latest reply {l.last_reply_at && `· ${fmt(l.last_reply_at)}`}
                </div>
                <p className="text-[#8a6a33]">{l.last_reply}</p>
              </div>
            )}
            {!l.summary && !l.transcript && !l.status_detail && <p className="text-gray-400 text-xs">No call data yet.</p>}
            {l.status_detail && <p className="text-xs text-red-600">{l.status_detail}</p>}
          </td>
        </tr>
      )}
    </>
  );
}
