import { after, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { dispatch, processEndOfCall } from "@/lib/engine";

export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.VAPI_WEBHOOK_SECRET;
  if (!secret) return false;
  const given = req.headers.get("x-webhook-secret") || new URL(req.url).searchParams.get("token") || "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const message = body?.message ?? body;
  const type = String(message?.type ?? "");
  if (type !== "end-of-call-report") return NextResponse.json({ ok: true, ignored: type });

  const { campaignId } = await processEndOfCall(message);
  if (campaignId) after(() => dispatch(campaignId));
  return NextResponse.json({ ok: true });
}
