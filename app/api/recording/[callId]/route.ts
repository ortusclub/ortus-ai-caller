import { NextResponse } from "next/server";
import { resolveUserEmail } from "@/lib/auth";
import { recordingRedirect } from "@/lib/vapi";

// Allowed viewers only — a signed-in user OR the desktop app's service token
// (resolveUserEmail accepts both). Vapi recordings need an authenticated request;
// this swaps it for a short-lived signed URL and redirects.
export async function GET(req: Request, ctx: RouteContext<"/api/recording/[callId]">) {
  if (!(await resolveUserEmail(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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
