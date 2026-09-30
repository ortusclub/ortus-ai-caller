import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { needsReplyCount, replyCampaigns, replyThreads } from "@/lib/replies";

/**
 * The replies inbox. No parameters lists the campaigns that have replies;
 * `?campaign=<id>` lists that campaign's conversations; `?count=1` is the sidebar badge.
 */
export async function GET(req: Request) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  if (params.get("count")) return NextResponse.json({ needs: await needsReplyCount() });

  const campaign = params.get("campaign");
  if (!campaign) return NextResponse.json({ campaigns: await replyCampaigns() });

  const threads = await replyThreads(campaign);
  return NextResponse.json({
    threads,
    counts: {
      needs: threads.filter((t) => t.state === "needs").length,
      replied: threads.filter((t) => t.state === "replied").length,
      closed: threads.filter((t) => t.state === "closed").length,
    },
  });
}
