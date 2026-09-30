"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { STATUS_FILTERS } from "@/lib/options";

/**
 * Search box + status chips + "My campaigns" toggle. State lives in the URL
 * (?q=&status=&mine=1). Only admins get the toggle — everyone else is already
 * looking at nothing but their own campaigns.
 */
export default function CampaignFilters({ counts, admin }: { counts: Record<string, number>; admin: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  const status = params.get("status") ?? "all";
  const mine = params.get("mine") === "1";

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("page"); // any filter change goes back to page 1
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  // Debounced search
  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const t = setTimeout(() => update({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-60">
          <svg
            className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden
          >
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4 4" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              admin ? "Search campaign, event, city, GD or creator…" : "Search campaign, event or city…"
            }
            aria-label="Search campaigns"
            className="w-full rounded-full border border-hairline bg-card pl-10 pr-4 py-2.5 text-[0.9rem] focus:outline-none focus:border-ink"
          />
        </div>
        {admin && (
          <button
            type="button"
            aria-pressed={mine}
            onClick={() => update({ mine: mine ? null : "1" })}
            className={`chip !py-2.5 !px-5 ${mine ? "chip-active" : ""}`}
          >
            {mine ? "✓ " : ""}My campaigns
          </button>
        )}
        {pending && <span className="label">Loading…</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            onClick={() => update({ status: s === "all" ? null : s })}
            className={`chip ${status === s ? "chip-active" : ""}`}
          >
            {s} <span className="opacity-60 tabular-nums">{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
