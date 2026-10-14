import { NextResponse } from "next/server";

// Unauthenticated liveness/readiness probe for the GKE load balancer and the
// pod's own health checks. "/" is behind Google sign-in, so it can't serve as
// the health check. Deliberately does NOT touch the DB — it answers "is the
// process up and serving HTTP", not "is every dependency healthy".
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ ok: true });
}
