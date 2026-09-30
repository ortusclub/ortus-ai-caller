import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { needsReplyCount, replyThreads } from "@/lib/replies";

/** The replies inbox. `?count=1` returns only the badge number, for the sidebar. */
export async function GET(req: Request) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (new URL(req.url).searchParams.get("count")) {
    return NextResponse.json({ needs: await needsReplyCount() });
  }
  const threads = await replyThreads();
  return NextResponse.json({
    threads,
    counts: {
      needs: threads.filter((t) => t.state === "needs").length,
      replied: threads.filter((t) => t.state === "replied").length,
      closed: threads.filter((t) => t.state === "closed").length,
    },
  });
}
