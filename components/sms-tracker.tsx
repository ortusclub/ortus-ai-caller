"use client";

import { useState } from "react";
import type { SmsStats } from "@/lib/sms-stats";

// Monochrome like the Outreach deck: ink bars, gold marks "today" (the active item).
// Meter fill turns warn/red near the cap; status always carries an icon + label.
const STATUS = {
  ok: { color: "var(--green)", icon: "●", label: "OK" },
  warn: { color: "var(--warn)", icon: "▲", label: "Getting close" },
  crit: { color: "var(--red)", icon: "■", label: "Near limit" },
};

function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    short: dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    long: dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
  };
}

export default function SmsTracker({ stats }: { stats: SmsStats }) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const { sent, failed } = stats.today;
  const pct = Math.min(100, Math.round((sent / stats.limit) * 100));
  const remaining = Math.max(0, stats.limit - sent);
  const status = pct >= 90 ? STATUS.crit : pct >= 80 ? STATUS.warn : STATUS.ok;
  const meterFill = pct >= 80 ? status.color : "var(--ink)";
  const max = Math.max(1, ...stats.days.map((d) => d.sent));
  const hovered = hover !== null ? stats.days[hover] : null;

  return (
    <section className="card px-[26px] py-[22px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
        <div className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Daily SMS limit</div>
        <span className="label" style={{ letterSpacing: "0.14em" }}>
          {stats.from} · app + sheet · resets midnight Rome
        </span>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-10">
        {/* Today */}
        <div>
          <div className="label">Sent today</div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="display text-[4rem]">{sent}</span>
            <span className="text-[0.85rem] text-gray">/ {stats.limit}</span>
          </div>

          <div
            className="mt-4 h-[6px] rounded-full overflow-hidden bg-hairline-soft"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={stats.limit}
            aria-valuenow={sent}
            aria-label="SMS sent today against the daily limit"
          >
            <div className="h-full rounded-full" style={{ width: `${Math.max(pct, sent ? 1 : 0)}%`, background: meterFill }} />
          </div>

          <dl className="mt-5 grid grid-cols-3 border-t border-hairline">
            {[
              ["Remaining", String(remaining)],
              ["Used", `${pct}%`],
            ].map(([k, v], i) => (
              <div key={k} className={`pt-3 pr-3 border-r border-hairline ${i > 0 ? "pl-4" : ""}`}>
                <dt className="label">{k}</dt>
                <dd className="display text-[1.5rem] mt-1">{v}</dd>
              </div>
            ))}
            <div className="pt-3 pl-4">
              <dt className="label">Status</dt>
              <dd className="mt-2 flex items-center gap-1.5 text-[0.8rem] font-medium">
                <span style={{ color: status.color }} aria-hidden>
                  {status.icon}
                </span>
                {status.label}
              </dd>
            </div>
          </dl>
          {failed > 0 && (
            <p className="mt-4 text-[0.75rem] text-gray">
              {failed} of today&apos;s texts failed to deliver (blocked countries or invalid numbers).
            </p>
          )}
        </div>

        {/* Last 7 days */}
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <div className="label">Last 7 days</div>
            <button onClick={() => setShowTable(!showTable)} className="chip !py-1 !px-3">
              {showTable ? "Chart" : "Table"}
            </button>
          </div>

          {showTable ? (
            <table className="deck-table w-full text-[0.85rem]">
              <thead>
                <tr>
                  <th className="!px-0">Date</th>
                  <th className="!text-right">Sent</th>
                  <th className="!text-right !pr-0">Failed</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {stats.days.map((d) => (
                  <tr key={d.date}>
                    <td className="!px-0 !py-1.5">{dayLabel(d.date).long}</td>
                    <td className="!py-1.5 text-right">{d.sent}</td>
                    <td className="!py-1.5 !pr-0 text-right text-gray">{d.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div>
              <div className="h-6 text-[0.75rem]">
                {hovered ? (
                  <span>
                    <b>{dayLabel(hovered.date).long}</b> · {hovered.sent} sent
                    {hovered.failed ? ` · ${hovered.failed} failed` : ""}
                  </span>
                ) : (
                  <span className="text-gray">Hover a day for details · busiest {max}</span>
                )}
              </div>
              <div className="relative h-32 border-b border-hairline">
                <div className="absolute inset-x-0 top-0 border-t border-dashed border-hairline-soft" />
                <div className="absolute inset-0 flex items-end gap-[2px]">
                  {stats.days.map((d, i) => {
                    const isToday = i === stats.days.length - 1;
                    return (
                      <div
                        key={d.date}
                        className="flex-1 h-full flex items-end justify-center cursor-default"
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(null)}
                        aria-label={`${dayLabel(d.date).long}: ${d.sent} sent`}
                      >
                        <div
                          className="w-full max-w-9 rounded-t transition-opacity"
                          style={{
                            height: d.sent ? `${Math.max(2, (d.sent / max) * 100)}%` : "0",
                            background: isToday ? "var(--gold)" : "var(--ink)",
                            opacity: hover === null || hover === i ? 1 : 0.4,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-[2px] mt-1.5">
                {stats.days.map((d, i) => (
                  <div
                    key={d.date}
                    className={`flex-1 text-center text-[0.58rem] uppercase tracking-[0.14em] ${
                      i === stats.days.length - 1 ? "font-semibold text-ink" : "text-gray"
                    }`}
                  >
                    {i === stats.days.length - 1 ? "Today" : dayLabel(d.date).short}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
