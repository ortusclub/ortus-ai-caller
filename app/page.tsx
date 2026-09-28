import Link from "next/link";
import Shell from "@/components/shell";
import StatusBadge from "@/components/status-badge";
import SmsTracker from "@/components/sms-tracker";
import { smsStats, type SmsStats } from "@/lib/sms-stats";
import { currentUserEmail } from "@/lib/auth";
import { sql } from "@/lib/db";
import { spokenDate } from "@/lib/time";
import CampaignFilters from "@/components/campaign-filters";
import { STATUS_FILTERS } from "@/lib/options";

type Row = {
  id: string;
  name: string;
  event_name: string;
  event_city: string;
  event_date: Date;
  gd_name: string;
  status: string;
  status_note: string;
  created_by: string;
  total: number;
  spoke: number;
  pending: number;
};

const PAGE_SIZE = 25;

type Filters = { q: string; status: string; mine: boolean; page: number };

function readFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const status = one(sp.status);
  return {
    q: one(sp.q).trim().slice(0, 100),
    status: (STATUS_FILTERS as readonly string[]).includes(status) && status !== "all" ? status : "",
    mine: one(sp.mine) === "1",
    page: Math.max(1, Math.floor(Number(one(sp.page)) || 1)),
  };
}

function pageHref(f: Filters, page: number) {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q);
  if (f.status) qs.set("status", f.status);
  if (f.mine) qs.set("mine", "1");
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return s ? `/?${s}` : "/";
}

async function CampaignList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await currentUserEmail();
  if (!me) return null;
  const f = readFilters(await searchParams);
  const pattern = `%${f.q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
  const mine = f.mine ? me : "";

  // "Mine" = campaigns you created, or where you're the GD.
  const [counts, rows] = await Promise.all([
    sql`
      select c.status, count(*)::int as n from campaigns c
      where (${f.q} = '' or c.name ilike ${pattern} or c.event_name ilike ${pattern} or c.event_city ilike ${pattern}
             or c.gd_name ilike ${pattern} or c.created_by ilike ${pattern})
        and (${mine} = '' or c.created_by = ${mine} or c.gd_email = ${mine})
      group by c.status`,
    sql`
      select c.id, c.name, c.event_name, c.event_city, c.event_date, c.gd_name, c.status, c.status_note, c.created_by,
             count(l.*)::int as total,
             count(*) filter (where l.status = 'Spoke to Human')::int as spoke,
             count(*) filter (where l.status in ('Queued','Pending','Calling...'))::int as pending
      from campaigns c left join leads l on l.campaign_id = c.id
      where (${f.q} = '' or c.name ilike ${pattern} or c.event_name ilike ${pattern} or c.event_city ilike ${pattern}
             or c.gd_name ilike ${pattern} or c.created_by ilike ${pattern})
        and (${mine} = '' or c.created_by = ${mine} or c.gd_email = ${mine})
        and (${f.status} = '' or c.status = ${f.status})
      group by c.id order by c.created_at desc
      limit ${PAGE_SIZE} offset ${(f.page - 1) * PAGE_SIZE}`,
  ]);
  const statusCounts: Record<string, number> = { all: 0 };
  for (const r of counts as { status: string; n: number }[]) {
    statusCounts[r.status] = r.n;
    statusCounts.all += r.n;
  }
  const matching = f.status ? (statusCounts[f.status] ?? 0) : statusCounts.all;
  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const filtered = Boolean(f.q || f.status || f.mine);
  const list = rows as Row[];

  let stats: SmsStats | null = null;
  try {
    stats = await smsStats();
  } catch (e) {
    console.error("smsStats", e);
  }

  const running = statusCounts.running ?? 0;
  const statCell = (k: string, v: number | string, tone?: string) => (
    <div className="px-5 first:pl-0 border-l first:border-l-0 border-hairline">
      <div className="text-[0.56rem] uppercase tracking-[0.22em] text-gray">{k}</div>
      <div className="display text-[1.5rem] mt-1" style={tone ? { color: tone } : undefined}>
        {v}
      </div>
    </div>
  );

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-hairline pb-[18px] mb-[22px]">
        <div>
          <div className="label">Ortus AI Caller</div>
          <h1 className="display text-[3.2rem] md:text-[4.2rem] mt-1">Campaigns</h1>
        </div>
        <div className="flex items-end gap-6">
          <div className="flex">
            {statCell("Campaigns", statusCounts.all)}
            {statCell("Running", running, running ? "var(--green)" : undefined)}
            {stats && statCell("SMS 24h", `${stats.window.total}/${stats.accountLimit}`)}
          </div>
          <Link href="/campaigns/new" className="btn btn-primary">
            + New campaign
          </Link>
        </div>
      </header>

      {stats && <SmsTracker stats={stats} />}

      <div className="flex items-center gap-4 mt-12 mb-5 pt-6 border-t" style={{ borderColor: "rgba(247,190,104,0.35)" }}>
        <h2 className="display text-[2.4rem]">All campaigns</h2>
      </div>

      <CampaignFilters counts={statusCounts} />

      {list.length === 0 ? (
        <div className="card p-12 text-center text-gray text-[0.95rem]">
          {filtered ? (
            <>
              No campaigns match these filters.{" "}
              <Link href="/" className="text-ink underline underline-offset-4 decoration-gold">
                Clear filters
              </Link>
            </>
          ) : (
            "No campaigns yet. Create one to upload your invite list."
          )}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="deck-table w-full text-[0.85rem]">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Event</th>
                <th>GD</th>
                <th className="!text-right">Leads</th>
                <th className="!text-right">Spoke</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const d = r.event_date;
                const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                return (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/campaigns/${r.id}`} className="display text-[1.15rem] tracking-[0.02em] hover:text-gold">
                        {r.name}
                      </Link>
                      <div className="text-[0.72rem] text-gray">{r.created_by}</div>
                    </td>
                    <td>
                      <div>{r.event_name}</div>
                      <div className="text-[0.72rem] text-gray">
                        {r.event_city} · {spokenDate(iso)}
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
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between px-4 py-3 text-[0.6rem] uppercase tracking-[0.16em] text-gray">
            <span>
              {(f.page - 1) * PAGE_SIZE + 1}–{(f.page - 1) * PAGE_SIZE + list.length} of {matching}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-2">
                {f.page > 1 ? (
                  <Link href={pageHref(f, f.page - 1)} className="chip">
                    ← Newer
                  </Link>
                ) : (
                  <span className="chip opacity-40 pointer-events-none">← Newer</span>
                )}
                <span className="px-2">
                  Page {f.page} / {pages}
                </span>
                {f.page < pages ? (
                  <Link href={pageHref(f, f.page + 1)} className="chip">
                    Older →
                  </Link>
                ) : (
                  <span className="chip opacity-40 pointer-events-none">Older →</span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export default function Home(props: PageProps<"/">) {
  return (
    <Shell>
      <CampaignList searchParams={props.searchParams} />
    </Shell>
  );
}
