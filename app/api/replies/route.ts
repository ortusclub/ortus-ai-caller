import { NextResponse } from "next/server";
import { resolveViewer } from "@/lib/auth";
import { needsReplyCount, replyCampaigns, replyThreads } from "@/lib/replies";

/**
 * The replies inbox. No parameters lists the campaigns that have replies;
 * `?campaign=<id>` lists that campaign's conversations (`?campaign=all` = every campaign
 * this viewer can see, newest first); `?count=1` is the sidebar badge.
 * Accepts the Google session or the Ortus Outreach app's bridge token (resolveViewer).
 */
export async function GET(req: Request) {
  const viewer = await resolveViewer(req);
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  if (params.get("count")) return NextResponse.json({ needs: await needsReplyCount(viewer) });

  const campaign = params.get("campaign");
  if (!campaign) return NextResponse.json({ campaigns: await replyCampaigns(viewer) });

  // Scoped in the query, so someone else's campaign simply comes back empty.
  const threads = await replyThreads(viewer, campaign === "all" ? undefined : campaign);
  return NextResponse.json({
    threads,
    counts: {
      needs: threads.filter((t) => t.state === "needs").length,
      replied: threads.filter((t) => t.state === "replied").length,
      closed: threads.filter((t) => t.state === "closed").length,
    },
  });
}
