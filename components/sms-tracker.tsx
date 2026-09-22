"use client";

import { useState } from "react";
import type { SmsStats } from "@/lib/sms-stats";

// Single-series viz: sequential blue (validated), same-ramp light track for the meter.
// Status colours are reserved for the meter fill + status label (always with icon + text).
const BAR = "#2a78d6";
const TRACK = "#cde2fb";
const STATUS = {
  ok: { color: "#0ca30c", icon: "●", label: "OK" },
  warn: { color: "#fab219", icon: "▲", label: "Getting close" },
  crit: { color: "#d03b3b", icon: "■", label: "Near limit" },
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
  const meterFill = pct >= 80 ? status.color : BAR;
  const max = Math.max(1, ...stats.days.map((d) => d.sent));
  const hovered = hover !== null ? stats.days[hover] : null;

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5 mb-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 className="font-semibold text-[#12100e]">📱 Daily SMS limit</h3>
        <span className="text-xs text-gray-500">
          {stats.from} · all texts from this number (app + sheet) · resets at midnight Rome time
        </span>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-8">
        {/* Today */}
        <div>
          <div className="text-xs text-gray-500 mb-1">Sent today</div>
          <div className="flex items-baseline gap-2">
            <span className="text-5xl font-semibold text-[#12100e] leading-none">{sent}</span>
            <span className="text-sm text-gray-500">/ {stats.limit}</span>
          </div>

          <div
            className="mt-4 h-2.5 rounded-full overflow-hidden"
            style={{ background: TRACK }}
            role="meter"
            aria-valuemin={0}
            aria-valuemax={stats.limit}
            aria-valuenow={sent}
            aria-label="SMS sent today against the daily limit"
          >
            <div className="h-full rounded-full" style={{ width: `${Math.max(pct, sent ? 1 : 0)}%`, background: meterFill }} />
          </div>

          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-gray-500">Remaining</dt>
              <dd className="font-medium text-[#12100e]">{remaining}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Used</dt>
              <dd className="font-medium text-[#12100e]">{pct}%</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Status</dt>
              <dd className="font-medium text-[#12100e] flex items-center gap-1.5">
                <span style={{ color: status.color }} aria-hidden>
                  {status.icon}
                </span>
                {status.label}
              </dd>
            </div>
          </dl>
          {failed > 0 && (
            <p className="mt-3 text-xs text-gray-500">
              {failed} of today&apos;s texts failed to deliver (blocked countries or invalid numbers).
            </p>
          )}
        </div>

        {/* Last 7 days */}
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <div className="text-xs text-gray-500">Last 7 days</div>
            <button onClick={() => setShowTable(!showTable)} className="text-xs text-[#b08d4f] underline">
              {showTable ? "Show chart" : "Show table"}
            </button>
          </div>

          {showTable ? (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="py-1 font-normal">Date</th>
                  <th className="py-1 font-normal text-right">Sent</th>
                  <th className="py-1 font-normal text-right">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 tabular-nums">
                {stats.days.map((d) => (
                  <tr key={d.date}>
                    <td className="py-1">{dayLabel(d.date).long}</td>
                    <td className="py-1 text-right">{d.sent}</td>
                    <td className="py-1 text-right text-gray-500">{d.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="relative">
              {/* tooltip */}
              <div className="h-6 text-xs text-gray-700">
                {hovered ? (
                  <span>
                    <b>{dayLabel(hovered.date).long}</b> · {hovered.sent} sent
                    {hovered.failed ? ` · ${hovered.failed} failed` : ""}
                  </span>
                ) : (
                  <span className="text-gray-400">Hover a day for details · busiest day {max}</span>
                )}
              </div>
              <div className="relative h-32 border-b border-gray-200">
                <div className="absolute inset-x-0 top-0 border-t border-dashed border-gray-100" />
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
                          className="w-full max-w-10 rounded-t transition-opacity"
                          style={{
                            height: d.sent ? `${Math.max(2, (d.sent / max) * 100)}%` : "0",
                            background: BAR,
                            opacity: hover === null || hover === i ? 1 : 0.45,
                            outline: isToday ? `2px solid ${TRACK}` : undefined,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-[2px] mt-1">
                {stats.days.map((d, i) => (
                  <div
                    key={d.date}
                    className={`flex-1 text-center text-[11px] ${i === stats.days.length - 1 ? "font-semibold text-[#12100e]" : "text-gray-500"}`}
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
