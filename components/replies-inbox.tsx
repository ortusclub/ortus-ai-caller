"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Conversation from "./conversation";
import type { ReplyState, ReplyThread } from "@/lib/replies";

const REPLY_TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "needs", label: "Needs reply" },
  { key: "replied", label: "Replied" },
  { key: "closed", label: "Closed" },
];

const STATE_LABEL: Record<ReplyState, string> = { needs: "Needs reply", replied: "Replied", closed: "Done" };

/** Tab counts: "All" is every conversation in this campaign. */
function count(data: Data | null, tab: Tab): number {
  if (!data) return 0;
  return tab === "all" ? data.threads.length : (data.counts[tab] ?? 0);
}

type Tab = ReplyState | "all";

type Data = { threads: ReplyThread[]; counts: Record<ReplyState, number> };

function ago(ts: string) {
  const mins = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days}d ago` : new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Every lead who has texted back, with the thread open beside the list. */
export default function RepliesInbox({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  // "All" by default: a conversation you answer changes state, and people expect it to
  // stay where they were reading it rather than jump to another tab.
  const [tab, setTab] = useState<Tab>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/replies?campaign=${campaignId}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not load replies");
      setData(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [campaignId]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  // New replies only arrive when the cron polls Twilio, so a slow refresh is plenty.
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const matching = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.threads ?? [])
      .filter((t) => tab === "all" || t.state === tab)
      .filter(
        (t) =>
          !needle ||
          [t.first_name, t.phone, t.email, t.last_body].some((v) => v.toLowerCase().includes(needle)),
      );
  }, [data, tab, q]);

  // The conversation you're reading is found among ALL threads, not just the ones in this
  // tab: answering one moves it from "needs reply" to "replied", and it would otherwise
  // vanish mid-conversation and hand the panel to someone else's thread.
  const open = (data?.threads ?? []).find((t) => t.lead_id === openId) ?? matching[0] ?? null;
  const shown = open && !matching.some((t) => t.lead_id === open.lead_id) ? [open, ...matching] : matching;

  async function setClosed(leadId: string, closed: boolean) {
    setBusy(true);
    try {
      await fetch(`/api/leads/${leadId}/messages`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closed }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-[0.85rem] text-bad">{error}</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {REPLY_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key);
              setOpenId(null); // follow the tab rather than keeping a thread from the old one
            }}
            className={`chip ${tab === t.key ? "chip-active" : ""}`}
          >
            {t.label}
            {count(data, t.key) > 0 && <span className="tabular-nums opacity-70">{count(data, t.key)}</span>}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, number, message…"
          className="field ml-auto w-full sm:w-72 !py-1"
          aria-label="Search conversations"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] items-start">
        <div className="card overflow-hidden">
          {data === null && <p className="px-5 py-6 text-[0.85rem] text-gray">Loading…</p>}
          {data !== null && shown.length === 0 && (
            <p className="px-5 py-8 text-[0.85rem] text-gray">
              {q ? "Nothing matches that search." : tab === "needs" ? "Nothing waiting on a reply." : "Nothing here yet."}
            </p>
          )}
          <ul className="divide-y divide-hairline-soft max-h-[70vh] overflow-auto">
            {shown.map((t) => {
              const active = open?.lead_id === t.lead_id;
              return (
                <li key={t.lead_id}>
                  <button
                    onClick={() => setOpenId(t.lead_id)}
                    className={`w-full text-left px-5 py-3.5 transition ${active ? "bg-row-hover" : "hover:bg-hairline-soft"}`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="display text-[1.1rem] tracking-[0.02em] truncate">
                        {t.first_name || t.phone}
                      </span>
                      <span className="text-[0.6rem] uppercase tracking-[0.14em] text-gray whitespace-nowrap">
                        {/* In All, say where each one stands — gold for the ones still waiting.
                            In a single tab, only the thread you're reading can differ. */}
                        {t.state !== tab && (
                          <span className={t.state === "needs" ? "text-gold" : undefined}>
                            {STATE_LABEL[t.state]} ·{" "}
                          </span>
                        )}
                        {ago(t.last_at)}
                      </span>
                    </div>
                    <div className="text-[0.8rem] text-gray line-clamp-2 mt-1">
                      {t.last_direction === "outbound" && <span className="text-gray-faint">You: </span>}
                      {t.last_body}
                    </div>
                    <div className="text-[0.62rem] uppercase tracking-[0.14em] text-gray-faint truncate mt-1.5">
                      {t.phone}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {open ? (
          <div className="card px-6 py-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="display text-[1.5rem] tracking-[0.02em]">{open.first_name || open.phone}</div>
                <div className="text-[0.78rem] text-gray truncate">
                  {open.email || "no email"} · {open.phone}
                </div>
              </div>
              <button
                onClick={() => setClosed(open.lead_id, open.state !== "closed")}
                disabled={busy}
                className="btn btn-secondary btn-sm"
              >
                {open.state === "closed" ? "Reopen" : "Mark done"}
              </button>
            </div>
            <Conversation key={open.lead_id} leadId={open.lead_id} phone={open.phone} onSent={load} />
          </div>
        ) : (
          <div className="card px-6 py-10 text-[0.85rem] text-gray">Pick a conversation to read it.</div>
        )}
      </div>
    </div>
  );
}
