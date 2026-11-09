"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import StatusBadge from "./status-badge";
import { callModeLabel } from "@/lib/options";
import { spokenDate } from "@/lib/time";

export type CampaignRow = {
  id: string;
  name: string;
  event_name: string;
  event_city: string;
  event_date: string; // yyyy-mm-dd
  gd_name: string;
  status: string;
  status_note: string;
  created_by: string;
  call_mode: string;
  total: number;
  spoke: number;
};

export default function CampaignTable({ rows }: { rows: CampaignRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectable = rows.filter((r) => r.status !== "running");
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)));
  }

  async function deleteSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} campaign${ids.length === 1 ? "" : "s"} and all their call results? This can't be undone.`))
      return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/campaigns/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not delete");
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-4 mb-3">
          <span className="label !inline">
            {selected.size} selected
          </span>
          <button onClick={deleteSelected} disabled={busy} className="btn btn-danger btn-sm">
            {busy ? "Deleting…" : `Delete ${selected.size}`}
          </button>
          <button onClick={() => setSelected(new Set())} className="chip">
            Clear
          </button>
          {error && <span className="text-[0.8rem] text-bad">{error}</span>}
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="deck-table w-full text-[0.85rem]">
          <thead>
            <tr>
              <th className="!pr-0 w-8">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  aria-label="Select all campaigns on this page"
                  disabled={selectable.length === 0}
                />
              </th>
              <th>Campaign</th>
              <th>Type</th>
              <th>Event</th>
              <th>GD</th>
              <th className="!text-right">Leads</th>
              <th className="!text-right">Spoke</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={selected.has(r.id) ? "bg-row-hover" : ""}>
                <td className="!pr-0">
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggle(r.id)}
                    disabled={r.status === "running"}
                    title={r.status === "running" ? "Stop the campaign before deleting it" : `Select ${r.name}`}
                    aria-label={`Select ${r.name}`}
                  />
                </td>
                <td>
                  <Link href={`/campaigns/${r.id}`} className="display text-[1.15rem] tracking-[0.02em] hover:text-gold">
                    {r.name}
                  </Link>
                  <div className="text-[0.72rem] text-gray">{r.created_by}</div>
                </td>
                <td className="whitespace-nowrap text-[0.78rem]">{callModeLabel(r.call_mode)}</td>
                <td>
                  <div>{r.event_name}</div>
                  <div className="text-[0.72rem] text-gray">
                    {r.event_city ? `${r.event_city} · ` : ""}{spokenDate(r.event_date)}
                  </div>
                </td>
                <td>{r.gd_name}</td>
                <td className="text-right tabular-nums">{r.total}</td>
                <td className="text-right tabular-nums">{r.spoke}</td>
                <td>
                  <StatusBadge status={r.status} />
                  {r.status === "running" && r.status_note && (
                    <div className="text-[0.72rem] text-gray mt-1.5">{r.status_note}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
