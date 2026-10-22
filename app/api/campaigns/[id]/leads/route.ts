import { NextResponse } from "next/server";
import { resolveViewer, ownsCampaign } from "@/lib/auth";
import { getCampaign, sql } from "@/lib/db";
import { cleanLeads, capLeads, insertLeadsQuery, MAX_LEADS, type IncomingLead } from "@/lib/leads";

export const maxDuration = 60;

/**
 * Replace a campaign's lead list with a new CSV. Draft campaigns only: once calling has
 * started, the list is locked so call results and history stay intact.
 */
export async function PUT(req: Request, ctx: RouteContext<"/api/campaigns/[id]/leads">) {
  const viewer = await resolveViewer(req);
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const c = await getCampaign(id);
  if (!c || !ownsCampaign(viewer, c)) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (c.status !== "draft") {
    return NextResponse.json({ error: "The lead list can only be replaced before calling starts" }, { status: 409 });
  }

  const body = (await req.json().catch(() => null)) as { leads?: IncomingLead[] } | null;
  if (!Array.isArray(body?.leads) || body.leads.length === 0)
    return NextResponse.json({ error: "The CSV has no valid leads" }, { status: 400 });
  if (body.leads.length > MAX_LEADS)
    return NextResponse.json({ error: `Max ${MAX_LEADS} leads per campaign` }, { status: 400 });

  const { leads, capped, cap } = capLeads(cleanLeads(body.leads));
  if (!leads.length) return NextResponse.json({ error: "No valid phone numbers in the CSV" }, { status: 400 });

  // One transaction; both statements re-check the campaign is still a draft.
  await sql.begin(async (tx) => {
    await tx`delete from leads where campaign_id = ${id}
          and exists (select 1 from campaigns where id = ${id} and status = 'draft')`;
    await insertLeadsQuery(id, leads, true, tx);
  });
  const [{ n }] = (await sql`select count(*)::int as n from leads where campaign_id = ${id}`) as { n: number }[];
  return NextResponse.json({ ok: true, leads: n, capped, cap });
}
