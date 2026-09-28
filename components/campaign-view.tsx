"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StatusBadge, { LeadStatus } from "./status-badge";
import LaunchPanel from "./launch-panel";
import CsvUpload, { type UploadLead } from "./csv-upload";
import CampaignFields, { campaignToValues, isComplete, type CampaignValues } from "./campaign-fields";
import type { Campaign, Lead } from "@/lib/db";
import { spokenDate, spokenTime } from "@/lib/time";

type Data = { campaign: Campaign; leads: Lead[]; budget: { spend: number | null; limit: number } };

const OUTCOME_GROUPS: { label: string; match: (s: string) => boolean; tone: string }[] = [
  { label: "Spoke to Human", match: (s) => s === "Spoke to Human", tone: "var(--green)" },
  { label: "Voicemail", match: (s) => s === "Voicemail", tone: "var(--blue)" },
  { label: "No Answer", match: (s) => s === "No Answer", tone: "var(--warn)" },
  { label: "Calling", match: (s) => s === "Calling...", tone: "var(--gold)" },
  { label: "Queued", match: (s) => s === "Queued" || s === "Pending", tone: "var(--gray)" },
  {
    label: "Other",
    match: (s) => !["Spoke to Human", "Voicemail", "No Answer", "Calling...", "Queued", "Pending"].includes(s),
    tone: "var(--ink)",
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
  const [replacing, setReplacing] = useState(false);
  const [newLeads, setNewLeads] = useState<UploadLead[]>([]);
  const [replaceBusy, setReplaceBusy] = useState(false);
  const [replaceError, setReplaceError] = useState("");
  const [editing, setEditing] = useState<CampaignValues | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");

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

  async function replaceLeads() {
    if (!newLeads.length) return;
    if (!confirm(`Replace this campaign's ${data?.leads.length ?? 0} leads with ${newLeads.length} from the new CSV?`)) return;
    setReplaceBusy(true);
    setReplaceError("");
    try {
      const res = await fetch(`/api/campaigns/${id}/leads`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leads: newLeads }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not replace the leads");
      setReplacing(false);
      setNewLeads([]);
      await load();
    } catch (e) {
      setReplaceError(e instanceof Error ? e.message : String(e));
    } finally {
      setReplaceBusy(false);
    }
  }

  async function saveDetails() {
    if (!editing || !isComplete(editing)) return;
    setEditBusy(true);
    setEditError("");
    try {
      const res = await fetch(`/api/campaigns/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not save the changes");
      setEditing(null);
      await load();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : String(e));
    } finally {
      setEditBusy(false);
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

  if (loadError) return <p className="mt-6 text-bad">{loadError}</p>;
  if (!data) return <p className="mt-6 label">Loading…</p>;
  const { campaign: c, leads, budget } = data;
  const visible =
    filter === "All"
      ? leads
      : filter === "Replied"
        ? leads.filter((l) => Boolean(l.last_reply))
        : leads.filter((l) => OUTCOME_GROUPS.find((g) => g.label === filter)!.match(l.status));

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="border-b border-hairline pb-[18px]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <div className="label">Campaign</div>
            <div className="flex flex-wrap items-center gap-4 mt-1">
              <h1 className="display text-[2.6rem] md:text-[3.4rem] break-all">{c.name}</h1>
              <StatusBadge status={c.status} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.status === "running" && (
              <button onClick={() => act("pause")} disabled={!!busy} className="btn btn-secondary btn-sm">
                Pause
              </button>
            )}
            {c.status === "paused" && (
              <button onClick={() => act("resume")} disabled={!!busy} className="btn btn-primary btn-sm">
                Resume
              </button>
            )}
            {(c.status === "running" || c.status === "paused") && (
              <button
                onClick={() => confirm("Stop this campaign? Queued calls will be cancelled.") && act("stop")}
                disabled={!!busy}
                className="btn btn-danger btn-sm"
              >
                Stop
              </button>
            )}
            {!editing && (
              <button onClick={() => setEditing(campaignToValues(c))} className="btn btn-secondary btn-sm">
                Edit details
              </button>
            )}
            {c.status === "draft" && !replacing && (
              <button onClick={() => setReplacing(true)} className="btn btn-secondary btn-sm">
                Replace CSV
              </button>
            )}
            <a href={`/api/campaigns/${id}/export`} className="btn btn-secondary btn-sm">
              Export CSV
            </a>
            {c.status !== "running" && (
              <button
                onClick={() => confirm("Delete this campaign and all its call results?") && act("delete")}
                disabled={!!busy}
                className="text-[0.6rem] uppercase tracking-[0.18em] text-gray hover:text-bad px-2"
              >
                Delete
              </button>
            )}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-3 text-[0.85rem]">
          <div>
            <dt className="label">Event</dt>
            <dd className="mt-1">
              {c.event_name} <span className="text-gray">· {c.event_format}</span>
            </dd>
          </div>
          <div>
            <dt className="label">When · Where</dt>
            <dd className="mt-1">
              {spokenDate(c.event_date)}
              {c.event_time && `, ${spokenTime(c.event_time)}`} <span className="text-gray">· {c.event_venue}, {c.event_city}</span>
            </dd>
          </div>
          <div>
            <dt className="label">GD</dt>
            <dd className="mt-1">
              {c.gd_name} <span className="text-gray">({c.gd_pronouns}) · {c.gd_email}</span>
            </dd>
          </div>
          <div>
            <dt className="label">Guests · Co-host</dt>
            <dd className="mt-1">
              {c.expected_guests || "—"} <span className="text-gray">· {c.client_name || "no co-host"}</span>
            </dd>
          </div>
          <div>
            <dt className="label">Audience · Created by</dt>
            <dd className="mt-1">
              {c.target_audience} <span className="text-gray">· {c.created_by}</span>
            </dd>
          </div>
        </dl>
        {c.status_note && (
          <p className="mt-4 text-[0.8rem] flex items-center gap-2">
            <span className="label !inline">Status</span> {c.status_note}
          </p>
        )}
      </header>
      {actionError && <p className="text-[0.85rem] text-bad">{actionError}</p>}

      {/* Stats strip */}
      <div className="card grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 overflow-hidden">
        <Stat label="Leads" value={leads.length} />
        {counts.groups.map((g) => (
          <Stat key={g.label} label={g.label === "Spoke to Human" ? "Spoke" : g.label} value={g.n} tone={g.n ? g.tone : undefined} />
        ))}
        <Stat label="SMS sent" value={counts.sms} />
        <Stat label="Replies" value={counts.replies} tone={counts.replies ? "var(--gold)" : undefined} />
      </div>
      {budget.spend !== null && (
        <p className="label !-mt-4" style={{ letterSpacing: "0.14em" }}>
          Vapi spend today (all campaigns, incl. the sheet): ${budget.spend.toFixed(2)} of ${budget.limit}
        </p>
      )}

      {/* Edit campaign details */}
      {editing && (
        <section className="card px-[26px] py-[22px]">
          <div className="flex flex-wrap items-baseline justify-between gap-3 mb-6">
            <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Edit details</h3>
            <span className="label" style={{ letterSpacing: "0.14em" }}>
              {c.status === "draft"
                ? "Nothing has been called yet"
                : "Calls already made keep what Alex was told at the time"}
            </span>
          </div>
          <CampaignFields values={editing} onChange={setEditing} />
          {editError && <p className="mt-4 text-[0.85rem] text-bad">{editError}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button onClick={saveDetails} disabled={!isComplete(editing) || editBusy} className="btn btn-primary">
              {editBusy ? "Saving…" : "Save changes"}
            </button>
            <button
              onClick={() => {
                setEditing(null);
                setEditError("");
              }}
              className="btn btn-secondary"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* Replace the lead list (draft only) */}
      {c.status === "draft" && replacing && (
        <section className="card px-[26px] py-[22px]">
          <div className="flex flex-wrap items-baseline justify-between gap-3 mb-5">
            <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Replace CSV</h3>
            <span className="label" style={{ letterSpacing: "0.14em" }}>
              Currently {leads.length} leads · only possible before calling starts
            </span>
          </div>
          <CsvUpload onChange={setNewLeads} />
          {replaceError && <p className="mt-3 text-[0.85rem] text-bad">{replaceError}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button onClick={replaceLeads} disabled={!newLeads.length || replaceBusy} className="btn btn-primary">
              {replaceBusy ? "Replacing…" : `Replace with ${newLeads.length || ""} leads`.replace("  ", " ")}
            </button>
            <button
              onClick={() => {
                setReplacing(false);
                setNewLeads([]);
                setReplaceError("");
              }}
              className="btn btn-secondary"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* Launch */}
      {c.status === "draft" && !replacing && (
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
      <section className="pt-6 border-t" style={{ borderColor: "rgba(247,190,104,0.35)" }}>
        <h2 className="display text-[2.4rem] mb-4">Leads</h2>
        <div className="flex flex-wrap gap-2 mb-4">
          {["All", "Replied", ...OUTCOME_GROUPS.map((g) => g.label)].map((label) => (
            <button key={label} onClick={() => setFilter(label)} className={`chip ${filter === label ? "chip-active" : ""}`}>
              {label}
              {label === "Replied" && counts.replies > 0 && (
                <span className="tabular-nums opacity-70">{counts.replies}</span>
              )}
            </button>
          ))}
        </div>
        <div className="card overflow-x-auto">
          <table className="deck-table w-full text-[0.85rem]">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Phone</th>
                <th>Status</th>
                <th>Quality</th>
                <th>Outcome</th>
                <th>SMS</th>
                <th>Reply</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => (
                <LeadRow key={l.id} lead={l} open={open === l.id} onToggle={() => setOpen(open === l.id ? null : l.id)} />
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="!py-10 text-center text-gray">
                    No leads in this view.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="px-4 py-3 border-r border-b lg:border-b-0 border-hairline-soft last:border-r-0">
      <div className="text-[0.52rem] uppercase tracking-[0.18em] text-gray whitespace-nowrap truncate">{label}</div>
      <div className="display text-[1.6rem] mt-1" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label mb-1.5">{title}</div>
      {children}
    </div>
  );
}

function LeadRow({ lead: l, open, onToggle }: { lead: Lead; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={`cursor-pointer ${open ? "bg-row-hover" : ""}`} onClick={onToggle}>
        <td className="text-gray tabular-nums">{l.position}</td>
        <td>
          <div className="display text-[1.1rem] tracking-[0.02em]">{l.first_name || "—"}</div>
          <div className="text-[0.72rem] text-gray">{l.email}</div>
        </td>
        <td className="whitespace-nowrap tabular-nums text-[0.8rem]">{l.phone}</td>
        <td>
          <LeadStatus status={l.status} />
          {l.call_attempt > 1 && <div className="label mt-1.5">Attempt {l.call_attempt}</div>}
        </td>
        <td>
          {l.lead_quality && (
            <span className="tag" style={{ color: l.lead_quality === "GOOD" ? "var(--green)" : "var(--red)" }}>
              {l.lead_quality}
            </span>
          )}
        </td>
        <td className="text-[0.78rem] text-gray max-w-sm">
          <div className="line-clamp-2">{l.status_detail || l.summary}</div>
        </td>
        <td className="text-[0.75rem] whitespace-nowrap">{l.sms_status}</td>
        <td className="text-[0.78rem] max-w-48">
          <div className="line-clamp-2">{l.last_reply}</div>
        </td>
      </tr>
      {open && (
        <tr className="bg-bg-soft hover:!bg-bg-soft">
          <td colSpan={8} className="!px-6 !py-5 space-y-4 text-[0.85rem]">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[0.6rem] uppercase tracking-[0.16em] text-gray">
              {l.started_at && <span>Called {fmt(l.started_at)}</span>}
              {l.ended_reason && <span>Ended: {l.ended_reason}</span>}
              {Number(l.cost) > 0 && <span>Cost ${Number(l.cost).toFixed(3)}</span>}
              {l.voicemail_left_count > 0 && <span>Voicemails left: {l.voicemail_left_count}</span>}
              {l.corrected_email && <span className="text-ink">Corrected email: {l.corrected_email}</span>}
              {l.callback_when && <span className="text-ink">Callback: {l.callback_when}</span>}
              {l.call_id && l.ended_at && (
                <a href={`/api/recording/${l.call_id}`} target="_blank" className="btn btn-secondary btn-sm">
                  ▶ Recording
                </a>
              )}
            </div>
            {l.summary && (
              <Section title="Summary">
                <p>{l.summary}</p>
              </Section>
            )}
            {l.transcript && (
              <Section title="Transcript">
                <pre className="whitespace-pre-wrap font-sans text-[0.78rem] leading-[1.7] border border-hairline p-4 max-h-72 overflow-auto">
                  {l.transcript}
                </pre>
              </Section>
            )}
            {l.sms_body && (
              <Section title="SMS">
                <p className="text-[0.8rem]">{l.sms_body}</p>
              </Section>
            )}
            {l.last_reply && (
              <Section title={`Latest reply${l.last_reply_at ? ` · ${fmt(l.last_reply_at)}` : ""}`}>
                <p>{l.last_reply}</p>
              </Section>
            )}
            {!l.summary && !l.transcript && !l.status_detail && <p className="label">No call data yet</p>}
            {l.status_detail && <p className="text-[0.8rem] text-bad">{l.status_detail}</p>}
          </td>
        </tr>
      )}
    </>
  );
}
