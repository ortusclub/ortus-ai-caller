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

  return (
    <>
      {stats && <SmsTracker stats={stats} />}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-serif text-[#12100e]">Campaigns</h2>
        <Link
          href="/campaigns/new"
          className="rounded-lg bg-[#484d49] text-white px-4 py-2.5 text-sm font-medium hover:bg-[#12100e]"
        >
          + New campaign
        </Link>
      </div>

      <CampaignFilters counts={statusCounts} />

      {list.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          {filtered ? (
            <>
              No campaigns match these filters.{" "}
              <Link href="/" className="text-[#b08d4f] underline">
                Clear filters
              </Link>
            </>
          ) : (
            "No campaigns yet. Create one to upload your invite list."
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Campaign</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">GD</th>
                <th className="px-4 py-3 text-right">Leads</th>
                <th className="px-4 py-3 text-right">Spoke</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((r) => {
                const d = r.event_date;
                const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                return (
                  <tr key={r.id} className="hover:bg-[#fdf6ea]">
                    <td className="px-4 py-3">
                      <Link href={`/campaigns/${r.id}`} className="font-medium text-[#12100e] hover:underline">
                        {r.name}
                      </Link>
                      <div className="text-xs text-gray-400">{r.created_by}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{r.event_name}</div>
                      <div className="text-xs text-gray-500">
                        {r.event_city} · {spokenDate(iso)}
                      </div>
                    </td>
                    <td className="px-4 py-3">{r.gd_name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.total}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.spoke}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                      {r.status === "running" && r.status_note && (
                        <div className="text-xs text-gray-500 mt-1">{r.status_note}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-xs text-gray-500">
            <span>
              {(f.page - 1) * PAGE_SIZE + 1}–{(f.page - 1) * PAGE_SIZE + list.length} of {matching}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-3">
                {f.page > 1 ? (
                  <Link href={pageHref(f, f.page - 1)} className="text-[#b08d4f] underline">
                    ← Newer
                  </Link>
                ) : (
                  <span className="text-gray-300">← Newer</span>
                )}
                <span>
                  Page {f.page} of {pages}
                </span>
                {f.page < pages ? (
                  <Link href={pageHref(f, f.page + 1)} className="text-[#b08d4f] underline">
                    Older →
                  </Link>
                ) : (
                  <span className="text-gray-300">Older →</span>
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
