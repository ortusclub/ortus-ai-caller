import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { recordingRedirect } from "@/lib/vapi";

// Signed-in users only (the sheet's proxy link is public). Vapi recordings need an
// authenticated request; this swaps it for a short-lived signed URL and redirects.
export async function GET(req: Request, ctx: RouteContext<"/api/recording/[callId]">) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { callId } = await ctx.params;
  const type = new URL(req.url).searchParams.get("type") ?? "mono";
  try {
    const location = await recordingRedirect(callId, type);
    if (!location) return new Response("Recording not available yet", { status: 404 });
    return NextResponse.redirect(location);
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "error", { status: 502 });
  }
}
