"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { STATUS_FILTERS } from "@/lib/options";

/** Search box + status chips + "My campaigns" toggle. State lives in the URL (?q=&status=&mine=1). */
export default function CampaignFilters({ counts }: { counts: Record<string, number> }) {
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
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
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
            placeholder="Search campaign, event, city, GD or creator…"
            aria-label="Search campaigns"
            className="w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#f7be68]"
          />
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none rounded-lg border border-gray-300 bg-white px-3 py-2 hover:bg-gray-50">
          <input type="checkbox" checked={mine} onChange={(e) => update({ mine: e.target.checked ? "1" : null })} />
          My campaigns
        </label>
        {pending && <span className="text-xs text-gray-400">Loading…</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            onClick={() => update({ status: s === "all" ? null : s })}
            className={`rounded-full px-3 py-1 text-xs capitalize ${
              status === s ? "bg-[#1e221f] text-white" : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-100"
            }`}
          >
            {s} <span className={status === s ? "text-gray-300" : "text-gray-400"}>{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
