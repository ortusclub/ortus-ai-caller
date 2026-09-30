"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReplyCampaign } from "@/lib/replies";
import { spokenDate } from "@/lib/time";

/** The campaigns that have replies. Each one opens its own inbox. */
export default function ReplyCampaigns({ me, admin }: { me: string; admin: boolean }) {
  const [campaigns, setCampaigns] = useState<ReplyCampaign[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/replies", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not load replies");
      setCampaigns(j.campaigns ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (campaigns ?? [])
      .filter((c) => !mine || c.gd_email.toLowerCase() === me.toLowerCase() || c.created_by.toLowerCase() === me.toLowerCase())
      .filter((c) => !needle || [c.name, c.event_name, c.gd_name].some((v) => v.toLowerCase().includes(needle)));
  }, [campaigns, q, mine, me]);

  if (error) return <p className="text-[0.85rem] text-bad">{error}</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {/* Everyone else is already looking at nothing but their own campaigns. */}
        {admin && (
          <>
            <button onClick={() => setMine(false)} className={`chip ${mine ? "" : "chip-active"}`}>
              All campaigns
            </button>
            <button onClick={() => setMine(true)} className={`chip ${mine ? "chip-active" : ""}`}>
              Mine
            </button>
          </>
        )}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={admin ? "Search campaign, event, GD…" : "Search campaign or event…"}
          className="field ml-auto w-full sm:w-72 !py-1"
          aria-label="Search campaigns"
        />
      </div>

      {campaigns === null && <p className="text-[0.85rem] text-gray">Loading…</p>}
      {campaigns !== null && shown.length === 0 && (
        <div className="card px-6 py-10 text-[0.85rem] text-gray">
          {mine ? "None of your campaigns have replies yet." : q ? "Nothing matches that search." : "No replies yet."}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((c) => (
          <Link
            key={c.id}
            href={`/replies/${c.id}`}
            className="card px-5 py-4 block transition hover:bg-card-hover"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="display text-[1.25rem] tracking-[0.02em] truncate">{c.name}</div>
                <div className="text-[0.75rem] text-gray truncate mt-0.5">
                  {c.event_name}
                  {c.event_date && ` · ${spokenDate(c.event_date)}`}
                </div>
              </div>
              {c.needs > 0 && (
                <span
                  className="rounded-full px-2.5 py-1 text-[0.65rem] tabular-nums font-semibold whitespace-nowrap"
                  style={{ background: "var(--gold)", color: "#0a0a0a" }}
                >
                  {c.needs} waiting
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 text-[0.62rem] uppercase tracking-[0.14em] text-gray">
              <span>{c.gd_name || c.gd_email}</span>
              <span className="ml-auto tabular-nums">
                {c.replied} replied · {c.closed} done
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
