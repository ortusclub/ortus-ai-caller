import Link from "next/link";
import Shell from "@/components/shell";
import StatusBadge from "@/components/status-badge";
import SmsTracker from "@/components/sms-tracker";
import { smsStats, type SmsStats } from "@/lib/sms-stats";
import { currentUserEmail } from "@/lib/auth";
import { sql } from "@/lib/db";
import { spokenDate } from "@/lib/time";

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

async function CampaignList() {
  if (!(await currentUserEmail())) return null;
  const rows = (await sql`
    select c.id, c.name, c.event_name, c.event_city, c.event_date, c.gd_name, c.status, c.status_note, c.created_by,
           count(l.*)::int as total,
           count(*) filter (where l.status = 'Spoke to Human')::int as spoke,
           count(*) filter (where l.status in ('Queued','Pending','Calling...'))::int as pending
    from campaigns c left join leads l on l.campaign_id = c.id
    group by c.id order by c.created_at desc limit 200`) as Row[];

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

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          No campaigns yet. Create one to upload your invite list.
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
              {rows.map((r) => {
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
        </div>
      )}
    </>
  );
}

export default function Home() {
  return (
    <Shell>
      <CampaignList />
    </Shell>
  );
}
