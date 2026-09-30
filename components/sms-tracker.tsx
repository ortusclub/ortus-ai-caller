"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { SmsStats } from "@/lib/sms-stats";
import type { SmsQueue } from "@/lib/sms-queue";

// Monochrome like the Outreach deck: ink bars, gold marks "today" (the active item).
// Meter fill turns warn/red near the cap; status always carries an icon + label.
const STATUS = {
  ok: { color: "var(--green)", icon: "●", label: "OK" },
  warn: { color: "var(--warn)", icon: "▲", label: "Getting close" },
  atAppLimit: { color: "var(--warn)", icon: "■", label: "App paused" },
  over: { color: "var(--red)", icon: "■", label: "Over Twilio's limit" },
};

/** "3:40 PM · in 2h 10m" */
function whenLabel(iso: string): string {
  const at = new Date(iso);
  const mins = Math.max(0, Math.round((at.getTime() - Date.now()) / 60000));
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (mins < 1) return `${time} · any moment now`;
  const h = Math.floor(mins / 60);
  return `${time} · in ${h ? `${h}h ` : ""}${mins % 60}m`;
}

/** "2h 10m ago" */
function whenSince(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  const h = Math.floor(mins / 60);
  return `${h ? `${h}h ` : ""}${mins % 60}m ago`;
}

function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    short: dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    long: dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
  };
}

export default function SmsTracker({
  initial,
  initialQueue,
}: {
  initial: SmsStats | null;
  initialQueue: SmsQueue;
}) {
  const [stats, setStats] = useState<SmsStats | null>(initial);
  const [queue, setQueue] = useState<SmsQueue>(initialQueue);
  const [showQueue, setShowQueue] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  // Fetch (or refresh) after paint — a cold rebuild takes several seconds at Twilio.
  useEffect(() => {
    let alive = true;
    fetch("/api/sms-stats")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.stats) setStats(j.stats);
        if (j.queue) setQueue(j.queue);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!stats) {
    return (
      <section className="card px-[26px] py-[22px]">
        <div className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Twilio SMS limit</div>
        <p className="label mt-3">Loading…</p>
      </section>
    );
  }

  const used = stats.window.total;
  const ours = stats.window.ours;
  const others = used - ours;
  const pct = Math.min(100, Math.round((used / stats.accountLimit) * 100));
  const headroom = Math.max(0, stats.appLimit - used);
  const status =
    used >= stats.accountLimit
      ? STATUS.over // Twilio is already rejecting messages
      : used >= stats.appLimit
        ? STATUS.atAppLimit // this app stopped early, Twilio would still accept
        : pct >= 80
          ? STATUS.warn
          : STATUS.ok;
  const over = used >= stats.appLimit;
  const barOurs = over ? status.color : "var(--ink)";
  const barOthers = over ? "color-mix(in srgb, var(--red) 45%, transparent)" : "var(--gray-faint)";
  const max = Math.max(1, ...stats.days.map((d) => d.total));
  const hovered = hover !== null ? stats.days[hover] : null;
  const otherNumbers = Object.entries(stats.window.byNumber)
    .filter(([n]) => n !== stats.from)
    .sort((a, b) => b[1] - a[1]);

  return (
    <section className="card px-[26px] py-[22px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
        <div className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Twilio SMS limit</div>
        <span className="label" style={{ letterSpacing: "0.14em" }}>
          Whole account · rolling {stats.windowHours}h · app stops at {stats.appLimit}
        </span>
      </div>

      <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-10">
        {/* Rolling window */}
        <div>
          <div className="label">Sent in the last {stats.windowHours}h · all numbers</div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2 mt-2">
            <span className="display text-[4rem]" style={over ? { color: status.color } : undefined}>
              {used}
            </span>
            <span className="text-[0.85rem] text-gray">/ {stats.accountLimit}</span>
            <span className="tag ml-auto" style={{ color: status.color }}>
              {status.label}
            </span>
          </div>

          {/* Stacked meter: this app, then everything else, with a tick at the app's own stop point */}
          <div
            className="mt-4 h-[8px] rounded-full overflow-hidden bg-hairline-soft relative flex"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={stats.accountLimit}
            aria-valuenow={used}
            aria-label="Messages Twilio accepted account-wide in the rolling window"
          >
            <div style={{ width: `${Math.min(100, (ours / stats.accountLimit) * 100)}%`, background: barOurs }} />
            <div style={{ width: `${Math.min(100 - (ours / stats.accountLimit) * 100, (others / stats.accountLimit) * 100)}%`, background: barOthers }} />
            <span
              className="absolute top-[-2px] bottom-[-2px] w-[2px] bg-gold"
              style={{ left: `${(stats.appLimit / stats.accountLimit) * 100}%` }}
              title={`This app stops sending at ${stats.appLimit}`}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.75rem]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: barOurs }} aria-hidden />
              This app <b className="tabular-nums">{ours}</b>
            </span>
            <span className="inline-flex items-center gap-2 text-gray">
              <span className="h-2 w-2 rounded-full" style={{ background: barOthers }} aria-hidden />
              Other numbers <b className="tabular-nums">{others}</b>
            </span>
            <span className="inline-flex items-center gap-2 text-gray">
              <span className="h-[2px] w-3 bg-gold" aria-hidden />
              App stops at <b className="tabular-nums">{stats.appLimit}</b>
            </span>
          </div>

          {/* What happens next */}
          <div className="mt-5 rounded-[10px] border border-hairline bg-bg-soft px-4 py-3">
            <div className="label" style={{ letterSpacing: "0.16em" }}>
              {headroom > 0 ? "Capacity" : "Sending paused"}
            </div>
            <p className="mt-1.5 text-[0.85rem]">
              {headroom > 0 ? (
                <>
                  <b className="tabular-nums">{headroom}</b> texts left before this app pauses.
                </>
              ) : stats.underLimitAt ? (
                <>
                  Resumes <b>{whenLabel(stats.underLimitAt)}</b> — queued texts go out on their own.
                </>
              ) : (
                <>Queued texts go out as soon as the window frees up.</>
              )}
            </p>
            {stats.rejectedInWindow > 0 && (
              <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--warn)" }}>
                Twilio rejected {stats.rejectedInWindow} message{stats.rejectedInWindow === 1 ? "" : "s"} in this window.
              </p>
            )}
            <p className="mt-1 text-[0.72rem] text-gray">
              Nothing resets at a set time: each text frees its slot {stats.windowHours}h after it was sent
              {stats.nextSlotAt && headroom > 0 ? `, the next one at ${whenLabel(stats.nextSlotAt)}` : ""}.
            </p>

            <div className="mt-3">
              <button
                onClick={() => setShowQueue(!showQueue)}
                disabled={queue.count === 0}
                className={`chip ${queue.count === 0 ? "opacity-60 cursor-default" : ""}`}
              >
                {queue.count === 0 ? "Queue · nothing waiting" : `${showQueue ? "Hide" : "Show"} queue · ${queue.count} waiting`}
              </button>
              {showQueue && queue.count > 0 && (
                <ul className="mt-3 space-y-1.5 max-h-48 overflow-auto">
                  {queue.items.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-baseline gap-x-2 text-[0.78rem]">
                      <Link href={`/campaigns/${q.campaign_id}`} className="hover:text-gold">
                        <b>{q.first_name || q.phone}</b>
                      </Link>
                      <span className="text-gray">{q.phone}</span>
                      <span className="text-gray-faint">· {q.campaign_name}</span>
                      <span className="text-gray-faint ml-auto">waiting since {whenSince(q.waiting_since)}</span>
                    </li>
                  ))}
                  {queue.count > queue.items.length && (
                    <li className="label">+{queue.count - queue.items.length} more</li>
                  )}
                </ul>
              )}
            </div>
          </div>

        </div>

        {/* Last 7 days */}
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <div className="label">Last 7 days · whole account</div>
            <button onClick={() => setShowTable(!showTable)} className="chip !py-1 !px-3">
              {showTable ? "Chart" : "Table"}
            </button>
          </div>

          {showTable ? (
            <table className="deck-table w-full text-[0.85rem]">
              <thead>
                <tr>
                  <th className="!px-0">Date</th>
                  <th className="!text-right">All numbers</th>
                  <th className="!text-right">This app</th>
                  <th className="!text-right !pr-0">Failed</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {stats.days.map((d) => (
                  <tr key={d.date}>
                    <td className="!px-0 !py-1.5">{dayLabel(d.date).long}</td>
                    <td className="!py-1.5 text-right">{d.total}</td>
                    <td className="!py-1.5 text-right">{d.ours}</td>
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
                    <b>{dayLabel(hovered.date).long}</b> · {hovered.total} sent ({hovered.ours} this app)
                    {hovered.failed ? ` · ${hovered.failed} failed` : ""}
                  </span>
                ) : (
                  <span className="text-gray">Hover a day for details</span>
                )}
              </div>
              <div className="relative h-44 border-b border-hairline">
                <div className="absolute inset-x-0 top-0 border-t border-dashed border-hairline-soft" />
                <span className="absolute -top-4 right-0 text-[0.6rem] tabular-nums text-gray-faint">{max}</span>
                <div className="absolute inset-0 flex items-end gap-[2px]">
                  {stats.days.map((d, i) => {
                    const isToday = i === stats.days.length - 1;
                    return (
                      <div
                        key={d.date}
                        className="flex-1 h-full flex items-end justify-center cursor-default"
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(null)}
                        aria-label={`${dayLabel(d.date).long}: ${d.total} sent, ${d.ours} from this app`}
                      >
                        <div
                          className="w-full max-w-9 rounded-t transition-opacity"
                          style={{
                            height: d.total ? `${Math.max(2, (d.total / max) * 100)}%` : "0",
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

      <div className="mt-6 pt-4 border-t border-hairline flex flex-wrap items-center gap-2">
          <span className="label !inline mr-1">Senders on this account</span>
          <span className="tag" style={{ color: barOurs }} title="The number this app sends from">
            {stats.from} · {ours} · this app
          </span>
          {otherNumbers.slice(0, 3).map(([n, c]) => (
            <span key={n} className="tag text-gray">
              {n} · {c}
            </span>
          ))}
          {otherNumbers.length > 3 && (
            <span className="tag text-gray" title={otherNumbers.map(([n, c]) => `${n} (${c})`).join(", ")}>
              +{otherNumbers.length - 3} more
            </span>
          )}
          {otherNumbers.length === 0 && <span className="text-[0.75rem] text-gray">No other numbers sending.</span>}
      </div>
    </section>
  );
}
